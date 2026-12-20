// The resume panel: the pages of a PDF, or the lines of a DOCX or TXT, with the lines that a
// pointer talks about marked. Nothing here changes the score.
const MAX_PAGES = 5;
const FONTS = import.meta.env.DEV ? "/node_modules/pdfjs-dist/standard_fonts/" : `${import.meta.env.BASE_URL}standard_fonts/`;
const IDLE = "Marked lines have a pointer. Choose a marked line, or a pointer, to see which.";

export function createViewer(h, pdfjs, onPick) {
  const caption = h("p", { className: "note", role: "status" });
  const pages = h("div", { className: "pages" });
  const el = h("details", { className: "view", open: true }, h("summary", {}, "Your resume"), caption, pages);
  let marks = new Map(); // line number -> its mark
  let turn = 0, extra = "";

  const mark = (n, text) => {
    const m = h("button", { type: "button", className: "mark", disabled: true });
    m.addEventListener("click", () => onPick(n));
    marks.set(n, m);
    return text == null ? m : (m.append(text), m);
  };

  async function load(file, buffer) {
    const mine = ++turn;
    marks = new Map();
    extra = "";
    pages.replaceChildren();
    caption.textContent = IDLE;
    if (file.type !== "pdf") {
      pages.append(h("div", { className: "sheet text" }, file.lines.map((l, n) => mark(n, l.text))));
      return;
    }
    const task = pdfjs.getDocument({ data: new Uint8Array(buffer.slice(0)), verbosity: 0, standardFontDataUrl: FONTS });
    try {
      const doc = await task.promise;
      const count = Math.min(doc.numPages, MAX_PAGES);
      if (doc.numPages > count) extra = ` The first ${count} of ${doc.numPages} pages are shown.`;
      const sheets = [];
      for (let p = 1; p <= count && mine === turn; p++) {
        const page = await doc.getPage(p);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (900 / base.width) * Math.min(window.devicePixelRatio || 1, 2) });
        const canvas = h("canvas", { width: Math.round(viewport.width), height: Math.round(viewport.height),
          role: "img", ariaLabel: `Page ${p} of your resume` });
        sheets.push(h("div", { className: "sheet" }, canvas));
        await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
      }
      if (mine !== turn) return;
      for (const [n, { box, text }] of file.lines.entries()) {
        if (!box || !sheets[box.page]) continue;
        const m = mark(n);
        m.ariaLabel = `Pointers about: ${text}`;
        for (const [k, v] of [["left", box.left - 0.004], ["top", box.top], ["width", box.width + 0.008], ["height", box.height]])
          m.style.setProperty(k, `${(v * 100).toFixed(3)}%`);
        sheets[box.page].append(m);
      }
      pages.replaceChildren(...sheets);
      caption.textContent = IDLE + extra;
    } catch (e) {
      if (mine === turn) caption.textContent = "This file could not be drawn. The checks still ran on its text.";
      console.warn(e);
    } finally {
      task.destroy();
    }
  }

  /** linked: lines that some pointer is about. flagged: those where the pointer is a problem. */
  function sync(linked, flagged) {
    for (const [n, m] of marks) {
      m.disabled = !linked.has(n);
      m.classList.toggle("flag", flagged.has(n));
    }
  }

  /** Marks the lines of one pointer and brings the first into view. No lines clears the choice. */
  function show(lines = [], tone = "bad", label = "") {
    for (const m of marks.values()) m.classList.remove("on", "good");
    const found = lines.map((n) => marks.get(n)).filter(Boolean);
    for (const m of found) m.classList.add("on", ...(tone === "good" ? ["good"] : []));
    caption.textContent = found.length ? `${label}: ${found.length} ${found.length === 1 ? "line" : "lines"} marked.${extra}`
      : lines.length ? `${label}: these lines are on a page that is not shown.${extra}` : IDLE + extra;
    if (!found.length) return;
    el.open = true;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    found[0].scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  }

  return { el, load, sync, show };
}
