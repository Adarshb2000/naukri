// Splits resume lines into the fields an ATS profile holds.
const SECTIONS = {
  experience: /^(work|professional|relevant|employment|career|industry)?\s*(experience|history|employment)s?$|^(work|professional) background$|^internships?$/,
  education: /^(education|academics?|academic (background|qualifications?|details)|qualifications?|education (and|&) (training|certifications?))$/,
  skills: /^(technical|key|core|professional|relevant)?\s*(skills?|competenc(y|ies)|proficienc(y|ies)|expertise|technologies|tech stack)(\s*(&|and|\/)\s*(tools|technologies|abilities|interests|expertise|competencies))?$|^skill set$/,
  summary: /^((professional|career|executive|profile)?\s*(summary|profile|objective)|about( me)?)$/,
  projects: /^(personal|academic|key|selected|side|notable)?\s*projects?$/,
  certifications: /^(licenses?|certifications?|certificates?|courses|training)(\s*(&|and)\s*(licenses?|certifications?|training|courses))?$/,
  achievements: /^(key\s*)?(achievements?|awards?|honou?rs?|accomplishments?)(\s*(&|and)\s*\w+)?$/,
  other: /^(publications?|languages?|interests?|hobbies|volunteer(ing)?( experience| work)?|references?|activities|extracurriculars?|extracurricular activities|leadership|involvement|positions? of responsibility)$/,
};

export const BULLET = /^[•●▪■◦‣∙·○➢➤✓*–-]\s*/;
const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const POINT = `(?:(?:${MONTHS})\\.?,?\\s*(?:'\\d{2}|\\d{4})|\\d{1,2}/\\d{4}|\\d{4}-\\d{2}|(?:19|20)\\d{2})`;
export const RANGE = new RegExp(`(?<![\\w/])(${POINT})\\s*(?:-|–|—|−|to|until)+\\s*(${POINT}|present|current|now|till date|ongoing)(?![\\w/])`, "gi");
const MONTH_NO = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

function dateStyle(s) {
  if (/^\d{4}$/.test(s)) return "2024";
  if (/^\d{1,2}\//.test(s)) return "01/2024";
  if (/^\d{4}-/.test(s)) return "2024-01";
  if (/^may\b/i.test(s)) return null; // "May" is both the short and the long form
  const word = s.match(/^[a-z]+\.?/i)?.[0] ?? "";
  if (word.endsWith(".")) return "Jan. 2024";
  return word.length <= 4 && !/^(june|july)$/i.test(word) ? "Jan 2024" : "January 2024";
}

// Months since year 0. A bare year starts in January and ends in December.
function toMonth(s, isEnd, now) {
  if (/^(present|current|now|till|ongoing)/i.test(s)) return now.getFullYear() * 12 + now.getMonth() + 1;
  let m;
  if ((m = s.match(/^(\d{1,2})\/(\d{4})$/))) return +m[2] * 12 + +m[1] - 1 + (isEnd ? 1 : 0);
  if ((m = s.match(/^(\d{4})-(\d{2})$/))) return +m[1] * 12 + +m[2] - 1 + (isEnd ? 1 : 0);
  if ((m = s.match(/^(\d{4})$/))) return +m[1] * 12 + (isEnd ? 12 : 0);
  m = s.match(/^([a-z]{3})[a-z]*\.?,?\s*'?(\d{2,4})$/i);
  const year = m[2].length === 2 ? 2000 + +m[2] : +m[2];
  return year * 12 + MONTH_NO[m[1].toLowerCase()] + (isEnd ? 1 : 0);
}

export function findRanges(text, now) {
  return [...text.matchAll(RANGE)].map((m) => ({
    index: m.index, text: m[0], start: toMonth(m[1], false, now), end: toMonth(m[2], true, now),
    styles: [m[1], m[2]].filter((s) => /\d/.test(s)).map(dateStyle).filter(Boolean),
  }));
}

function unionMonths(ranges) {
  let total = 0, end = -Infinity;
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    if (r.end > end) total += r.end - Math.max(r.start, end);
    end = Math.max(end, r.end);
  }
  return total;
}

const headingKey = (t) => {
  let s = t.toLowerCase().replace(/[^a-z&/ ]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(?:[a-z] ){3,}[a-z]$/.test(s)) s = s.replace(/ /g, ""); // letter-spaced heading
  return s.length < 45 ? Object.keys(SECTIONS).find((k) => SECTIONS[k].test(s)) : undefined;
};

export function parseResume(lines, now = new Date()) {
  const text = lines.map((l) => l.text).join("\n");
  // Line numbers, so that every finding can be shown on the resume.
  const no = new Map(lines.map((l, i) => [l, i]));
  const starts = [];
  for (let i = 0, at = 0; i < lines.length; at += lines[i++].text.length + 1) starts.push(at);
  const lineAt = (index) => Math.max(0, starts.findLastIndex((s) => s <= index));
  const sections = { top: [] };
  let cur = "top";
  for (const line of lines) {
    const key = BULLET.test(line.text) || /[,;.]$/.test(line.text) ? undefined : headingKey(line.text);
    if (key) { cur = key; sections[cur] ??= []; } else sections[cur].push(line);
  }
  const sectionText = (k) => (sections[k] ?? []).map((l) => l.text).join("\n");

  const jobs = (sections.experience ?? []).flatMap((l, i, arr) =>
    findRanges(l.text, now).map((r) => ({ ...r, line: l.text, n: no.get(l),
      intern: /\bintern(ship)?\b/i.test(`${arr[i - 1] && !BULLET.test(arr[i - 1].text) ? arr[i - 1].text : ""} ${l.text}`) })));
  const found = [...collectBullets(sections.experience, no), ...collectBullets(sections.projects, no)];

  return {
    text, sections, sectionText, jobs, lineAt,
    bullets: found.map((b) => b.text), bulletLines: found.map((b) => b.lines),
    months: unionMonths(jobs.filter((j) => !j.intern)),
    allRanges: findRanges(text, now).map((r) => ({ ...r, n: lineAt(r.index) })),
    contact: findContact(lines, text),
    words: text.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length,
  };
}

function collectBullets(lines = [], no) {
  const out = [];
  let open = null;
  const marked = lines.some((l) => BULLET.test(l.text));
  for (const l of lines) {
    const hasRange = new RegExp(RANGE.source, "i").test(l.text);
    if (BULLET.test(l.text)) out.push((open = { text: l.text.replace(BULLET, ""), x: l.x, lines: [no.get(l)] }));
    else if (!marked) { if (l.text.length > 45 && !hasRange) out.push({ text: l.text, lines: [no.get(l)] }); }
    else if (open && !hasRange && (open.text === "" || (l.x != null && l.x > open.x + 1))) {
      open.text = `${open.text} ${l.text}`.trim();
      open.lines.push(no.get(l));
    } else open = null;
  }
  return out.filter((b) => b.text.length > 8);
}

function findContact(lines, text) {
  const at = (re) => lines.findIndex((l) => re.test(l.text));
  const emailRe = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
  const phoneRe = /(?<![\w/.-])\+?\(?\d[\d\s().-]{7,15}\d(?![\w/])/;
  const top = lines.slice(0, 8).map((l) => l.text).join("\n");
  const phone = [...top.matchAll(new RegExp(phoneRe.source, "g")), ...text.matchAll(new RegExp(phoneRe.source, "g"))]
    .map((m) => m[0]).find((p) => { const n = p.replace(/\D/g, "").length; return n >= 10 && n <= 15 && !/^(19|20)\d\d\s*-\s*(19|20)/.test(p); });
  // A location counts only near the name, where parsers look for it.
  const location = lines.slice(0, 6).flatMap((l) => l.text.split(/\s*[|•·]\s*|\s{2,}/))
    .map((s) => s.replace(emailRe, "").trim())
    .find((s) => /^[A-Z][A-Za-z .'-]{2,25},\s*[A-Z][A-Za-z .]{1,25}(\s+\d{5,6})?$/.test(s) && s.split(" ").length <= 6) ??
    top.match(/\b(Bangalore|Bengaluru|Mumbai|Delhi|Hyderabad|Pune|Chennai|Kolkata|Gurgaon|Gurugram|Noida|London|New York|San Francisco|Seattle|Austin|Boston|Chicago|Toronto|Singapore|Berlin|Dubai|Sydney|Remote)\b/)?.[0];
  const name = lines.slice(0, 3).map((l) => l.text.split(/\s*[|•]\s*/)[0])
    .find((t) => /^[\p{L}.'’-]+(\s+[\p{L}.'’-]+){1,3}$/u.test(t) && !/resume|curriculum|vitae|engineer|developer|manager/i.test(t));
  return {
    email: text.match(emailRe)?.[0], emailLine: at(emailRe), phone, name, location,
    profile: text.match(/(?:linkedin\.com\/in\/|github\.com\/)[\w-]+/i)?.[0],
  };
}
