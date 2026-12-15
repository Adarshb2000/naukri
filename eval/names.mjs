// Writes the names the page would send for each benchmark bullet into eval/cases/*.json.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { unknownNames } from "../src/names.js";
const dir = new URL("cases/", import.meta.url);
for (const f of readdirSync(dir)) {
  const c = JSON.parse(readFileSync(new URL(f, dir)));
  const heads = c.resume.split("\n").filter((l) => !l.startsWith("•")).join("\n");
  c.names = Object.fromEntries(c.bullets.map(([b]) => [b, unknownNames(b, heads)]).filter(([, n]) => n.length));
  writeFileSync(new URL(f, dir), JSON.stringify(c, null, 1) + "\n");
  console.log(f, c.names);
}
