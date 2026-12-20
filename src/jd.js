// The job description moves the base score by at most 10 points either way.
// Every pointer carries its own signed share, and the shares add up to the total.
import { findSkills, HARD_SKILLS, SOFT_SKILLS } from "./skills.js";

export const FACTORS = { hard: 5.5, title: 1.5, years: 0.75, degree: 0.75, soft: 0.75, terms: 0.75 };
export const MAX_SHIFT = Object.values(FACTORS).reduce((a, b) => a + b, 0);

const OPTIONAL = /\b(preferred|nice[- ]to[- ]have|good[- ]to[- ]have|bonus|a plus|desirable|desired)\b/i;
const REQUIRED = /\b(required|requirements?|must[- ]have|qualifications|responsibilities|what you('|’)ll|you have|minimum)\b/i;

const ROLE = "engineer|developer|manager|analyst|designer|scientist|architect|consultant|administrator|specialist|coordinator|accountant|nurse|teacher|recruiter|writer|editor|marketer|executive|assistant|associate|director|lead|technician|representative|tester|sde|swe";

export const normalTitle = (t) => t.toLowerCase()
  .replace(/\b(sde|swe)\b[\s-]*(\d|i{1,3}|iv|v)?\b|\bsde\d\b/g, "software engineer")
  .replace(/\bsoftware development engineer\b/g, "software engineer")
  .replace(/\bdeveloper\b/g, "engineer").replace(/\bback[- ]end\b/g, "backend").replace(/\bfront[- ]end\b/g, "frontend")
  .replace(/\b(senior|sr|junior|jr|staff|principal|lead(?= \w)|intern|entry[- ]level|mid[- ]level|i{1,3}|iv|v|\d+)\b\.?/g, " ")
  .replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();

function jobTitle(jd) {
  const lines = jd.split("\n").map((l) => l.trim()).filter(Boolean);
  const labelled = jd.match(/^\s*(?:job title|title|role|position)\s*[:–-]\s*(.{3,70})$/im)?.[1];
  const head = lines.slice(0, 4).find((l) => l.split(/\s+/).length <= 9 && !/[.!?]$/.test(l) && new RegExp(`\\b(${ROLE})\\b|\\bsde\\d`, "i").test(l));
  const prose = jd.match(new RegExp(`(?:looking for|seeking|hiring|join us as|as)\\s+(?:an?|our next)\\s+((?:[\\w/+-]+\\s+){0,4}(?:${ROLE})\\b)`, "i"))?.[1];
  const t = labelled ?? head ?? prose;
  return t?.split(/\s[-–|@(]\s?|,|\sat\s|\(/)[0].trim();
}

// When several levels are named ("Bachelor's or Master's"), the lowest one is the requirement.
// A bare "degree in" counts as a bachelor's only when no other level names it.
const DEGREES = [
  [3, "doctorate", /\bph\.?\s?d\b|\bdoctorate\b/i],
  [2, "master's degree", /\bmaster(?:'s|’s|s)?\s+(?:degree|of|in|or)\b|\bM\.?\s?Tech\b|\bMBA\b|\bM\.?Sc\b|\bM\.S\.|\bMCA\b|\bMSN\b/i],
  [1, "bachelor's degree", /\bbachelor|\bB\.?\s?Tech\b|\bB\.E\.|\bB\.?Sc\b|\bB\.S\.|\bBS\/MS\b|\bBCA\b|\bBSN\b|\bB\.?Com\b|\bundergraduate degree\b|(?<!\b(?:master(?:'s|’s|s)?|doctoral|ph\.?\s?d\.?|associate(?:'s|’s|s)?)\s+)\bdegree in\b/i],
];

function yearsWanted(jd) {
  const all = [...jd.matchAll(/(\d{1,2})\s*(?:\+|(?:-|–|to)\s*\d{1,2}\s*\+?)?\s*(?:years?|yrs?)\b([^.\n]{0,70})/gi)]
    .filter((m) => /experience|exp\b|working|building|develop|hands-on/i.test(m[2]) && +m[1] <= 20).map((m) => +m[1]);
  return all.length ? Math.max(...all) : null;
}

const STOP = new Set("about above across after again against ability able along also always among another around based because before being below benefits best better between both bring build building business candidate candidates career clear closely company could create current deliver description design develop developing development different drive during each employees employer employment engineer engineering engineers ensure environment equal every excellent experience experienced features field first following from full global good great grow growth have help high hiring impact include including industry into join knowledge learn level life like location looking make manage many more most must need needs offer office only opportunity opportunities other others over part people perform plus position preferred problem problems process product products production professional provide quality related required requirements responsibilities responsible right role salary services should similar skills software solution solutions some status strong such support systems system team teams technical technologies technology than that their them then there these they things this those through time tools understanding using value well what when where which while will with within without work working world would write writing written year years your you’ll you'll degree bachelor bachelors master computer science applications application users customers customer code coding modern scale large real".split(" "));

// Company boilerplate: equal-opportunity text, "about us" lines and job-board chrome.
// These sentences say nothing about the job, so they are dropped before anything is read.
const BOILER = /\b(equal (employment )?opportunity|does not discriminate|without regard to|regardless of (race|gender|age)|reasonable accommodations?|recruiting fraud|background checks?|arrest and conviction|e-?verify|founded in \d{4}|our mission|is an? (global|leading|world|fast-growing)|we offer|benefits include|parental leave|apply now|save job|job id|requisition id|posted:?\s+\d+ days?)\b/i;
export const stripBoilerplate = (jd) =>
  jd.split("\n").map((l) => l.split(/(?<=[.!?])\s+/).filter((s) => !BOILER.test(s)).join(" ")).join("\n");

function repeatedTerms(jd, skip) {
  const counts = {}, lower = new Set(), named = new Set();
  const blank = (t, s, e) => t.slice(0, s) + " ".repeat(e - s) + t.slice(e);
  let clean = skip.reduce((t, s) => blank(t, s.start, s.end), jd);
  for (const m of [...clean.matchAll(/\S+@\S+|https?:\/\/\S+|www\.\S+/g)]) clean = blank(clean, m.index, m.index + m[0].length);
  for (const m of clean.matchAll(/[A-Za-z][A-Za-z-]{4,}/g)) {
    const w = m[0].toLowerCase();
    if (STOP.has(w)) continue;
    counts[w] = (counts[w] ?? 0) + 1;
    if (/^[a-z]/.test(m[0])) lower.add(w);
    // A capital after a lowercase word, as in "at Globex", marks a name.
    else if (/\b[a-z]+[\s,]+$/.test(clean.slice(Math.max(0, m.index - 30), m.index))) named.add(w);
  }
  // "merchant" and "merchants" are one term.
  for (const w of Object.keys(counts)) {
    const one = w.slice(0, -1);
    if (w.endsWith("s") && counts[one]) { counts[one] += counts[w]; delete counts[w]; if (lower.has(w)) lower.add(one); }
  }
  // Company and product names are never written in lowercase.
  return Object.entries(counts).filter(([w, n]) => n >= 2 && (lower.has(w) || !named.has(w)))
    .sort((a, b) => b[1] - a[1]).slice(0, 8);
}

// "Java, Python or Go" asks for one of three, so they are judged together.
function groupAlternatives(text, hits) {
  const groups = [];
  let run = [];
  const flush = () => {
    if (!run.length) return;
    const joined = text.slice(run[0].start, run.at(-1).end);
    const either = run.length > 1 && /\bor\b/i.test(joined.replace(/\band\/or\b/gi, "or"));
    if (either) groups.push(run); else groups.push(...run.map((h) => [h]));
    run = [];
  };
  for (const h of hits) {
    const between = run.length ? text.slice(run.at(-1).end, h.start) : "";
    if (run.length && !/^[\s,/]*(?:and\/or|or)?[\s,/]*$/i.test(between)) flush();
    if (run.length && /\n/.test(between)) flush();
    run.push(h);
  }
  flush();
  return groups;
}

export function adjustForJob(jd, r) {
  jd = stripBoilerplate(jd);
  const items = [];
  // lines: where on the resume the item was found, when it has a place.
  const push = (factor, share, ok, label, tip, lines = []) =>
    items.push({ factor, points: ok === null ? 0 : ok ? share : -share, ok, label, tip, lines: [...new Set(lines)].sort((a, b) => a - b) });
  const linesOf = (hits, names) => hits.filter((s) => names.includes(s.name)).map((s) => r.lineAt(s.start));
  const notes = [];

  // Hard skills: the largest share, as in Jobscan's published order.
  const wanted = new Map();
  let optional = false, offset = 0;
  const skillHits = [];
  for (const line of jd.split("\n")) {
    const short = line.trim().split(/\s+/).length <= 8;
    if (short && OPTIONAL.test(line)) optional = true;
    else if (short && REQUIRED.test(line)) optional = false;
    const hits = findSkills(line, HARD_SKILLS, { longestOnly: true });
    skillHits.push(...hits.map((h) => ({ ...h, start: h.start + offset, end: h.end + offset })));
    const weight = optional || OPTIONAL.test(line) ? 1 : 2;
    for (const g of groupAlternatives(line, hits)) {
      const names = [...new Set(g.map((h) => h.name))];
      const key = names.join(" or ");
      const old = wanted.get(key);
      wanted.set(key, { names, spelling: old?.spelling ?? g.map((h) => h.text), weight: Math.max(weight, old?.weight ?? 0) });
    }
    offset += line.length + 1;
  }
  // A skill also asked for on its own should not count twice.
  for (const [key, w] of wanted) if (w.names.length > 1 && w.names.some((n) => wanted.has(n))) wanted.delete(key);

  const mine = findSkills(r.text);
  const have = new Set(mine.map((s) => s.name));
  const total = [...wanted.values()].reduce((s, w) => s + w.weight, 0);
  // With only one or two skills named, the evidence is thin, so the swing is smaller.
  const pool = FACTORS.hard * Math.min(1, wanted.size / 5);
  for (const [key, w] of wanted) {
    const got = w.names.filter((n) => have.has(n));
    const level = w.weight === 2 ? "" : " (preferred)";
    const exact = w.spelling.find((s) => new RegExp(`(?<![a-z0-9])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(r.text));
    push("hard", (pool * w.weight) / total, got.length > 0, (got.length ? got.join(", ") : key) + level,
      got.length ? (exact ? "On your resume." : `You write it differently. Also use the posting's wording: "${w.spelling[0]}".`)
        : w.names.length > 1 ? "None of these found. Add one only if you have used it." : "Not found. Add it only if you have used it.",
      linesOf(mine, got));
  }
  if (!wanted.size) notes.push("No known hard skills were recognised in this job description, so that factor is 0.");

  const title = jobTitle(jd);
  const want = title && normalTitle(title);
  if (want) {
    const resume = normalTitle(`${r.sections.top.map((l) => l.text).join(" . ")} . ${r.sectionText("summary")} . ${r.sectionText("experience")}`);
    const words = want.split(" ");
    const exact = ` ${resume} `.includes(` ${want} `);
    const head = words.slice(-1)[0];
    const near = !exact && words.length > 1 && new RegExp(`\\b${head}\\b`).test(resume) && words.filter((w) => resume.split(" ").includes(w)).length / words.length >= 0.6;
    push("title", FACTORS.title, exact ? true : near ? null : false, title,
      exact ? "Your resume carries this title or an equal one." : near ? "Close, but not this exact title. Use it in your summary if it is accurate."
        : "Title not found. Name the role in your summary if it fits your work.");
  } else notes.push("No job title was recognised, so that factor is 0.");

  const years = yearsWanted(jd);
  if (years != null) {
    const stated = +(r.sectionText("summary").match(/(\d{1,2})\+?\s*(?:years?|yrs?)/i)?.[1] ?? 0);
    const mineY = Math.max(r.months / 12, stated);
    const shown = Math.round(mineY * 10) / 10;
    push("years", FACTORS.years, mineY >= years ? true : mineY >= years - 0.5 ? null : false, `${years}+ years of experience`,
      mineY ? `Your dates show about ${shown} years, not counting internships.` : "No dated full-time experience could be read.",
      r.jobs.filter((j) => !j.intern).map((j) => j.n));
  }

  const asked = DEGREES.filter(([, , re]) => re.test(jd)).at(-1);
  if (asked) {
    const got = DEGREES.find(([, , re]) => re.test(r.sectionText("education") || r.text));
    const equivalent = /equivalent (practical |work |professional )?experience/i.test(jd);
    const ok = (got?.[0] ?? 0) >= asked[0];
    push("degree", FACTORS.degree, ok ? true : equivalent ? null : false, asked[1][0].toUpperCase() + asked[1].slice(1),
      ok ? "Your education meets this." : equivalent ? "Not found, but the posting accepts equivalent experience." : "Not found in your education section.");
  }

  const softHits = findSkills(jd, SOFT_SKILLS);
  const soft = [...new Set(softHits.map((s) => s.name))];
  const softMine = findSkills(r.text, SOFT_SKILLS);
  const mySoft = new Set(softMine.map((s) => s.name));
  for (const s of soft) push("soft", FACTORS.soft / soft.length, mySoft.has(s), s,
    mySoft.has(s) ? "Shown on your resume." : "Not found. Show it through a result instead of listing it.", linesOf(softMine, [s]));

  // Level words such as "senior" are dropped from the title match, but they are still part of the title.
  const titleWords = new Set([...(want ?? "").split(" "), ...(title ?? "").toLowerCase().split(/[^a-z]+/)]);
  const terms = repeatedTerms(jd, [...skillHits, ...softHits]).filter(([w]) => !titleWords.has(w));
  const low = r.text.toLowerCase();
  for (const [w, n] of terms) {
    const stem = w.replace(/(ies|s)$/, "");
    const ok = low.includes(stem);
    push("terms", FACTORS.terms / terms.length, ok, w, `Used ${n} times in the posting${ok ? " and on your resume." : ", not on your resume."}`,
      r.lines.flatMap((l, i) => (l.text.toLowerCase().includes(stem) ? [i] : [])));
  }

  const shift = items.reduce((s, i) => s + i.points, 0);
  return { items, notes, shift: Math.round(shift * 10) / 10, title, short: jd.trim().split(/\s+/).length < 30 };
}

export const finalScore = (base, shift = 0) => Math.max(0, Math.min(100, Math.round(base + shift)));
