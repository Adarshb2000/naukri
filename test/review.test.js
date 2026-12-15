import test from "node:test";
import assert from "node:assert/strict";
import { applyKnown, joinWrapped } from "../src/review.js";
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
