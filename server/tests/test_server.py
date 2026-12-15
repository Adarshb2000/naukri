import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from server import tasks as t
from server.app import create_app
from server.llm import LLM, LLMError

LINES = ["Sam Example", "Acme | Engineer Jan 2022 - Present", "• Moved billing to SQS", "• Worked on Falcon"]


def reply(answer):
    return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(answer)}}]})


def fake(request):
    """Answers by the schema it is asked to fill."""
    if request.url.path.endswith("/health"):
        return httpx.Response(200)
    body = json.loads(request.content)
    props = body["response_format"]["json_schema"]["schema"]["properties"]
    prompt = body["messages"][1]["content"]
    if "requirements" in props:
        return reply({"requirements": ["Terraform"] if "Terraform" in prompt else ["3+ years of Java", "Messaging", "Unicorn riding"]})
    if "line" in props:
        return reply({"line": LINES[2], "status": "met"} if prompt.endswith("Messaging") else {"line": "NONE", "status": "met"})
    if "kind" in props:
        return reply({"kind": "private"})
    if "vague" in props:
        return reply({"vague": "yes" if prompt.endswith("Falcon") else "no"})
    if "result" in props:
        return reply({"result": "no"})
    return reply({"jobs": [{"company": "Acme", "title": "Engineer", "start": "Jan 2022", "end": "Present"},
                           {"company": "Invented Ltd", "title": "CEO", "start": "", "end": ""}],
                  "skills": ["SQS", "sqs", "Rust"]})


def client(handler=fake, timeout=5):
    return TestClient(create_app(LLM("http://llm/v1", "text", timeout, httpx.MockTransport(handler))))


def events(c, **body):
    r = c.post("/api/review", json={"lines": LINES, **body})
    assert r.status_code == 200, r.text
    return [json.loads(x) for x in r.text.splitlines()]


def test_review_streams_checked_pointers():
    out = events(client(), jd="Requirements\n3+ years of Java\nMessaging\nNice to have\nTerraform",
                 bullets=[{"text": "Moved billing to SQS"}, {"text": "Worked on Falcon", "names": ["Falcon", "NotThere"]}])
    matches = {e["requirement"]: e for e in out if e["type"] == "match"}
    assert set(matches) == {"Messaging", "Terraform"}  # years go to the rules, unicorns are not in the posting
    assert matches["Messaging"]["line"] == LINES[2] and matches["Messaging"]["must"]
    assert matches["Terraform"]["status"] == "missing" and not matches["Terraform"]["must"]  # "met" without a line
    bullets = [e for e in out if e["type"] == "bullet"]
    assert bullets[1]["vague"] and bullets[1]["names"] == ["Falcon"] and bullets[0]["no_result"]
    profile = next(e for e in out if e["type"] == "profile")
    assert [j["company"] for j in profile["jobs"]] == ["Acme"] and profile["skills"] == ["SQS"]
    last = [e for e in out if e["type"] == "progress"][-1]
    assert last["done"] == last["total"] and out[-1]["type"] == "done"


def test_no_posting_still_reviews_bullets():
    out = events(client(), bullets=[{"text": "Moved billing to SQS"}])
    assert not [e for e in out if e["type"] == "match"] and out[-1]["type"] == "done"


def test_broken_model_ends_with_an_error():
    out = events(client(lambda r: httpx.Response(500)), bullets=[{"text": "Moved billing to SQS"}] * 3)
    assert out[-1]["type"] == "error"


def test_limits():
    c = client()
    assert c.post("/api/review", json={"lines": []}).status_code == 422
    assert c.post("/api/review", json={"lines": ["x" * 15_000]}).status_code == 422
    assert c.post("/api/review", content=b"x" * 200_001).status_code == 413
    assert c.get("/api/model").json() == {"ready": True}


def test_waits_for_a_sleeping_model():
    calls = []

    def waking(_):
        calls.append(1)
        return httpx.Response(503) if len(calls) < 2 else reply({"ok": 1})

    llm = LLM("http://llm/v1", "text", 10, httpx.MockTransport(waking))
    assert asyncio.run(llm.ask("", "", {})) == {"ok": 1} and len(calls) == 2


def test_cut_off_answer_is_an_error():
    cut = httpx.MockTransport(lambda _: httpx.Response(200, json={"choices": [{"message": {"content": '{"a": '}}]}))
    with pytest.raises(LLMError):
        asyncio.run(LLM("http://llm/v1", "text", 1, cut).ask("", "", {}))


def test_second_look_finds_what_the_first_missed():
    lines = [f"• Line {i} " + "x" * 80 for i in range(40)]

    async def ask(prompt, schema):
        asked.append(prompt)
        options = schema["properties"]["line"]["enum"]
        if len(options) > 30:
            return {"line": "NONE", "status": "missing"}
        return {"line": lines[20], "status": "met"} if lines[20] in options else {"line": options[1], "status": "partial"}

    asked = []
    assert asyncio.run(t.match(ask, lines, "Anything")) == {"status": "met", "line": lines[20]}
    asked.clear()
    assert asyncio.run(t.match(ask, lines[:5], "Anything"))["status"] == "partial" and len(asked) == 1


def test_profile_dates_and_internships():
    jobs = [{"company": "Acme", "title": "Engineer Intern", "start": "Aug 2024", "end": "Dec 2031"}]
    got = t.clean_profile({"jobs": jobs, "skills": []}, ["Acme | Engineer Intern August 2024 - December 2025"])["jobs"][0]
    assert got["start"] == "Aug 2024" and got["end"] == "" and got["internship"]


def test_profile_drops_an_employer_from_another_job():
    lines = ["Acme | Lead 2021 - 2024", "• Led things", "• More things", "Bolt | Clerk 2019 - 2021"]
    jobs = [{"company": c, "title": w, "start": "", "end": ""} for c, w in (("Acme", "Lead"), ("Acme", "Clerk"))]
    assert [j["company"] for j in t.clean_profile({"jobs": jobs, "skills": []}, lines)["jobs"]] == ["Acme", ""]


def test_posting_split():
    must, nice = t.split_posting("Requirements\nJava\nNice to have\nRust\nResponsibilities\nShip code\nKafka is a plus")
    assert must == "Requirements\nJava\nResponsibilities\nShip code"
    assert nice == "Nice to have\nRust\nKafka is a plus"
