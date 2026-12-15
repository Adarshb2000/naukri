// Rebuilds the PDF fixtures. Needs Chrome: CHROME=/path/to/chrome node test/make-fixtures.js
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const out = join(import.meta.dirname, "fixtures");
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), "ats-"));
const job = (co, when) => `<h3 style="display:flex;justify-content:space-between"><span>${co}, Marketing Manager</span><span>${when}</span></h3>
<ul><li>Led a rebrand across 12 markets and raised organic traffic by 45% within one year of the launch</li>
<li>Managed a yearly budget of $2M for paid search and email marketing campaigns</li>
<li>Built a reporting process in Tableau used by 30 people in sales and finance</li></ul>`;
const main = `<h2>Experience</h2>${job("Northwind", "Jan 2021 - Present")}${job("Contoso", "Mar 2017 - Dec 2020")}`;
const side = `<h2>Skills</h2><p>Email Marketing<br>Google Analytics<br>Copywriting and editing<br>Market Research<br>Tableau dashboards<br>HubSpot campaigns<br>Salesforce reports<br>Brand Management<br>Google Ads search<br>Social media plans</p><h2>Education</h2><p>Bachelor of Arts in English<br>State University 2013 - 2017</p>`;
const top = `<h1>Jordan Example</h1><p>jordan@example.com | +1 415 555 0134 | Austin, Texas | linkedin.com/in/jordan-example</p>`;
const page = (b) => `<meta charset=utf-8><style>@page{margin:14mm}body{font:11pt Arial}h3{font-size:11pt}</style>${b}`;
const print = (name, html) => {
  const src = join(dir, `${name}.html`);
  writeFileSync(src, page(html));
  execFileSync(chrome, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(dir, "profile")}`, `--print-to-pdf=${join(out, `${name}.pdf`)}`, `file://${src}`], { stdio: "ignore", timeout: 60000 });
};
print("single", top + main + side);
print("columns", `${top}<div style="display:flex;gap:30px"><div style="width:32%">${side}</div><div style="flex:1">${main}</div></div>`);
print("scan", `<svg width=600 height=800><rect width=600 height=800 fill=#eee /></svg>`);
