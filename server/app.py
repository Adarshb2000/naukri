"""Serves the page and streams the model's pointers. Stores and logs no resume text."""

import asyncio
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from . import tasks as t
from .llm import LLM, LLMError

MAX_WAITING = int(os.environ.get("MAX_WAITING", "5"))
HEARTBEAT = 10  # seconds; keeps proxies from closing a quiet stream
MAX_BODY = 200_000
RESUME_CHARS, JD_CHARS = 14_000, 10_000  # both fit the model's 8192-token window
STATIC = Path(os.environ.get("STATIC_DIR", Path(__file__).parent.parent / "dist"))


class Bullet(BaseModel):
    text: str = Field(min_length=1, max_length=800)
    names: list[str] = Field(default=[], max_length=6)


class ReviewRequest(BaseModel):
    lines: list[str] = Field(min_length=1, max_length=300)
    bullets: list[Bullet] = Field(default=[], max_length=30)
    jd: str = Field(default="", max_length=JD_CHARS)

    @model_validator(mode="after")
    def tidy(self):
        self.lines = [" ".join(x.split()) for x in self.lines if x.strip()]
        if not self.lines:
            raise ValueError("the resume is empty")
        if sum(map(len, self.lines)) > RESUME_CHARS:
            raise ValueError(f"the resume is longer than {RESUME_CHARS} characters")
        return self


async def review(llm, req, emit):
    """Asks every question in turn and emits each pointer as soon as it is ready."""
    failed = done = total = 0

    async def ask(prompt, schema, system=t.SYSTEM, **kw):
        nonlocal failed, done
        try:
            answer = await llm.ask(system, prompt, schema, **kw)
            failed = 0
        except LLMError:
            failed += 1
            if failed == 3:
                raise
            answer = None
        done += 1
        await emit({"type": "progress", "done": done, "total": max(total, done)})
        return answer

    must, nice = t.split_posting(req.jd)
    names = {}  # each unfamiliar name is asked about once
    for b in req.bullets:
        for n in b.names:
            if n in b.text:
                names.setdefault(n, b.text)
    after = 2 * len(req.bullets) + len(names) + 1
    total = after + bool(must) + bool(nice)

    wanted = []
    for jd, is_must in ((must, True), (nice, False)):
        if jd:
            answer = await ask(t.requirements_prompt(jd), t.REQUIREMENTS_SCHEMA)
            wanted += [(r, is_must) for r in t.clean_requirements(answer, jd)] if answer else []
    judged = [(r, m) for r, m in wanted if not t.left_to_rules(r)]
    total = done + len(judged) + after
    for requirement, is_must in judged:
        looks = 0

        async def look(prompt, schema):
            nonlocal looks, total
            looks += 1
            total += looks > 1  # a second look was not planned for
            return await ask(prompt, schema, max_tokens=400)

        got = await t.match(look, req.lines, requirement)
        if got:
            await emit({"type": "match", "requirement": requirement, "must": is_must, **got})

    private = {}
    for name, bullet in names.items():
        answer = await ask(t.name_prompt(name, bullet), t.NAME_SCHEMA, t.SYSTEM_BULLET, max_tokens=20)
        private[name] = bool(answer) and answer["kind"] == "private"
    for b in req.bullets:
        vague = await ask(t.vague_prompt(b.text), t.VAGUE_SCHEMA, t.SYSTEM_BULLET, max_tokens=20)
        result = await ask(t.result_prompt(b.text), t.RESULT_SCHEMA, t.SYSTEM_BULLET, max_tokens=20)
        await emit({"type": "bullet", "bullet": b.text,
                    "vague": bool(vague) and vague["vague"] == "yes",
                    "no_result": bool(result) and result["result"] == "no",
                    "names": [n for n in b.names if private.get(n)]})

    answer = await ask(t.profile_prompt(req.lines), t.PROFILE_SCHEMA, max_tokens=1500)
    if answer:
        await emit({"type": "profile", **t.clean_profile(answer, req.lines)})
    await emit({"type": "done"})


def create_app(llm=None):
    llm = llm or LLM()
    lock = asyncio.Lock()  # one review at a time: one small GPU
    state = {"waiting": 0}

    @asynccontextmanager
    async def lifespan(_):
        yield
        await llm.client.aclose()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        if request.method == "POST":
            size = request.headers.get("content-length", "")
            if not size.isdigit():
                return JSONResponse({"detail": "Content-Length is required"}, 411)
            if int(size) > MAX_BODY:
                return JSONResponse({"detail": "That text is too long."}, 413)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; "
            "form-action 'none'; frame-ancestors 'none'")
        return response

    @app.get("/api/health")
    async def health():
        return {"ok": True}

    @app.get("/api/model")
    async def model():
        return {"ready": await llm.ready()}

    @app.post("/api/review")
    async def start(req: ReviewRequest):
        if state["waiting"] >= MAX_WAITING:
            raise HTTPException(429, "Too many reviews are waiting. Try again in a minute.")
        events = asyncio.Queue()

        async def work():
            try:
                async with lock:
                    await review(llm, req, events.put)
            except LLMError as e:
                await events.put({"type": "error", "message": str(e)})
            except Exception as e:  # the type only: the message could hold resume text
                print(f"review failed: {type(e).__name__}", flush=True)
                await events.put({"type": "error", "message": "the review failed"})

        async def stream():
            state["waiting"] += 1
            task = asyncio.create_task(work())
            try:
                while True:
                    try:
                        event = await asyncio.wait_for(events.get(), HEARTBEAT)
                    except TimeoutError:
                        event = {"type": "wait"}
                    yield json.dumps(event, ensure_ascii=False) + "\n"
                    if event["type"] in ("done", "error"):
                        return
            finally:  # also runs when the visitor leaves, which stops the model
                task.cancel()
                state["waiting"] -= 1

        return StreamingResponse(stream(), media_type="application/x-ndjson",
                                 headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})

    if STATIC.is_dir():
        app.mount("/", StaticFiles(directory=STATIC, html=True))
    return app


app = create_app()
