// The base score: 100 points over five groups. Vendors publish what they check
// but not their weights, so the points here are this app's own judgement.
import { findSkills } from "./skills.js";
import { BULLET } from "./parse.js";

export const GROUPS = [
  { id: "parse", name: "Readable by a parser" },
  { id: "contact", name: "Contact details" },
  { id: "structure", name: "Sections and dates" },
  { id: "content", name: "Bullet quality" },
  { id: "skills", name: "Skills and length" },
];

const ACTION = new Set(("achieve administer advise analyze analyse architect assemble assess audit author automate balance boost build built coach collaborate conduct configure consolidate construct coordinate create cut debug decrease define deliver deploy design develop devise diagnose direct document draft drive drove earn edit eliminate enable engineer enhance establish evaluate examine execute expand expedite facilitate forecast formulate found generate grow grew guide handle hire identify implement improve increase initiate inspect install integrate introduce investigate launch lead led maintain manage mentor migrate model modernize monitor negotiate operate optimize optimise orchestrate organize organise overhaul oversee oversaw own partner perform pilot pioneer plan prepare present prioritize process produce program prototype provide publish rebuild rebuilt recruit redesign reduce refactor replace research resolve restructure review revamp rewrite rewrote run ran save scale secure sell sold ship simplify solve spearhead standardize streamline strengthen supervise support teach taught test track train transform translate treat triage troubleshoot unify upgrade validate won write wrote").split(" "));
const WEAK = /^(responsible for|worked (on|with|as)|helped|assisted|involved in|participated|tasked with|duties|was |were |part of|contributed to)/i;
const FILLER = /\b(team player|hard[- ]?working|go-getter|self[- ]?starter|think outside the box|synergy|results[- ]driven|detail[- ]oriented|dynamic professional|passionate about|proven track record|best of breed)\b/gi;
const PERSONAL = /\b(date of birth|d\.?o\.?b\.?\s*:|marital status|father'?s name|passport (no|number)|religion|nationality\s*:|references available)/i;

export function isActionVerb(word) {
  const w = word.toLowerCase().replace(/[^a-z-]/g, "").replace(/^(re|co)-/, "");
  if (ACTION.has(w)) return true;
  const stems = [w.replace(/ed$/, ""), w.replace(/d$/, ""), w.replace(/ied$/, "y"), w.replace(/s$/, ""),
    w.replace(/ing$/, ""), w.replace(/ing$/, "e"), w.replace(/(.)\1(ed|ing)$/, "$1")];
  return stems.some((s) => ACTION.has(s)) || (/ed$/.test(w) && w.length > 4);
}

const firstWord = (b) => b.replace(/^[^A-Za-z]+/, "").split(/\s+/)[0] ?? "";
// A standalone number: "98%", "30K+", "$2M", "15 teams". Not a year, "S3" or "24/7".
export const hasMetric = (b) =>
  [...b.matchAll(/(?<![A-Za-z0-9/.])[$€£₹]?\d[\d,.]*\s?(%|\+|[KMBx]\b|bn\b|ms\b)?/g)]
    .some((m) => m[1] || /[$€£₹]/.test(m[0]) || !/^(19|20)\d\d\W*$/.test(m[0].trim()));

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const quote = (s, n = 110) => (s.length > n ? s.slice(0, n).replace(/\s\S*$/, "") + "…" : s);
const ratio = (got, target) => Math.min(1, got / target);

const UNPRINTABLE = /[\uE000-\uF8FF\uFFFD\x00-\x08\x0E-\x1F\x7F-\x9F]/;

/** Characters that show an icon or symbol did not survive text extraction. */
export function findGarbled(lines) {
  const out = [];
  for (const [n, { text }] of lines.entries()) {
    const bad = text.match(/[-�\x00-\x08\x0E-\x1F\x7F-\x9F]|\(cid:\d+\)|[¡¿](?=\d)|(?<=^|\s)[ï§Ð#](?=\s)/g);
    if (bad) out.push({ chars: bad, text, n });
  }
  return out;
}

export function scoreResume(file, r) {
  const checks = [];
  const add = (group, label, max, share, detail, fix = "", evidence = []) => {
    const earned = Math.round(max * Math.max(0, Math.min(1, share)) * 10) / 10;
    // Evidence is text plus the resume lines it is about (none when it has no one place).
    evidence = evidence.map((e) => (typeof e === "string" ? { text: e, lines: [] } : e));
    checks.push({ group, label, max, earned, detail, fix: earned < max ? fix : "", evidence,
      status: earned >= max ? "pass" : earned >= max * 0.5 ? "warn" : "fail" });
  };

  // 1. Readable by a parser: 30
  const noText = r.words < 40;
  add("parse", "Text can be extracted", 10, noText ? 0 : ratio(r.words, 120),
    noText ? `Only ${plural(r.words, "word")} came out of the file${file.images ? ", and it contains images. It is probably a scan" : ""}.`
      : `${r.words} words extracted.`,
    "Export the resume from your editor as a text PDF or DOCX. Do not scan it or save it as an image.");

  const layout = [file.columns && "text set in columns", file.tables && plural(file.tables, "table"),
    file.textBoxes && plural(file.textBoxes, "text box").replace("boxs", "boxes")].filter(Boolean);
  add("parse", "Single-column layout", 8, noText ? 0 : file.columns ? 0.2 : layout.length ? 0.5 : 1,
    noText ? "No text to check." : layout.length ? `Found ${layout.join(", ")}.`
      : file.layoutKnown ? "No columns, tables or text boxes found." : "A plain text file has no layout to go wrong.",
    "Use one column. Parsers that read across the page mix columns and table cells together.");

  const garbled = findGarbled(r.lines);
  const spaced = r.lines.map((l, n) => ({ ...l, n })).filter((l) => /(?:\b[A-Z] ){4,}[A-Z]\b/.test(l.text));
  const badLines = garbled.length + spaced.length;
  add("parse", "Clean characters", 6, noText ? 0 : 1 - badLines * 0.25,
    noText ? "No text to check." : badLines
      ? `${plural(badLines, "line")} with stray symbols or letter-spaced words.` : "No broken symbols found.",
    "Replace icons with plain words, and fix the font encoding behind any wrong symbol.",
    [...garbled.map((g) => ({ lines: [g.n], text: `${[...new Set(g.chars)].map((c) => /[-]/.test(c) ? "icon" : c).join(" ")} in: ${quote(g.text.replace(/[-]/g, "▯"))}` })),
      ...spaced.map((l) => ({ lines: [l.n], text: `letter-spaced: ${quote(l.text)}` }))].slice(0, 5));

  const mb = file.size / 1e6;
  add("parse", "File type and size", 3, mb > 2.5 ? 0.3 : file.type === "txt" ? 0.7 : 1,
    `${file.type.toUpperCase()}, ${mb < 0.1 ? Math.max(1, Math.round(file.size / 1e3)) + " KB" : mb.toFixed(1) + " MB"}.`,
    mb > 2.5 ? "Get the file under 2.5 MB, the largest resume Greenhouse will parse." : "Send a PDF or DOCX.");

  const hidden = /@/.test(file.marginText);
  const topThird = r.contact.emailLine >= 0 && r.contact.emailLine < Math.max(8, r.lines.length * 0.15);
  add("parse", "Contact details at the top of the body", 3, topThird && !hidden ? 1 : 0,
    hidden ? "Your email is in the page header or footer." : topThird ? "Found near the first line."
      : r.contact.email ? "Your email is far down the page." : "No email found in the body text.",
    "Put contact details in the main text, directly under your name.",
    r.contact.emailLine >= 0 && !topThird ? [{ text: quote(r.lines[r.contact.emailLine].text), lines: [r.contact.emailLine] }] : []);

  // 2. Contact details: 12
  const c = r.contact;
  add("contact", "Email", 4, c.email ? 1 : 0, c.email ?? "Not found.", "Add your email as visible text.");
  add("contact", "Phone", 3, c.phone ? 1 : 0, c.phone ? c.phone.trim() : "Not found.", "Add a phone number with its country code.");
  const linked = file.links.find((l) => /linkedin\.com|github\.com/i.test(l));
  add("contact", "Profile link", 2, c.profile ? 1 : linked ? 0.5 : 0,
    c.profile ?? (linked ? "A link exists, but its address is not in the visible text." : "Not found."),
    "Write the address out, such as linkedin.com/in/your-name. Some parsers read only visible text.");
  add("contact", "Location", 2, c.location ? 1 : 0, c.location ?? "Not found near your name.", "Add your city and country. Recruiters filter by location.");
  add("contact", "Name on its own line", 1, c.name ? 1 : 0, c.name ?? "The first lines do not look like a name.", "Put your full name alone on the first line.");

  // 3. Sections and dates: 20
  const has = (k) => (r.sections[k] ?? []).length > 0;
  add("structure", "Work experience section", 6, has("experience") ? 1 : has("projects") ? 0.6 : 0,
    has("experience") ? "Found." : has("projects") ? "Not found. A projects section partly stands in for it." : "Not found.",
    "Use a plain heading such as Experience.");
  add("structure", "Education section", 4, has("education") ? 1 : 0, has("education") ? "Found." : "Not found.", "Use the heading Education.");
  add("structure", "Skills section", 4, has("skills") ? 1 : 0, has("skills") ? "Found." : "Not found.", "List your skills under the heading Skills.");
  add("structure", "Job dates", 3, r.jobs.length && r.jobs.every((j) => j.end > j.start) ? 1 : 0,
    !r.jobs.length ? "No date ranges found under work experience." : r.jobs.every((j) => j.end > j.start)
      ? `${plural(r.jobs.length, "date range")} read.` : "A job ends before it starts.",
    "Give every job a start and end, such as Jan 2024 - Mar 2025.",
    r.jobs.filter((j) => j.end <= j.start).map((j) => ({ text: j.text, lines: [j.n] })));
  const styles = [...new Set(r.allRanges.flatMap((x) => x.styles))];
  add("structure", "One date format", 2, !r.allRanges.length ? 0 : styles.length <= 1 ? 1 : styles.length === 2 ? 0.5 : 0,
    !r.allRanges.length ? "No dates to compare." : styles.length <= 1 ? "All dates match." : `${styles.length} formats in use: ${styles.join(", ")}.`,
    "Pick one format and use it for every date.", styles.length > 1 ? r.allRanges.map((x) => ({ text: x.text, lines: [x.n] })) : []);
  const personal = r.text.match(PERSONAL);
  add("structure", "No unneeded personal details", 1, personal ? 0 : 1, personal ? `Found "${personal[0].trim()}".` : "None found.",
    "Remove it, unless employers in your country ask for it.",
    personal ? [{ text: personal[0].trim(), lines: [r.lineAt(personal.index)] }] : []);

  // 4. Bullet quality: 26
  const b = r.bullets.map((text, i) => ({ text, lines: r.bulletLines[i] }));
  const ev = (x, text = quote(x.text)) => ({ text, lines: x.lines });
  const none = "No bullet points found under experience or projects.";
  const addBullets = (label, max, share, detail, fix, evidence) =>
    add("content", label, max, b.length ? share : 0, b.length ? detail : none,
      b.length ? fix : "Describe each job in bullet points.", b.length ? evidence : []);
  const noMetric = b.filter((x) => !hasMetric(x.text));
  addBullets("Results with numbers", 10, ratio((b.length - noMetric.length) / b.length, 0.6),
    `${b.length - noMetric.length} of ${b.length} bullets have a number. Full points at 60%.`,
    "Add a real figure: time saved, volume handled, people served.", noMetric.map((x) => ev(x)));
  const weak = b.filter((x) => WEAK.test(x.text) || !isActionVerb(firstWord(x.text)));
  addBullets("Strong opening verbs", 6, 1 - weak.length / b.length,
    weak.length ? `${weak.length} of ${b.length} bullets open weakly.` : "Every bullet opens with an action.",
    "Open with what you did: built, led, cut, designed.", weak.map((x) => ev(x)));
  const count = (x) => x.text.split(/\s+/).length;
  const badLen = b.filter((x) => count(x) > 40 || count(x) < 6);
  addBullets("Bullet length", 4, 1 - badLen.length / b.length,
    badLen.length ? `${plural(badLen.length, "bullet")} outside 6 to 40 words.` : "All between 6 and 40 words.",
    "Split long bullets, and fill out or cut very short ones.", badLen.map((x) => ev(x, `${count(x)} words: ${quote(x.text)}`)));
  const tally = {};
  const opener = (x) => firstWord(x.text).toLowerCase();
  for (const x of b) tally[opener(x)] = (tally[opener(x)] ?? 0) + 1;
  const repeats = Object.entries(tally).filter(([, n]) => n >= 3);
  addBullets("Varied verbs", 3, 1 - repeats.reduce((s, [, n]) => s + n - 2, 0) / 4,
    repeats.length ? `Used three times or more: ${repeats.map(([w, n]) => `${w} (${n})`).join(", ")}.` : "No opening verb is used more than twice.",
    "Swap some of the repeats.", b.filter((x) => repeats.some(([w]) => w === opener(x))).map((x) => ev(x)));
  const filler = [...new Set([...r.text.matchAll(FILLER)].map((m) => m[0].toLowerCase()))];
  const FIRST = /\b(I|my|me)\b/;
  const firstPerson = FIRST.test(r.bullets.join("\n") + "\n" + r.sectionText("summary"));
  const linesWith = (re, among = r.lines) => among.filter((l) => re.test(l.text)).map((l) => r.lines.indexOf(l));
  const prose = [...r.bulletLines.flat().map((n) => r.lines[n]), ...(r.sections.summary ?? [])];
  add("content", "No filler or first person", 3, noText ? 0 : 1 - filler.length * 0.34 - (firstPerson ? 0.34 : 0),
    noText ? "No text to check." : [filler.length && `Filler: ${filler.join(", ")}.`, firstPerson && "Uses I, me or my."].filter(Boolean).join(" ") || "None found.",
    "Cut the phrase, or show it with a result.",
    noText ? [] : [...filler.map((f) => ({ text: f, lines: linesWith(new RegExp(f.replace(/[- ]/g, "[- ]?"), "i")) })),
      ...(firstPerson ? [{ text: "I, me or my", lines: linesWith(FIRST, prose) }] : [])]);

  // 5. Skills and length: 12
  const listText = r.sectionText("skills");
  const known = [...new Set(findSkills(listText).map((s) => s.name))];
  const listed = listText.split("\n").flatMap((l) => l.replace(BULLET, "").replace(/^[^:]{2,40}:\s*/, "").split(/[,;|•]/))
    .map((s) => s.trim()).filter((s) => s && s.split(" ").length <= 5);
  const n = Math.max(listed.length, known.length);
  add("skills", "Enough specific skills", 4, ratio(n, 10), `${plural(n, "skill")} listed. Full points at 10.`, "List the tools and methods you can discuss in an interview.");
  const body = `${r.sectionText("experience")}\n${r.sectionText("projects")}`;
  const used = new Set(findSkills(body).map((s) => s.name));
  const unused = known.filter((s) => !used.has(s));
  add("skills", "Skills shown in your work", 4, known.length ? ratio((known.length - unused.length) / known.length, 0.6) : 0,
    known.length ? `${known.length - unused.length} of ${known.length} recognised skills also appear in your experience. Full points at 60%.` : "No recognised skills to trace.",
    "Mention the skill in the job where you used it.", unused.length ? [{ text: `Only in the skills list: ${unused.join(", ")}`,
      lines: (r.sections.skills ?? []).filter((l) => findSkills(l.text).some((s) => unused.includes(s.name))).map((l) => r.lines.indexOf(l)) }] : []);
  const naming = namingIssues(r.lines);
  add("skills", "Consistent skill names", 2, noText ? 0 : 1 - naming.length * 0.34,
    noText ? "No text to check." : naming.length ? `${plural(naming.length, "name")} written in an unusual or mixed way.` : "No mixed spellings found.",
    "Use one standard spelling everywhere.", naming);
  const maxWords = r.months > 120 ? 1200 : 900;
  add("skills", "Length", 2, r.words < 200 ? 0.3 : r.words > maxWords * 1.4 ? 0 : r.words > maxWords ? 0.5 : r.words < 300 ? 0.7 : 1,
    `${r.words} words${file.pages ? ` on ${plural(file.pages, "page")}` : ""}.`,
    r.words < 300 ? "Add detail about your work. Aim for 300 words or more." : `Trim it to under ${maxWords} words.`);

  const raw = checks.reduce((s, x) => s + x.earned, 0);
  // Problems that make the rest irrelevant, because no usable profile is created.
  const limits = [
    noText && { to: 10, why: "almost no text could be read" },
    !c.email && !c.phone && { to: 50, why: "no email or phone was found" },
    !has("experience") && !has("education") && !has("projects") && { to: 50, why: "no standard sections were found" },
  ].filter(Boolean).sort((a, z) => a.to - z.to);
  const limit = limits.find((l) => l.to < raw);
  return { checks, raw: Math.round(raw * 10) / 10, base: limit ? limit.to : Math.round(raw * 10) / 10, limit };
}

function namingIssues(lines) {
  const cleaned = lines.map((l) => l.text.replace(/\S*(?:@|\.com|\.org|\.io|https?:)\S*/g, " "));
  const prose = cleaned.join("\n");
  const where = (re) => cleaned.flatMap((t, n) => (re.test(t) ? [n] : []));
  const CASED = ["PostgreSQL", "MySQL", "DynamoDB", "MongoDB", "JavaScript", "TypeScript", "GitHub", "OpenSearch",
    "RabbitMQ", "GraphQL", "BigQuery", "PyTorch", "TensorFlow", "Spring Boot", "PowerPoint", "Power BI", "LinkedIn"];
  const out = [];
  for (const name of CASED) {
    const found = new Set([...prose.matchAll(new RegExp(`(?<![\\w.])${name}(?!\\w)`, "gi"))].map((m) => m[0]));
    found.delete(name); found.delete(name.toUpperCase());
    if (found.size) out.push({ text: `${[...found].join(", ")} should be ${name}`,
      lines: where(new RegExp(`(?<![\\w.])(?:${[...found].join("|")})(?!\\w)`)) });
  }
  for (const [a, z] of [["PostgreSQL", "Postgres"], ["Kubernetes", "K8s"], ["JavaScript", "JS"]])
    if (new RegExp(`\\b${a}\\b`).test(prose) && new RegExp(`(?<![\\w.])${z}\\b`).test(prose))
      out.push({ text: `Both ${a} and ${z} are used`, lines: where(new RegExp(`(?<![\\w.])${z}\\b`)) });
  return out;
}
