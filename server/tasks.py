"""What the model is asked, and what is accepted back.

The model only picks: a line of the resume, a label, a name. It writes no advice, because a
2B model invents details when it does. The sentences the user reads are fixed text (the page
adds them), and every pick is limited by a JSON schema that llama.cpp enforces.

Questions are narrow and come with examples. Broad ones ("what is wrong with this bullet?")
scored close to chance; see eval/README.md.
"""

import json
import re

SYSTEM = "You review resumes. Use only the text you are given. Reply with JSON only."
# The yes/no bullet questions are sensitive to this wording: with SYSTEM they did clearly worse.
SYSTEM_BULLET = "You review resume bullets."
STATUSES = ["met", "partial", "missing"]
NONE = "NONE"


def _obj(**props):
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def _text(limit):
    return {"type": "string", "maxLength": limit}


def _json(**value):
    return json.dumps(value, ensure_ascii=False)


# --- reading the resume ------------------------------------------------------

PROFILE_SCHEMA = _obj(
    jobs={"type": "array", "maxItems": 12, "items": _obj(
        company=_text(80), title=_text(80), start=_text(20), end=_text(20))},
    skills={"type": "array", "maxItems": 25, "items": _text(40)},
)


# The resume comes first in every prompt about it, so llama.cpp reuses the cached prefix.
def _resume(lines):
    return "RESUME:\n" + "\n".join(lines) + "\n\n"


def profile_prompt(lines):
    return _resume(lines) + (
        "List every job and the skills.\n"
        "jobs: one entry per job, copied exactly from the resume. start and end are the dates as written.\n"
        "skills: tools, technologies and methods named anywhere in the resume."
    )


def clean_profile(answer, lines):
    """Keeps only what is really written in the resume."""
    text = " ".join(lines)
    jobs = [j for j in answer["jobs"] if _inside(j["company"], text) and _inside(j["title"], text)]
    pairs = [" ".join(p) for p in zip(lines, [*lines[1:], ""])]
    for j in jobs:
        # The model can give a job the employer of the one above it.
        if not any(_inside(j["company"], p) and _inside(j["title"], p) for p in pairs):
            j["company"] = ""
        for key in ("start", "end"):
            if not _date_inside(j[key], text):
                j[key] = ""
        j["internship"] = bool(re.search(r"\bintern(ship)?\b", j["title"], re.I))
    seen, skills = set(), []
    for s in answer["skills"]:
        if _inside(s, text) and norm(s) not in seen:
            seen.add(norm(s))
            skills.append(s)
    return {"jobs": jobs, "skills": skills}


# --- reading the job posting -------------------------------------------------

REQUIREMENTS_SCHEMA = _obj(requirements={"type": "array", "maxItems": 14, "items": _text(140)})
_OPTIONAL = re.compile(r"\b(preferred|nice[- ]to[- ]have|good[- ]to[- ]have|bonus|a plus|desirable|desired)\b", re.I)
_REQUIRED = re.compile(r"\b(required|requirements?|must[- ]have|essential|responsibilities|you will need|minimum)\b", re.I)


def split_posting(jd):
    """(must have, nice to have). Asked as one text, the model skips the second part."""
    parts, optional = ([], []), False
    for line in jd.split("\n"):
        heading = len(line.split()) <= 8
        if heading and _OPTIONAL.search(line):
            optional = True
        elif heading and _REQUIRED.search(line):
            optional = False
        parts[optional or bool(_OPTIONAL.search(line))].append(line)
    return tuple("\n".join(p).strip() for p in parts)


def requirements_prompt(jd):
    return (
        f"JOB POSTING:\n{jd}\n\n"
        "List what the posting asks of a candidate: skills, experience, education.\n"
        "Write one requirement per entry, short, in the posting's own words. Split a line that names separate skills. "
        "Keep alternatives together, as in 'Java or Go'.\n"
        "Leave out company description, benefits, salary and legal text."
    )


_NOT_ASKED = re.compile(r"\b(salary|apply (now|here|today|with)|per (year|annum)|equal opportunity)\b", re.I)


def clean_requirements(answer, jd):
    """Drops repeats and anything whose words are mostly not in the posting."""
    known, seen, out = set(norm(jd).split()), set(), []
    for r in answer["requirements"]:
        words = norm(r).split()
        if not words or _NOT_ASKED.search(r) or norm(r) in seen or sum(w in known for w in words) / len(words) < 0.7:
            continue
        seen.add(norm(r))
        out.append(r.strip())
    return out


BY_RULES = re.compile(r"\d\s*\+?\s*(?:years?|yrs?)\b|\b(?:bachelor|master|degree|ph\.?d|doctorate|diploma)", re.I)


def left_to_rules(requirement):
    """Years and degrees need arithmetic and ranking. The rule-based score already covers them."""
    return bool(BY_RULES.search(requirement))


# --- one requirement against the resume --------------------------------------

_MATCH_EXAMPLES = [
    ("Docker", "• Packaged every service as a Docker image", "met"),
    ("Team leadership", "• Ran a crew of five electricians on site", "met"),
    ("Cloud hosting", "• Deployed the shop on Heroku", "met"),
    ("Vue.js", "• Built the admin screens in Svelte", "partial"),
    ("French", NONE, "missing"),
]


def match_schema(lines):
    return _obj(line={"enum": [NONE, *dict.fromkeys(lines)]}, status={"enum": STATUSES})


def match_prompt(lines, requirement):
    examples = "\n".join(f"Requirement: {r}\n{_json(line=l, status=s)}" for r, l, s in _MATCH_EXAMPLES)
    return _resume(lines) + (
        "Copy the one resume line that best shows the requirement, or NONE. Then give the status. "
        "Judge by meaning, not by exact words.\n"
        "met: the line shows it, even in other words. partial: the line shows a similar tool or less than asked. "
        "missing: nothing in the resume shows it.\n\n"
        f"Examples from other resumes:\n{examples}\n\n"
        f"Now for the resume above.\nRequirement: {requirement}"
    )


PIECE_CHARS = 900


def pieces(lines):
    """The resume in small parts, for a second look. Short resumes have none.

    On a full page the model often answers NONE for something that is there, and finds it
    when it reads a few lines at a time.
    """
    if sum(map(len, lines)) < 1.5 * PIECE_CHARS:
        return []
    parts, size = [[]], 0
    for line in lines:
        if parts[-1] and size + len(line) > PIECE_CHARS:
            parts.append([])
            size = 0
        parts[-1].append(line)
        size += len(line)
    return parts


async def match(ask, lines, requirement):
    """ask(prompt, schema) returns an answer or None. Stops at the first "met"."""
    first = None
    for part in [lines, *pieces(lines)]:
        answer = await ask(match_prompt(part, requirement), match_schema(part))
        got = answer and clean_match(answer, part)
        if got and got["status"] == "met":
            return got
        if part is lines:
            first = got  # "partial" counts only here: from a small part it is often noise
    return first


def clean_match(answer, lines):
    line, status = answer["line"], answer["status"]
    if line == NONE or line not in lines or status == "missing":
        return {"status": "missing", "line": ""}  # a claim with nothing to show for it does not count
    return {"status": status, "line": line}


# --- one bullet --------------------------------------------------------------

YES_NO = {"enum": ["yes", "no"]}
RESULT_SCHEMA = _obj(result=YES_NO)
VAGUE_SCHEMA = _obj(vague=YES_NO)
NAME_SCHEMA = _obj(kind={"enum": ["public", "private"]})

_RESULT_EXAMPLES = [
    ("Cut checkout errors by 40% by adding retries", "yes"),
    ("Designed posters for the spring fair", "no"),
    ("Built a booking page that 300 clinics now use", "yes"),
    ("Wrote 60 unit tests in pytest", "no"),
    ("Trained six new cashiers", "no"),
    ("Replaced paper forms with tablets, so patients wait less", "yes"),
    ("Shot photos of 40 houses for the website", "no"),
    ("Planned the weekly rota", "no"),
    ("Reorganised the stock room, which freed space for 200 more boxes", "yes"),
]
_VAGUE_EXAMPLES = [
    ("Responsible for daily tasks", "yes"),
    ("Designed posters for the spring fair", "no"),
    ("Assisted the team with projects", "yes"),
    ("Trained six new cashiers", "no"),
    ("Enhanced various processes", "yes"),
    ("Shot photos of 40 houses for the website", "no"),
    ("Was involved in the Titan launch", "yes"),
    ("Planned the weekly rota", "no"),
]
_NAME_EXAMPLES = [
    ("Zephyr", "Extended Zephyr to support Titan", "private"),
    ("MySQL", "Moved logs from MySQL to Kafka", "public"),
    ("Moonshot", "Owned the Moonshot rollout", "private"),
    ("Instagram", "Ran ads on Instagram", "public"),
    ("QLM", "Built the QLM gateway in Go", "private"),
    ("Salesforce", "Merged customer accounts into Salesforce", "public"),
    ("Nightingale", "Took over Nightingale from the Delhi team", "private"),
    ("French", "Translated the French manual", "public"),
    ("CT", "Read 30 CT scans a day", "public"),
]


def result_prompt(bullet):
    return (
        "Does the bullet say what came of the work: a change, a saving, a number that improved, or who benefits? "
        "A count of things done is not a result.\n\n"
        + "\n".join(f"Bullet: {b}\n{_json(result=a)}" for b, a in _RESULT_EXAMPLES) + f"\n\nBullet: {bullet}"
    )


def vague_prompt(bullet):
    return (
        "Is the bullet too vague to tell what the person did?\n\n"
        + "\n".join(f"Bullet: {b}\n{_json(vague=a)}" for b, a in _VAGUE_EXAMPLES) + f"\n\nBullet: {bullet}"
    )


def name_prompt(name, bullet):
    return (
        "A word in a resume bullet is either public or private.\n"
        "public: a known product, technology, company, place, job title, standard or ordinary word.\n"
        "private: a code name for a project, system or team that only people inside that employer know.\n\n"
        + "\n".join(f"Bullet: {b}\nWord: {w}\n{_json(kind=k)}" for w, b, k in _NAME_EXAMPLES)
        + f"\n\nBullet: {bullet}\nWord: {name}"
    )


# --- text helpers ------------------------------------------------------------

def _date_inside(date, text):
    """True for "Aug 2024" when the resume says "August 2024"."""
    m = re.fullmatch(r"([A-Za-z]{3})[a-z]*\.? (\d{4})", date.strip())
    return bool(re.search(rf"\b{m[1]}[a-z]*\.? {m[2]}\b", text, re.I)) if m else _inside(date, text)


def norm(text):
    return re.sub(r"[^a-z0-9+#]+", " ", text.lower()).strip()


def _inside(needle, haystack):
    return bool(norm(needle)) and f" {norm(needle)} " in f" {norm(haystack)} "
