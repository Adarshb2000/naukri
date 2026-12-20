// node cli.js resume.pdf [job.txt]
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { checkFile } from "./src/check.js";
import { adjustForJob, finalScore } from "./src/jd.js";

const [path, jdPath] = process.argv.slice(2);
if (!path) { console.error("Usage: node cli.js resume.pdf [job.txt]"); process.exit(1); }
const bytes = await readFile(path);
const { file, resume, result } = await checkFile(basename(path), new Uint8Array(bytes).buffer, pdfjs);
if (process.env.DEBUG) console.log(file.parserView, "\n", resume.contact, resume.bullets, resume.jobs, resume.months);
for (const c of result.checks) console.log(`${c.status.padEnd(4)} ${String(c.earned).padStart(4)}/${c.max}  ${c.label}: ${c.detail}`, c.evidence.length ? c.evidence.map((e) => e.text) : "");
console.log("\nBase", result.base, result.limit ?? "");
if (jdPath) {
  const jd = adjustForJob(await readFile(jdPath, "utf8"), resume);
  for (const i of jd.items) console.log(`${i.points.toFixed(2).padStart(6)} ${i.factor} ${i.label}: ${i.tip}`);
  console.log("Notes", jd.notes, "\nShift", jd.shift, "Final", finalScore(result.base, jd.shift));
}
