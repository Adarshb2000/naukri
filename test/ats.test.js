import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { checkFile } from "../src/check.js";
import { adjustForJob, finalScore, MAX_SHIFT } from "../src/jd.js";
import { findSkills, HARD_SKILLS } from "../src/skills.js";
import { findRanges } from "../src/parse.js";
import { hasMetric, isActionVerb } from "../src/score.js";

const NOW = new Date(2026, 11, 15);
const run = (name, bytes) => checkFile(name, new Uint8Array(bytes).buffer, pdfjs, NOW);
const fixture = async (f) => run(f, await readFile(new URL(`fixtures/${f}`, import.meta.url)));
const get = (c, label) => c.result.checks.find((x) => x.label === label);
const names = (t, o) => findSkills(t, HARD_SKILLS, o).map((s) => s.name);

const GOOD = `Sam Example
sam@example.com | +91 98765 43210 | Pune, India | linkedin.com/in/sam-example
Summary
Backend engineer building services in Java.
Skills
Java, Spring Boot, PostgreSQL, Kafka, Redis, Docker, AWS, Git, SQL, Python
Experience
Acme, Software Engineer Jan 2022 - Present
• Built a payment service in Java and Spring Boot that handles 2M requests a day
• Cut query time by 80% by redesigning the PostgreSQL schema and adding Redis
• Moved 12 services to Docker on AWS with Kafka between them
Education
Bachelor of Technology in Computer Science Aug 2017 - May 2021
`;
const good = () => run("good.txt", new TextEncoder().encode(GOOD));

test("points add up to 100", async () => {
  assert.equal((await good()).result.checks.reduce((s, c) => s + c.max, 0), 100);
});

test("single-column PDF passes layout; right-aligned dates are not a column", async () => {
  const c = await fixture("single.pdf");
  assert.equal(c.file.columns, false);
  assert.equal(c.resume.jobs.length, 2);
  assert.equal(c.resume.bullets.length, 6);
  assert.equal(c.resume.contact.location, "Austin, Texas");
});

test("two-column PDF is caught and scores lower", async () => {
  const [one, two] = [await fixture("single.pdf"), await fixture("columns.pdf")];
  assert.equal(two.file.columns, true);
  assert.ok(two.result.base < one.result.base);
});

test("a PDF without text is held to 10", async () => {
  const c = await fixture("scan.pdf");
  assert.ok(c.result.base <= 10);
});

test("DOCX: contact details in the header and tables are caught", async () => {
  const p = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("_rels/.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file("word/document.xml", `<w:document ${ns}><w:body>${GOOD.split("\n").slice(2).filter(Boolean).map(p).join("")}<w:tbl><w:tr><w:tc>${p("Cell")}</w:tc></w:tr></w:tbl></w:body></w:document>`);
  zip.file("word/header1.xml", `<w:hdr ${ns}>${p("sam@example.com")}</w:hdr>`);
  const c = await run("a.docx", await zip.generateAsync({ type: "uint8array" }));
  assert.equal(get(c, "Contact details at the top of the body").earned, 0);
  assert.match(get(c, "Single-column layout").detail, /1 table/);
  assert.equal(c.resume.bullets.length, 3);
});

test("icons, wrong symbols and hidden links are caught", async () => {
  const c = await run("a.txt", new TextEncoder().encode(GOOD.replace("sam@", " sam@").replace("by 80%", "from ¡20% to 80%")));
  assert.equal(get(c, "Clean characters").evidence.length, 2);
});

test("dates: formats, May, and inclusive months", () => {
  const styles = (t) => [...new Set(findRanges(t, NOW).flatMap((r) => r.styles))];
  assert.deepEqual(styles("Jan 2024 - May 2024"), ["Jan 2024"]);
  assert.equal(styles("Jan 2024 - December 2024").length, 2);
  const [r] = findRanges("01/2024 – 12/2024", NOW);
  assert.equal(r.end - r.start, 12);
});

test("skills respect word edges and ordinary English", () => {
  assert.deepEqual(names("JavaScript"), ["JavaScript"]);
  assert.deepEqual(names("We excel at what we do and react to change. Go to market. The rest of us."), []);
  assert.deepEqual(names("Java, Go, C++"), ["Java", "Golang", "C++"]);
  assert.deepEqual(names("Spring Boot", { longestOnly: true }), ["Spring Boot"]);
});

test("metrics and verbs", () => {
  for (const s of ["cut cost 30%", "saved $2M", "for 15 teams", "30K+ charts/day"]) assert.ok(hasMetric(s), s);
  for (const s of ["used S3", "launched in 2023", "wrote EC2 scripts"]) assert.ok(!hasMetric(s), s);
  for (const s of ["Built", "Led", "Managed", "Cutting", "Redesigned"]) assert.ok(isActionVerb(s), s);
  assert.ok(!isActionVerb("Responsible"));
});

test("job description: pointers add up, stay in bounds, and say why", async () => {
  const c = await good();
  const jd = adjustForJob(await readFile(new URL("jd-sde2.txt", import.meta.url), "utf8"), c.resume);
  const sum = jd.items.reduce((s, i) => s + i.points, 0);
  assert.ok(Math.abs(sum - jd.shift) <= 0.051);
  assert.ok(Math.abs(jd.shift) <= MAX_SHIFT);
  assert.ok(jd.items.every((i) => i.tip));
  assert.equal(MAX_SHIFT, 10);
  const label = (l) => jd.items.find((i) => i.label.startsWith(l));
  assert.equal(label("Java").ok, true);
  assert.ok(!label("Kotlin"), "one of 'Java, Kotlin or Go' is enough");
  assert.equal(label("Kubernetes").ok, false);
  assert.ok(Math.abs(label("Terraform").points * 2 - label("Kubernetes").points) < 1e-9);
  assert.equal(label("3+ years").ok, true);
});

test("a mismatched job lowers the score and empty text changes nothing", async () => {
  const c = await good();
  const nurse = adjustForJob("Registered Nurse\nRequirements\nPatient care, triage, CPR, HIPAA and electronic health records.\nMaster's degree in nursing. 8+ years of experience.", c.resume);
  assert.ok(nurse.shift < -7, String(nurse.shift));
  assert.equal(adjustForJob("hello", c.resume).shift, 0);
  assert.equal(finalScore(98, 10), 100);
});

test("degree: the level the posting names, and the lowest of alternatives", async () => {
  const c = await good();
  const degree = (t) => adjustForJob(t, c.resume).items.find((i) => i.factor === "degree")?.label;
  assert.equal(degree("Master's degree in nursing required."), "Master's degree");
  assert.equal(degree("Bachelor's or Master's degree in Computer Science."), "Bachelor's degree");
  assert.equal(degree("A degree in Computer Science or a related field."), "Bachelor's degree");
  assert.equal(degree("PhD in Statistics."), "Doctorate");
  assert.equal(degree("BSN required; MSN preferred."), "Bachelor's degree");
  assert.equal(degree("MSN required."), "Master's degree");
});

test("job description: company boilerplate, names and title words are not requirements", async () => {
  const c = await good();
  const jd = adjustForJob(`Careers at Globex Corporation
Globex Corporation is a global leader in payments. At Globex, our mission is to empower merchants. Globex employees enjoy generous parental leave.
Job ID: R-1   Apply now   Save job
Title: Senior Backend Engineer, Merchant Platform
As a Senior Backend Engineer on the Merchant Platform team at Globex, you will build merchant onboarding for merchants.
Requirements
3+ yrs hands-on experience with Java and Kafka. Design A/B tests for the merchant platform.
Globex is an equal opportunity employer. Please report recruiting fraud to careers@globex.example.`, c.resume);
  const by = (f) => jd.items.filter((i) => i.factor === f).map((i) => i.label);
  assert.deepEqual(by("hard"), ["Java", "Kafka", "A/B Testing"]);
  assert.deepEqual(by("terms"), ["merchant", "platform"]);
  assert.equal(jd.title, "Senior Backend Engineer");
  assert.equal(jd.items.find((i) => i.factor === "years").label, "3+ years of experience");
});
