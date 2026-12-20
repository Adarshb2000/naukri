// The AI review: pointers from the local model. It never changes the score or the resume.
import { unknownNames } from "./names.js";
import { findSkills, HARD_SKILLS } from "./skills.js";

const STATUS = {
  partial: { label: "Close", tip: "This is the nearest line. If you have done what is asked, say so plainly." },
  missing: { label: "Not shown", tip: "Nothing on your resume shows this. Add it only if it is true." },
  met: { label: "Shown", tip: "" },
};

export function buildRequest({ file, resume }, jd) {
  const lines = file.lines.map((l) => l.text.replace(/\s+/g, " ").trim()).filter((t) => /[\p{L}\p{N}]/u.test(t));
  // Job headings name employers, which are not private project names.
  const headings = lines.filter((t) => /\b(19|20)\d\d\b/.test(t) && !/^[•●▪*–-]/.test(t)).join("\n");
  // A wrapped bullet is one sentence. The model has to see it as one line.
  const joined = joinWrapped(lines, resume.bullets);
  return {
    lines: joined.map((t) => t.slice(0, 1000)).slice(0, 300),
    bullets: resume.bullets.slice(0, 30).map((b) => ({ text: b.slice(0, 800), names: unknownNames(b, headings).slice(0, 6) })),
    jd: jd.slice(0, 10000),
  };
}

export function joinWrapped(lines, bullets) {
  const bare = (t) => t.replace(/^[•●▪■◦‣∙·○➢➤✓*–-]\s*/, "");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const whole = bullets.find((b) => b !== bare(lines[i]) && b.startsWith(`${bare(lines[i])} `));
    if (!whole || lines[i].length < 12) { out.push(lines[i]); continue; }
    let text = bare(lines[i]), next = i;
    while (text.length < whole.length && next + 1 < lines.length) text += ` ${lines[++next]}`;
    if (text === whole) { out.push(`• ${whole}`); i = next; } else out.push(lines[i]);
  }
  return out;
}

/**
 * The model sometimes misses a tool that is plainly on the page. When the requirement names
 * known skills and the resume has them, the skills list decides.
 */
export function applyKnown(match, lines) {
  if (match.status === "met") return match;
  const asked = [...new Set(findSkills(match.requirement, HARD_SKILLS, { longestOnly: true }).map((s) => s.name))];
  const where = asked.map((name) => {
    const hits = lines.filter((l) => findSkills(l).some((s) => s.name === name));
    return hits.find((l) => l.startsWith("•")) ?? hits[0];
  });
  const enough = /\bor\b/i.test(match.requirement) ? where.some(Boolean) : where.length > 0 && where.every(Boolean);
  return enough ? { ...match, status: "met", line: where.find(Boolean) } : match;
}

/** The resume lines that a line the model was given, or a bullet, came from. */
export function locate(resume, text) {
  const bare = text.replace(/^•\s*/, "");
  const b = resume.bullets.findIndex((x) => x === bare || (bare.length >= 800 && x.startsWith(bare)));
  if (b >= 0) return resume.bulletLines[b];
  const n = resume.lines.findIndex((l) => l.text.replace(/\s+/g, " ").trim() === text);
  return n >= 0 ? [n] : [];
}

export function createReview(h, ui) {
  const button = h("button", { type: "button" }, "Review with AI");
  const note = h("p", { className: "note" });
  const bar = h("progress", { hidden: true, max: 1, value: 0, ariaLabel: "Review progress" });
  const list = h("div");
  const el = h("section", { className: "ai" }, h("h2", {}, "AI review"), note, button, bar, list);
  let current = null, jdText = "", key = "", stop = null, found = null;

  const idle = () => {
    button.textContent = "Review with AI";
    note.className = "note";
    note.textContent = `A small model on this server reads ${jdText ? "your resume against the job description" : "your bullet points"} and points at what to look at. It does not rewrite anything or change the score. Your text goes to this server only and is not stored.`;
  };
  const fail = (text) => { note.className = "error"; note.textContent = text; };

  function update(checked, jd) {
    const next = `${checked.file.name}|${checked.resume.text}|${jd}`;
    if (next === key) return;
    [current, jdText, key] = [checked, jd, next];
    stop?.abort();
    stop = found = null;
    bar.hidden = true;
    list.replaceChildren();
    idle();
  }
  const at = (text) => locate(current.resume, text);

  async function run() {
    if (stop) { stop.abort(); return; }
    const mine = (stop = new AbortController());
    const request = buildRequest(current, jdText);
    found = { matches: [], bullets: [], profile: null };
    list.replaceChildren();
    idle();
    button.textContent = "Stop";
    bar.hidden = false;
    bar.removeAttribute("value");
    let finished = false;
    try {
      const response = await fetch("/api/review", { method: "POST", signal: mine.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) });
      if (!response.ok) {
        const detail = (await response.json().catch(() => ({}))).detail;
        throw new Error(response.status === 422 ? "This resume is too long for the model." : typeof detail === "string" ? detail : "The AI review is not available on this server.");
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const parts = (rest + value).split("\n");
        rest = parts.pop();
        for (const p of parts) {
          if (mine !== stop) return;
          const e = JSON.parse(p);
          if (e.type === "error") throw new Error("The model stopped answering. Anything found so far is below. Try again in a minute.");
          if (e.type === "wait") note.textContent = "Waiting for the model. It may be loading or busy with another review.";
          if (e.type === "progress") { bar.value = e.done / e.total; note.textContent = `Reading, ${e.done} of ${e.total} checks done.`; }
          if (e.type === "match") found.matches.push(applyKnown(e, request.lines));
          if (e.type === "bullet") found.bullets.push(e);
          if (e.type === "profile") found.profile = e;
          if (e.type === "done") finished = true;
          if (["match", "bullet", "profile", "done"].includes(e.type)) show(finished);
        }
      }
      if (!finished) throw new Error("The connection closed early. Anything found so far is below.");
      note.textContent = "Done. A small model makes mistakes, so check each pointer against what you know.";
    } catch (e) {
      if (mine !== stop) return;
      if (e.name === "AbortError") note.textContent = "Stopped. Anything found so far is below.";
      else fail(e instanceof TypeError ? "Could not reach the server." : e.message);
    } finally {
      if (mine === stop) {
        stop = null;
        bar.hidden = true;
        button.textContent = "Review again";
      }
    }
  }

  function show(finished) {
    const { matches, bullets, profile } = found;
    const rank = { missing: 0, partial: 1, met: 2 };
    const sorted = [...matches].sort((a, b) => b.must - a.must || rank[a.status] - rank[b.status]);
    const problems = bullets.filter((b) => b.vague || b.no_result || b.names.length);
    list.replaceChildren(...[
      matches.length > 0 && h("div", {}, h("h3", {}, "What the job asks for"),
        h("ul", { className: "asks" }, sorted.map((m) => h("li", {},
          h("em", { className: m.status }, STATUS[m.status].label),
          h("div", {}, h("strong", {}, m.requirement), !m.must && h("small", {}, "Preferred"),
            m.line && (ui.where(at(m.line), m.requirement, m.status === "met" ? "good" : "note", m.line.replace(/^•\s*/, ""))
              ?? h("q", {}, m.line.replace(/^•\s*/, ""))), STATUS[m.status].tip && h("p", {}, STATUS[m.status].tip)))))),
      bullets.length > 0 && h("div", {}, h("h3", {}, "Bullets to look at"),
        problems.length ? h("ul", { className: "asks one" }, problems.map((b) => h("li", {}, h("div", {}, ui.where(at(b.bullet), "Bullet to look at", "bad", b.bullet) ?? h("q", {}, b.bullet),
          b.vague && h("p", {}, "Hard to tell what you did. Name the thing you built, changed or ran."),
          !b.vague && b.no_result && h("p", {}, "Says what you did but not what came of it. Add the effect if you know it."),
          b.names.length > 0 && h("p", {}, `Would someone outside the company know ${b.names.join(", ")}? If not, say in a few words what it is.`)))))
          : finished && h("p", {}, "Nothing stood out.")),
      profile && h("details", {}, h("summary", {}, "What the model read from your resume"),
        h("ul", {}, profile.jobs.map((j) => h("li", {}, `${j.title}, ${j.company || "employer not read"}${j.start ? `, ${j.start} to ${j.end || "?"}` : ""}${j.internship ? " (internship)" : ""}`))),
        h("p", {}, `Skills: ${profile.skills.join(", ") || "none found"}`)),
    ].filter(Boolean));
    ui.sync();
  }

  button.addEventListener("click", run);
  return { el, update };
}
