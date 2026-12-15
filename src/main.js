import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { checkFile } from "./check.js";
import { GROUPS } from "./score.js";
import { createReview } from "./review.js";
import { adjustForJob, finalScore, FACTORS, MAX_SHIFT } from "./jd.js";
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const $ = (id) => document.getElementById(id);
// Resume and posting text is only ever inserted as text, never as HTML.
const h = (tag, props = {}, ...kids) => {
  const { style, ...rest } = props;
  const el = Object.assign(document.createElement(tag), rest);
  for (const [k, v] of Object.entries(style ?? {})) el.style.setProperty(k, v);
  el.append(...kids.flat().filter((k) => k != null && k !== false));
  return el;
};

const review = createReview(h);
let checked = null;
let turn = 0;

async function load(file) {
  if (!file) return;
  const mine = ++turn;
  $("status").className = "";
  $("status").textContent = `Reading ${file.name}…`;
  try {
    const done = await checkFile(file.name, await file.arrayBuffer(), pdfjs);
    if (mine !== turn) return;
    checked = done;
    $("dropTitle").textContent = file.name;
    $("dropHint").textContent = "Choose or drop another file to replace it.";
    $("status").textContent = "";
    render();
  } catch (e) {
    if (mine !== turn) return;
    checked = null;
    $("results").hidden = true;
    // The failed file is not loaded, so the drop box must not keep naming the previous one.
    $("dropTitle").textContent = "Choose your resume";
    $("dropHint").textContent = "or drop it here. PDF, DOCX or TXT.";
    $("status").className = "error";
    const expected = e.name === "PasswordException" || /not supported/.test(e.message);
    $("status").textContent = e.name === "PasswordException"
      ? "This PDF has a password. Remove it and try again."
      : /not supported/.test(e.message) ? e.message : `Could not read ${file.name}. The file may be damaged. Export it again and retry.`;
    // A wrong file type or password is the user's to fix, so only other failures are logged.
    if (!expected) console.warn(e);
  }
}

const signed = (n, d = 1) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(d)}`;
const verdict = (n) => (n >= 85 ? "Strong" : n >= 70 ? "Good, with fixes worth making" : n >= 50 ? "Needs work" : "Likely to be misread");
const FACTOR_NAMES = { hard: "Hard skills", title: "Job title", years: "Experience", degree: "Education", soft: "Soft skills", terms: "Repeated words" };

function render() {
  if (!checked) return;
  const { result, file, resume } = checked;
  const text = $("jd").value.trim();
  review.update(checked, text);
  const jd = text ? adjustForJob(text, resume) : null;
  const score = finalScore(result.base, jd?.shift);
  const open = new Set([...document.querySelectorAll("#results details[open]")].map((d) => d.dataset.key));
  $("results").replaceChildren(...[scorePanel(score, result, jd), jd && jobPanel(jd), review.el, fixes(result), groups(result), parserPanel(file)].filter(Boolean));
  for (const d of document.querySelectorAll("#results details")) if (open.has(d.dataset.key)) d.open = true;
  $("results").hidden = false;
}

function scorePanel(score, result, jd) {
  const base = Math.round(result.base);
  return h("section", { className: "score" },
    h("div", { className: "number" }, h("b", {}, String(score)), h("span", {}, "out of 100")),
    h("div", { className: "reading" },
      h("h2", {}, verdict(score)),
      h("div", { className: "ruler", role: "img", ariaLabel: jd ? `Resume ${base}, after the job description ${score}` : `Score ${score} out of 100` },
        h("i", { className: "fill", style: { width: `${Math.min(base, score)}%` } }),
        jd && score !== base && h("i", { className: score > base ? "gain" : "loss", style: { left: `${Math.min(base, score)}%`, width: `${Math.abs(score - base)}%` } })),
      h("p", {}, jd ? `Resume ${result.base.toFixed(1)}, job description ${signed(jd.shift)}, rounded to ${score}.`
        : "This is the resume on its own. Paste a job description to see how it moves."),
      result.limit && h("p", { className: "limit" }, `Held at ${result.limit.to} because ${result.limit.why}. The checks alone add up to ${result.raw}.`)));
}

function jobPanel(jd) {
  const list = (items) => h("ul", { className: "pointers" }, items.map((i) => h("li", {},
    h("span", { className: `pts ${i.points > 0 ? "up" : i.points < 0 ? "down" : ""}` }, signed(i.points, 2)),
    h("div", {}, h("strong", {}, i.label), h("small", {}, FACTOR_NAMES[i.factor]), h("p", {}, i.tip)))));
  const order = (a, b) => Math.abs(b.points) - Math.abs(a.points);
  const down = jd.items.filter((i) => i.points < 0).sort(order);
  const up = jd.items.filter((i) => i.points > 0).sort(order);
  const even = jd.items.filter((i) => i.points === 0);
  const sum = (a) => a.reduce((s, i) => s + i.points, 0);
  const totals = Object.keys(FACTORS).map((f) => [f, jd.items.filter((i) => i.factor === f)]).filter(([, i]) => i.length);
  return h("section", { className: "job" },
    h("h2", {}, `How the job description moved your score: ${signed(jd.shift)}`),
    jd.short && h("p", { className: "limit" }, "This posting is very short, so treat the result as rough. Paste the full text for a better reading."),
    h("ul", { className: "factors" }, totals.map(([f, i]) => h("li", {}, FACTOR_NAMES[f], h("b", {}, signed(sum(i), 2))))),
    h("div", { className: "two" },
      h("div", {}, h("h3", {}, `Lowered it: ${signed(sum(down), 2)}`), down.length ? list(down) : h("p", {}, "Nothing.")),
      h("div", {}, h("h3", {}, `Raised it: ${signed(sum(up), 2)}`), up.length ? list(up) : h("p", {}, "Nothing."))),
    even.length > 0 && h("div", {}, h("h3", {}, "Close, no change"), list(even)),
    jd.notes.map((n) => h("p", { className: "note" }, n)));
}

function fixes(result) {
  const todo = result.checks.filter((c) => c.earned < c.max).sort((a, b) => (b.max - b.earned) - (a.max - a.earned)).slice(0, 5);
  if (!todo.length) return null;
  return h("section", {}, h("h2", {}, "Fix these first"),
    h("ol", { className: "fixes" }, todo.map((c) => h("li", {},
      h("span", { className: "pts" }, `+${(c.max - c.earned).toFixed(1)}`), h("div", {}, h("strong", {}, c.label), h("p", {}, `${c.detail} ${c.fix}`))))));
}

function groups(result) {
  return h("section", {}, h("h2", {}, "Every check"), GROUPS.map((g) => {
    const checks = result.checks.filter((c) => c.group === g.id);
    const total = (k) => Math.round(checks.reduce((s, c) => s + c[k], 0) * 10) / 10;
    return h("div", { className: "group" },
      h("h3", {}, g.name, h("span", {}, `${total("earned")} of ${total("max")}`)),
      checks.map((c) => {
        const el = h("details", { className: c.status },
          h("summary", {}, h("em", {}, { pass: "Pass", warn: "Partly", fail: "Fix" }[c.status]), h("span", {}, c.label), h("b", {}, `${c.earned}/${c.max}`)),
          h("p", {}, c.detail), c.fix && h("p", {}, c.fix),
          c.evidence.length > 0 && h("ul", {}, c.evidence.map((e) => h("li", {}, e))));
        el.dataset.key = c.label;
        return el;
      }));
  }));
}

function parserPanel(file) {
  const el = h("details", { className: "raw" }, h("summary", {}, "See the text a parser gets from your file"),
    h("p", {}, file.columns ? "Your columns are read straight across here, the way a simple parser would." : "If something is missing or out of order here, an employer's system may have the same problem."),
    h("pre", {}, file.parserView));
  el.dataset.key = "raw";
  return el;
}

const link = (href, text) => h("a", { href, target: "_blank", rel: "noreferrer" }, text);
$("method").append(
  h("p", {}, "There is no industry-standard ATS score. The vendors below say what they check but do not publish their point weights. The checks here come from their documentation. The points, thresholds and limits are this app's own choices."),
  h("ul", {},
    h("li", {}, "Parsing: ", link("https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse", "Greenhouse"), " lists columns, tables, scanned images, contact details in headers and files over 2.5 MB as causes of failed parsing. ",
      link("https://developer.textkernel.com/tx-platform/v10/resume-parser/overview/parser-output/", "Textkernel"), " flags missing sections, missing job dates, columns and missing contact details."),
    h("li", {}, "Content: ", link("https://enhancv.com/resources/resume-checker/", "Enhancv"), " checks numbers, repetition, bullet length, sections and date consistency. ",
      link("https://resumeworded.com/score-guide", "Resume Worded"), " groups its checks into impact, brevity and style."),
    h("li", {}, "Job match: ", link("https://www.jobscan.co/jobscan-tutorial", "Jobscan"), " ranks hard skills first, then education, job title, soft skills and other keywords. This app puts job title ahead of education and adds years of experience."),
    h("li", {}, "Rejection: in a small ", link("https://enhancv.com/blog/does-ats-reject-resumes/", "Enhancv survey"), " of 25 US recruiters, 23 said their system does not reject resumes automatically for formatting, content or design.")),
  h("p", {}, `A job description moves the score by at most ${MAX_SHIFT} points either way: ${Object.entries(FACTORS).map(([k, v]) => `${FACTOR_NAMES[k].toLowerCase()} ${v}`).join(", ")}. Each item found adds its share and each one missing takes the same share away. Required skills count double preferred ones.`),
  h("p", {}, "Not checked: spelling, grammar, whether claims are true, and skills outside the built-in list. English resumes only."));

$("file").addEventListener("change", (e) => { load(e.target.files[0]); e.target.value = ""; });
for (const t of ["dragover", "drop"]) window.addEventListener(t, (e) => e.preventDefault());
$("drop").addEventListener("dragover", () => $("drop").classList.add("over"));
$("drop").addEventListener("dragleave", () => $("drop").classList.remove("over"));
$("drop").addEventListener("drop", (e) => { $("drop").classList.remove("over"); load(e.dataTransfer.files[0]); });
let timer;
$("jd").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(render, 300); });
