import test from "node:test";
import assert from "node:assert/strict";
import { applyKnown, joinWrapped, locate } from "../src/review.js";
import { parseResume } from "../src/parse.js";
import { scoreResume } from "../src/score.js";
import { unknownNames } from "../src/names.js";

test("wrapped bullets become one line and nothing else changes", () => {
  const lines = ["Acme 2022 - 2024", "• Moved billing to a queue so that", "slow banks no longer block checkout", "• Short one", "Education"];
  const bullets = ["Moved billing to a queue so that slow banks no longer block checkout", "Short one"];
  assert.deepEqual(joinWrapped(lines, bullets), ["Acme 2022 - 2024", `• ${bullets[0]}`, "• Short one", "Education"]);
});

test("only unfamiliar names are sent to the model", () => {
  assert.deepEqual(unknownNames("Led Falcon on AWS with Kafka, 30K users and the VP", "Acme"), ["Falcon"]);
  assert.deepEqual(unknownNames("Moved Acme billing to SQS", "Acme 2022 - 2024"), []);
});

test("phrases that describe themselves are not treated as code names", () => {
  assert.deepEqual(unknownNames("Added notes to Case Management and Top Gainers/Losers"), []);
  assert.deepEqual(unknownNames("Took part in Project Lantern"), ["Lantern"]);
  assert.deepEqual(unknownNames("Moved Zephyr to QX-RLT"), ["Zephyr", "QX-RLT"]);
});

test("a known skill on the page overrules a missed match, and only then", () => {
  const lines = ["Java, Redis, AWS", "• Cached prices in Redis"];
  const miss = (requirement) => applyKnown({ requirement, status: "missing", line: "" }, lines);
  assert.deepEqual(miss("Experience with Redis"), { requirement: "Experience with Redis", status: "met", line: lines[1] });
  assert.equal(miss("Redis and Kafka").status, "missing");
  assert.equal(miss("Redis or Kafka").status, "met");
  assert.equal(miss("Good humour").status, "missing");
});

test("findings carry the resume lines they are about", () => {
  const lines = ["Sam Example", "Experience", "Acme, Engineer Jan 2022 - Present", "• Responsible for the billing queue so that", "slow banks no longer block checkout",
    "• Cut query time by 80%", "Skills", "Java, Postgres, PostgreSQL"].map((text, i) => ({ text, x: i === 4 ? 10 : 0 }));
  const resume = { ...parseResume(lines, new Date(2026, 0, 1)), lines };
  assert.deepEqual(resume.bulletLines, [[3, 4], [5]]);
  assert.deepEqual(locate(resume, `• ${resume.bullets[0]}`), [3, 4]);
  assert.deepEqual(locate(resume, "Java, Postgres, PostgreSQL"), [7]);
  assert.deepEqual(locate(resume, "not on the resume"), []);
  const checks = scoreResume({ size: 1000, type: "txt", links: [], marginText: "" }, resume).checks;
  const where = (label) => checks.find((c) => c.label === label).evidence.map((e) => e.lines);
  assert.deepEqual(where("Results with numbers"), [[3, 4]]);
  assert.deepEqual(where("Consistent skill names"), [[7]]);
});
