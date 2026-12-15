// Capitalised words in a bullet that the skills list does not know. The model is asked
// whether each one is a private project name.
import { findSkills } from "./skills.js";

const COMMON = /^(I|VP|CEO|CTO|CFO|COO|CIO|HR|IT|AI|API|APIs|PDF|CSV|JSON|XML|YAML|HTTP|HTTPS|URL|CPU|GPU|RAM|JVM|SDK|UK|US|USA|EU|EMEA|APAC|UAE|KPI|KPIs|ROI|SLA|SLAs|B2B|B2C|SaaS|OKR|OKRs|MVP|POC|SOP|SOPs|Q[1-4]|Project|Team|Program|Programme|English|Monday|Tuesday|Wednesday|Thursday|Friday|January|February|March|April|May|June|July|August|September|October|November|December)$/;

export function unknownNames(bullet, employers = "") {
  const known = findSkills(bullet);
  const out = [];
  // "Case Management" or "Top Gainers/Losers" describe themselves. Code names stand alone.
  const phrase = (from, to) => /[A-Z][\w-]*[ /]$/.test(bullet.slice(0, from).replace(/^\S+ /, "").replace(/\b(Project|Team|Program|Programme) $/, "")) ||
    /^[ /][A-Z]/.test(bullet.slice(to));
  for (const m of bullet.matchAll(/(?<![\w$€£₹.@-])[A-Za-z][\w+#&-]*/g)) {
    const w = m[0].replace(/[-&]+$/, "");
    if (m.index === 0 || !/[A-Z]/.test(w) || COMMON.test(w) || out.includes(w)) continue;
    if (phrase(m.index, m.index + m[0].length) && !/[A-Z]{2}|-[A-Z]/.test(w)) continue;
    if (known.some((k) => m.index < k.end && k.start < m.index + w.length)) continue;
    if (new RegExp(`\\b${w.replace(/[+]/g, "\\+")}\\b`).test(employers)) continue; // named in a job heading
    out.push(w);
  }
  return out;
}
