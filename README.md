# Resume Check

Scores a resume out of 100 on what applicant tracking systems and commercial checkers look at, and gives pointers. It never writes or rewrites resume text.

- **Score:** rule-based, worked out in the browser from a PDF, DOCX or TXT file. An optional job description moves it by at most 10 points either way, and each pointer shows its own signed points.
- **AI review:** on request, a small local model (Qwen3.5 2B on llama.cpp) reads the resume against the job description. It shows which requirements are met and by which line, which bullets are vague or lack a result, and which names an outsider would not know. It does not change the score.
- **Resume panel:** the resume is shown beside the results, drawn in the browser. Lines that a pointer is about are marked. Choosing a pointer marks its lines, and choosing a marked line goes to its pointers. A PDF is shown as its pages (the first 5), a DOCX or TXT as its lines of text.

There is no industry-standard ATS score. Vendors publish what they check, not their weights, so the weights here are this app's own. The "How the score works" panel lists the sources.

## Run it on a server

Needs Docker Compose. For a GPU: Linux on amd64, the NVIDIA driver and the NVIDIA Container Toolkit. Check with `docker run --rm --gpus all ubuntu nvidia-smi`.

```sh
cp .env.example .env    # choose one COMPOSE_FILE line
docker compose up -d --build
```

Open http://127.0.0.1:3427. The first start downloads the model (1.3 GB), and until then the AI review waits. The score works at once.

**If paisa runs on the same GPU,** use its model instead of a second copy: set `COMPOSE_FILE=docker-compose.yml:docker-compose.paisa.yml`. It is the same model, and a 4 GB card then holds one at a time. Check the network name with `docker network ls` and set `PAISA_NETWORK` if it is not `paisa_paisa-network`. paisa's own work and these reviews then take turns.

**There is no login.** The page listens on 127.0.0.1 only. Put it behind your reverse proxy, with access control if it is public: anyone who can open it can use your GPU. One review runs at a time, and up to 5 can be open (`MAX_WAITING`).

Check the GPU is used: run `nvidia-smi` during a review.

## Privacy

The file itself is never uploaded. The AI review sends the extracted text, including contact details, to this server. The server keeps it in memory for the request and does not store or log it. llama.cpp keeps recent prompts in memory until it unloads.

## Development

```sh
npm install
docker compose up -d    # the API, on port 3427
npm run dev             # the page, with /api passed on to it
```

## Command line

```sh
node cli.js resume.pdf            # base score and every check
node cli.js resume.pdf job.txt    # plus each job-description pointer and the final score
DEBUG=1 node cli.js resume.pdf    # also print the parsed text, contact details, bullets and jobs
```

## Tests

```sh
npm test
docker run --rm -v "$PWD":/w -w /w python:3.12-slim \
  sh -c "pip install -q -r server/requirements.txt pytest && python -m pytest -q server"
```

The model benchmark is in `eval/`.

The PDF fixtures in `test/fixtures` are made-up resumes. To rebuild them with Chrome:

```sh
CHROME="/path/to/chrome" node test/make-fixtures.js
```

## Code

- `src/extract.js`: file to lines of text, plus layout facts (columns, tables, text boxes, header text).
- `src/parse.js`: sections, dates, bullets and contact details.
- `src/score.js`: the base score.
- `src/jd.js`: the job-description shift.
- `src/skills.js`: the built-in hard and soft skill lists.
- `src/main.js`, `src/review.js`: the page and its AI review.
- `src/names.js`: picks unfamiliar names for the model to judge.
- `server/tasks.py`: the model's questions and the checks on its answers.
- `server/app.py`, `server/llm.py`: the API and the llama.cpp client.

## Known limits

- The score only knows the skills in `src/skills.js`. The AI review reads any requirement, but it is a 2B model and makes mistakes (see `eval/README.md`).
- English resumes and postings only. Spelling, grammar and truthfulness are not checked.
- Scanned PDFs are not read (no OCR). They score at most 10.
- Column detection is a heuristic on text positions and can miss unusual layouts.
- Job titles, years of experience and degree levels are read with patterns. Odd phrasing can be missed, and then that factor is 0 or left out.
- Company boilerplate (equal-opportunity text, "about us" lines, job-board buttons) is removed by phrase patterns, so some boilerplate can still count as repeated words.
- Experience is counted from date ranges under the experience section, without internships. Freelance or overlapping work may be under- or over-counted.
