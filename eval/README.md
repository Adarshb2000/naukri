# Model benchmark

Compares the bundled model with a larger one on the app's own prompts. The people and postings in `cases/` are made up, and the expected answers were written by hand before any model saw them.

- `dev-*`: used to tune the prompts. Do not quote these scores.
- `test-*`: three short resumes, not used for tuning.
- `long-*`: one full-length resume, written after the prompts were final.

A label list with two entries means both answers are fair. Requirements about years and degrees are left out, because the app leaves them to the rule-based score.

## Results

Unseen cases (`test-*` and `long-*` together), December 2026. Qwen ran through the app's own path. Opus 5.5 answered the same prompts once, without seeing the expected answers.

| Task | Qwen3.5 2B Q4_K_M | Opus 5.5 |
| --- | --- | --- |
| Is this requirement shown on the resume? | 50/55 (91%) | 54/55 (98%) |
| List the posting's requirements | 27/30 (90%) | 30/30 (100%) |
| Does the bullet state a result? | 17/21 (81%) | 21/21 (100%) |
| Is the bullet vague? | 21/24 (88%) | 23/24 (96%) |
| Is this name private to the company? | 6/6 | 6/6 |
| Read jobs and skills | 25/26 (96%) | 26/26 (100%) |

What the small model gets wrong:

- It credits a similar tool as the real one (CloudFormation for Terraform).
- It calls short, plain bullets vague, and sometimes sees a result where there is none.
- On a full page it overlooks things. Reading the page whole, it missed 6 of 13 requirements that a real resume did meet. Asking again about a few lines at a time (`pieces` in `server/tasks.py`) fixed all 6. The larger model read the long case whole and did not need this.
- With broad questions ("what is the biggest problem with this bullet?") it was close to useless: 1 of 8 and 1 of 6 on the first development case. Narrow questions with examples made the difference.

The sets are small, so a few points either way mean nothing.

## Run it

```sh
docker compose up -d
docker run --rm --network resume-check_default -v "$PWD":/w -w /w python:3.12-slim \
  sh -c "pip install -q httpx && python -m eval.run --cases test"
```

`--prompts DIR` writes the prompts without the answers, so another model can answer them. `--answers FILE` scores what it returned. After changing `src/names.js`, run `node eval/names.mjs`.
