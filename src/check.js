import { extract } from "./extract.js";
import { parseResume } from "./parse.js";
import { scoreResume } from "./score.js";

export async function checkFile(name, buffer, pdfjs, now = new Date()) {
  const file = await extract(name, buffer, pdfjs);
  const resume = { ...parseResume(file.lines, now), lines: file.lines };
  return { file, resume, result: scoreResume(file, resume) };
}
