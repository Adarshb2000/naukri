"""Scores a model on the app's own prompts.

  python -m eval.run                     ask the model at LLM_BASE_URL
  python -m eval.run --prompts DIR       write the prompts without the answers, for another model
  python -m eval.run --answers FILE      score answers made elsewhere
"""
import argparse, asyncio, json, pathlib, sys, time
from server import tasks as t
from server.llm import LLM, LLMError

CASES = pathlib.Path(__file__).parent / "cases"


def in_part(words, jd):
    return any(all(w in t.norm(line) for w in words) for line in jd.split("\n"))


def system_for(kind):
    return t.SYSTEM_BULLET if kind in ("result", "vague", "name") else t.SYSTEM


def jobs_for(name, c):
    lines = [x for x in c["resume"].split("\n") if x.strip()]
    yield f"{name}/profile", t.profile_prompt(lines), t.PROFILE_SCHEMA, ("profile", lines, c)
    for part, jd in zip(("must", "nice"), t.split_posting(c["jd"])):
        want = [ws for ws in c["reqs"] if in_part(ws, jd)]
        if want:
            yield f"{name}/requirements-{part}", t.requirements_prompt(jd), t.REQUIREMENTS_SCHEMA, ("requirements", jd, want)
    for i, (req, want) in enumerate(c["match"]):
        if not t.left_to_rules(req):
            yield f"{name}/match{i}", t.match_prompt(lines, req), t.match_schema(lines), ("match", (lines, req), want)
    for i, (b, want) in enumerate(c["bullets"]):
        # A bullet labelled both "none" and "no_result" is a judgement call, so it is not scored.
        if not {"none", "no_result"} <= set(want):
            yield f"{name}/result{i}", t.result_prompt(b), t.RESULT_SCHEMA, ("result", b, "none" in want)
        if not {"vague", "no_result"} <= set(want):
            yield f"{name}/vague{i}", t.vague_prompt(b), t.VAGUE_SCHEMA, ("vague", b, "vague" in want)
        for n in c["names"].get(b, []):
            yield f"{name}/name{i}-{n}", t.name_prompt(n, b), t.NAME_SCHEMA, ("name", (n, b), "jargon" in want)


def grade(kind, ctx, want, answer):
    """(points, possible, note)"""
    if kind == "profile":
        got = t.clean_profile(answer, ctx)
        pairs = {(t.norm(j["company"]), j["internship"]) for j in got["jobs"]}
        ok = sum((t.norm(c), i) in pairs for c, _, i in want["jobs"])
        have = {t.norm(s) for s in got["skills"]}
        sk = sum(t.norm(s) in have for s in want["skills"])
        return ok + sk, len(want["jobs"]) + len(want["skills"]), f"jobs {ok}/{len(want['jobs'])}, skills {sk}/{len(want['skills'])}, listed {len(got['jobs'])} jobs, skills {got['skills']}"
    if kind == "requirements":
        got = [t.norm(r) for r in t.clean_requirements(answer, ctx)]
        ok = sum(any(all(w in g for w in ws) for g in got) for ws in want)
        return ok, len(want), f"{len(got)} listed: {got}"
    if kind == "match":
        got = t.clean_match(answer, ctx[0])
        return int(got["status"] in want), 1, f"{ctx[1]}: {got['status']}, want {want} | {got['line']}"
    got = {"result": lambda: answer["result"] == "yes", "vague": lambda: answer["vague"] == "yes",
           "name": lambda: answer["kind"] == "private"}[kind]()
    return int(got == want), 1, f"{ctx}: {got}, want {want}"


async def main():
    a = argparse.ArgumentParser()
    a.add_argument("--cases", default="test"); a.add_argument("--prompts"); a.add_argument("--answers"); a.add_argument("--save"); a.add_argument("-v", action="store_true")
    args = a.parse_args()
    todo = [j for f in sorted(CASES.glob(f"{args.cases}*.json")) for j in jobs_for(f.stem, json.loads(f.read_text()))]
    if args.prompts:
        out = pathlib.Path(args.prompts); out.mkdir(parents=True, exist_ok=True)
        (out / "prompts.json").write_text(json.dumps([{"id": i, "system": system_for(g[0]), "prompt": p, "schema": s} for i, p, s, g in todo], indent=1, ensure_ascii=False))
        return print(len(todo), "prompts")
    given = json.loads(pathlib.Path(args.answers).read_text()) if args.answers else None
    llm, saved, totals, times = LLM(), {}, {}, []
    for id_, prompt, schema, (kind, ctx, want) in todo:
        start = time.monotonic()
        try:
            if given:
                answer = given[id_]
            elif kind == "match":  # the app's own path, with the second look
                answer = await t.match(lambda p, s: llm.ask(t.SYSTEM, p, s), ctx[0], ctx[1])
                answer = {**answer, "line": answer["line"] or t.NONE}
            else:
                answer = await llm.ask(system_for(kind), prompt, schema)
        except (LLMError, KeyError) as e:
            answer, note = None, f"no answer: {e}"
        times.append(time.monotonic() - start)
        saved[id_] = answer
        got, possible, note = grade(kind, ctx, want, answer) if answer else (0, 1, note)
        s = totals.setdefault(kind, [0, 0]); s[0] += got; s[1] += possible
        if args.v or got < possible: print("ok  " if got == possible else "MISS", id_, "|", note)
    if args.save: pathlib.Path(args.save).write_text(json.dumps(saved, indent=1, ensure_ascii=False))
    for k, (g, p) in totals.items(): print(f"{k:13} {g}/{p} = {g / p:.0%}")
    if not given: print(f"{len(times)} calls, {sum(times):.0f}s")

if __name__ == "__main__":
    asyncio.run(main())
