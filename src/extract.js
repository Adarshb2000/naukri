// Turns a file into lines of text plus the layout facts that trip up parsers.
import JSZip from "jszip";
import mammoth from "mammoth";

const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);

export async function extract(name, buffer, pdfjs) {
  const type = (name.split(".").pop() || "").toLowerCase();
  const base = { name, type, size: buffer.byteLength, pages: null, links: [], images: 0, columns: false,
    tables: 0, textBoxes: 0, marginText: "", layoutKnown: false };
  if (type === "pdf") return { ...base, ...(await fromPdf(buffer, pdfjs)) };
  if (type === "docx") return { ...base, ...(await fromDocx(buffer)) };
  if (type === "txt") {
    const lines = new TextDecoder().decode(buffer).split(/\r?\n/)
      .map((t) => ({ text: t.trim(), x: t.length - t.trimStart().length })).filter((l) => l.text);
    return { ...base, lines, parserView: lines.map((l) => l.text).join("\n") };
  }
  throw new Error(`.${type} files are not supported. Use PDF, DOCX or TXT.`);
}

async function fromPdf(buffer, pdfjs) {
  // pdf.js takes ownership of the bytes, so hand it a copy.
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer.slice(0)), verbosity: 0 });
  const doc = await task.promise;
  const lines = [], rowsOut = [], links = [];
  let images = 0, columns = false;
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const view = page.getViewport({ scale: 1 });
    const width = view.width;
    const items = (await page.getTextContent()).items
      .filter((i) => i.str && i.str.trim())
      .map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width,
        h: Math.abs(i.transform[3]) || i.height || 10 }));
    for (const a of await page.getAnnotations()) if (a.url) links.push(a.url);
    const ops = await page.getOperatorList();
    images += ops.fnArray.filter((f) => f === pdfjs.OPS.paintImageXObject).length;
    // Where each line sits on its page, as fractions of the page, for the resume panel.
    lines.push(...streamLines(items).map(({ items: its, y, h, ...line }) => {
      const x0 = Math.min(...its.map((i) => i.x)), x1 = Math.max(...its.map((i) => i.x + i.w));
      const [vx, vy] = view.convertToViewportPoint(x0, y);
      return { ...line, box: { page: p - 1, left: vx / width, top: (vy - 0.85 * h) / view.height,
        width: (x1 - x0) / width, height: (1.15 * h) / view.height } };
    }));
    const rows = visualRows(items);
    rowsOut.push(...rows.map((r) => r.map((s) => s.s).join("   ")));
    columns ||= hasColumns(rows, width);
  }
  const pages = doc.numPages;
  await task.destroy();
  return { lines, links, images, columns, pages, layoutKnown: true,
    // With columns, show the row-by-row reading that a simple parser produces.
    parserView: columns ? rowsOut.join("\n") : lines.map((l) => l.text).join("\n") };
}

function joinItems(items) {
  let out = "", prev = null;
  for (const it of items) {
    const gap = prev ? it.x - (prev.x + prev.w) : 0;
    if (prev && !/\s$/.test(out) && !/^\s/.test(it.s) && gap > 0.12 * Math.min(it.h, prev.h)) out += " ";
    out += it.s;
    prev = it;
  }
  return out.replace(/\s+/g, " ").trim();
}

// Lines in the order the file stores them.
function streamLines(items) {
  const groups = [];
  let cur = null;
  for (const it of items) {
    if (cur && Math.abs(it.y - cur.y) < 0.45 * Math.max(it.h, cur.h)) {
      cur.items.push(it);
      if (it.h > cur.h) { cur.h = it.h; cur.y = it.y; }
    } else groups.push((cur = { y: it.y, h: it.h, items: [it] }));
  }
  return groups.map((g) => ({ text: joinItems(g.items), x: g.items[0].x, items: g.items, y: g.y, h: g.h })).filter((l) => l.text);
}

// Rows as they look on the page, each split into segments at wide gaps.
function visualRows(items) {
  const rows = [];
  for (const it of [...items].sort((a, b) => b.y - a.y)) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - it.y) < 0.4 * it.h) row.items.push(it);
    else rows.push({ y: it.y, items: [it] });
  }
  return rows.map(({ items: r }) => {
    r.sort((a, b) => a.x - b.x);
    const segs = [];
    for (const it of r) {
      const s = segs.at(-1);
      if (s && it.x - s.end < 1.6 * it.h) { s.items.push(it); s.end = Math.max(s.end, it.x + it.w); }
      else segs.push({ x: it.x, end: it.x + it.w, items: [it] });
    }
    return segs.map((s) => ({ x: s.x, end: s.end, s: joinItems(s.items) }));
  });
}

// A second column is many text segments sharing one left edge well inside the
// page, with few lines crossing it. Right-aligned dates do not share a left edge.
function hasColumns(rows, width) {
  const segs = rows.flat();
  if (segs.length < 20) return false;
  const left = Math.min(...segs.map((s) => s.x));
  const starts = segs.filter((s) => s.x > left + 0.2 * width);
  return starts.some(({ x }) => {
    const right = starts.filter((s) => Math.abs(s.x - x) < 3);
    const leftSide = segs.filter((s) => s.end <= x);
    const crossing = segs.filter((s) => s.x < x - 3 && s.end > x + 3);
    return right.length >= 10 && leftSide.length >= 8 &&
      median(right.map((s) => s.s.length)) >= 12 && crossing.length < 0.35 * segs.length;
  });
}

const decode = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const xmlText = (x) => decode(x.replace(/<\/w:p>/g, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

async function fromDocx(buffer) {
  const zip = await JSZip.loadAsync(buffer.slice(0));
  const read = async (re) => (await Promise.all(Object.keys(zip.files).filter((f) => re.test(f))
    .map((f) => zip.file(f).async("string")))).join("\n");
  const body = await read(/^word\/document\.xml$/);
  const marginText = xmlText(await read(/^word\/(header|footer)\d*\.xml$/));
  const input = typeof window === "undefined" ? { buffer: Buffer.from(buffer) } : { arrayBuffer: buffer };
  const { value: html } = await mammoth.convertToHtml(input, {
    convertImage: mammoth.images.imgElement(async () => ({ src: "" })) });
  const links = [...html.matchAll(/href="(https?:[^"]+)"/g)].map((m) => decode(m[1]));
  const lines = decode(html.replace(/<li>/g, "\n• ").replace(/<\/(p|h\d|li|tr|table|ul|ol)>|<br ?\/?>/g, "\n")
    .replace(/<\/td>/g, " ").replace(/<[^>]+>/g, ""))
    .split("\n").map((t) => ({ text: t.replace(/\s+/g, " ").trim(), x: null })).filter((l) => l.text && l.text !== "•");
  return { lines, links, marginText, layoutKnown: true,
    images: (html.match(/<img/g) || []).length,
    tables: (body.match(/<w:tbl>/g) || []).length,
    textBoxes: (body.match(/<w:txbxContent/g) || []).length,
    columns: /<w:cols[^>]*w:num="([2-9])"/.test(body),
    parserView: lines.map((l) => l.text).join("\n") };
}
