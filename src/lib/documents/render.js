// Fills a template with a document's details and makes the PDF or preview picture.
//
// Template placeholders look like {{recipient_name}}. The template's "field mapping" can also:
//   - point other placeholder names at a field   tokens:   { "name": "recipient_name" }
//   - replace sample text with a field            literals: [{ text: "John Doe", field: "recipient_name" }]
//   - say where the QR code goes                  qrSelector: ".qr-box"   (or put {{qr_code}} in the template)
//   - name parts that text must never cover       protect: ".signature, .meta"
//   - set the page                                orientation: "landscape" | "portrait"
// An element with data-yd-if="department" is hidden when that detail is empty.
import * as cheerio from "cheerio";
import QRCode from "qrcode";
import { FIELDS, DOC_TYPES, ALL_TOKENS } from "./types";
import { withPage } from "./browser";

export const PAGE = {
  landscape: { width: 1123, height: 794, css: "A4 landscape" },
  portrait: { width: 794, height: 1123, css: "A4 portrait" },
};
export const MIN_SCALE = 0.55; // long text may shrink to 55% of its designed size, no further

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function fmtLongDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "";
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

// Plain-text value of each field as it should read on the document.
export function displayValues(fields) {
  const out = {};
  for (const [key, def] of Object.entries(FIELDS)) {
    const v = String(fields[key] ?? "").trim();
    out[key] = def.kind === "date" ? fmtLongDate(v) : v;
  }
  return out;
}

// Wording with {{field}} filled in. [[ ... ]] parts are dropped when a field inside them is empty.
export function fillWording(wording, values) {
  const text = String(wording ?? "").replace(/\[\[([\s\S]*?)\]\]/g, (_, part) => {
    const names = [...part.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]);
    return names.some((n) => !String(values[n] ?? "").trim()) ? "" : part;
  });
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, n) => (n === "body" ? "" : String(values[n] ?? "")));
}

export const parseMapping = (json) => {
  let m = {};
  try {
    m = JSON.parse(json || "{}") || {};
  } catch {}
  return {
    tokens: m.tokens && typeof m.tokens === "object" ? m.tokens : {},
    literals: Array.isArray(m.literals) ? m.literals.filter((l) => l?.text && l?.field) : [],
    qrSelector: typeof m.qrSelector === "string" ? m.qrSelector : "",
    protect: typeof m.protect === "string" ? m.protect : "",
    orientation: m.orientation === "portrait" ? "portrait" : "landscape",
  };
};

// Placeholders the template uses, and which of them the system does not know yet.
export function scanTemplate(html, mapping) {
  const found = [...new Set([...String(html).matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)].map((m) => m[1]))];
  const resolve = (t) => (ALL_TOKENS.includes(t) ? t : mapping.tokens[t]);
  return {
    found,
    unknown: found.filter((t) => !resolve(t) || !ALL_TOKENS.includes(resolve(t))),
    hasQr: found.some((t) => resolve(t) === "qr_code") || !!mapping.qrSelector,
    hasBody: found.some((t) => resolve(t) === "body"),
  };
}

const qrDataUrl = async (url) =>
  "data:image/svg+xml;base64," +
  Buffer.from(await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 0, color: { dark: "#1E1E1E", light: "#FFFFFF" } })).toString("base64");

// Swaps file names the template refers to (logo.png, fonts/x.woff2) for the uploaded files themselves.
function inlineAssets(text, assets) {
  if (!assets.size) return text;
  const lookup = (ref) => {
    if (/^\s*(data:|https?:|#)/i.test(ref)) return null;
    const name = ref.split(/[?#]/)[0].split(/[\\/]/).pop().toLowerCase();
    return assets.get(name) || assets.get(decodeURIComponent(name).replace(/[^a-z0-9._-]+/g, "-"));
  };
  return text.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (m, _q, ref) => {
    const a = lookup(ref);
    return a ? `url("${a}")` : m;
  });
}

/**
 * Builds the complete page the browser prints.
 * mode: "sample" (template check), "preview" (draft, marked PREVIEW), "issue" (final)
 */
export async function buildPage({ html, mapping, assets, docType, fields, wording, docNumber, verifyUrl, mode, isDemo }) {
  const m = parseMapping(mapping);
  const values = displayValues(fields);
  values.document_title = DOC_TYPES[docType]?.title ?? "";
  values.document_number = docNumber || (mode === "issue" ? "" : "DRAFT – NOT ISSUED");
  values.verify_url = verifyUrl || (mode === "issue" ? "" : "Verification link appears when issued");
  values.body = fillWording(wording, values);

  const assetUrls = new Map();
  for (const a of assets) assetUrls.set(a.name, `data:${a.mime};base64,${Buffer.from(a.data).toString("base64")}`);

  const qr = verifyUrl && mode === "issue" ? await qrDataUrl(verifyUrl) : null;
  const qrHtml = qr
    ? `<img class="yd-qr" src="${qr}" alt="Verification QR code" style="width:100%;height:100%;object-fit:contain;display:block">`
    : `<span class="yd-qr yd-qr-placeholder">QR code<br>added on issue</span>`;

  const $ = cheerio.load(html);
  const target = (t) => (ALL_TOKENS.includes(t) ? t : m.tokens[t]);

  // Value as HTML for one field, wrapped so the fitting code can find and measure it.
  const fieldHtml = (name) => {
    if (name === "qr_code") return qrHtml;
    const raw = values[name] ?? "";
    const lines = FIELDS[name]?.kind === "lines" || name === "body";
    const inner = lines ? esc(raw).replace(/\r?\n/g, "<br>") : esc(raw);
    return `<span class="yd-f" data-f="${name}">${inner}</span>`;
  };

  // 1) {{placeholders}} and mapped sample text in the visible text
  const literals = [...m.literals].sort((a, b) => b.text.length - a.text.length);
  const literalRe = literals.length
    ? new RegExp(literals.map((l) => l.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g")
    : null;
  const walk = (node) => {
    for (const child of [...(node.children || [])]) {
      if (child.type === "text") {
        const text = child.data;
        let parts = [];
        let last = 0;
        const re = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
        let hit;
        while ((hit = re.exec(text))) {
          const t = target(hit[1]);
          if (!t) continue;
          parts.push({ text: text.slice(last, hit.index) }, { field: t });
          last = re.lastIndex;
        }
        parts.push({ text: text.slice(last) });
        if (literalRe) {
          parts = parts.flatMap((p) => {
            if (p.field) return [p];
            const out = [];
            let at = 0;
            for (const lm of p.text.matchAll(literalRe)) {
              const lit = literals.find((l) => l.text === lm[0]);
              out.push({ text: p.text.slice(at, lm.index) }, { field: target(lit.field) || lit.field });
              at = lm.index + lm[0].length;
            }
            out.push({ text: p.text.slice(at) });
            return out;
          });
        }
        if (parts.some((p) => p.field)) {
          $(child).replaceWith(parts.map((p) => (p.field ? fieldHtml(p.field) : esc(p.text))).join(""));
        }
      } else if (child.type === "tag" && !["style", "script", "title"].includes(child.name)) {
        walk(child);
      }
    }
  };
  walk($.root()[0]);

  // 2) placeholders inside attributes (alt text, titles) and the page title: plain text only
  $("*").each((_, el) => {
    for (const [k, v] of Object.entries(el.attribs || {})) {
      if (v.includes("{{")) $(el).attr(k, v.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (s, t) => (target(t) && target(t) !== "qr_code" ? values[target(t)] ?? "" : "")));
    }
  });
  $("title").text(`${values.document_title} – ${values.recipient_name}`);

  // 3) the QR code placed by selector, when the template marks an area instead of using {{qr_code}}
  if (m.qrSelector) {
    try {
      $(m.qrSelector).first().empty().append(qrHtml).attr("data-yd-protect", "qr");
    } catch {}
  }
  $(".yd-qr").parent().attr("data-yd-protect", "qr");

  // 4) hide optional bits whose detail is empty
  $("[data-yd-if]").each((_, el) => {
    const f = target($(el).attr("data-yd-if"));
    if (f && !String(values[f] ?? "").trim()) $(el).remove();
  });

  // 5) the signature counts as protected: text must not cover it. Marked before files are inlined,
  //    while the file name (e.g. signature.png) is still visible.
  $("img").each((_, el) => {
    const hint = `${$(el).attr("src") || ""} ${$(el).attr("alt") || ""} ${$(el).attr("class") || ""} ${$(el).attr("id") || ""}`;
    if (/sign/i.test(hint) && !/^\s*data:/i.test($(el).attr("src") || "")) $(el).attr("data-yd-protect", "signature");
  });

  // 6) uploaded files: <img src>, <link href>, CSS url(...)
  $("img[src], image[href], image[xlink\\:href], use[href]").each((_, el) => {
    for (const attr of ["src", "href", "xlink:href"]) {
      const ref = $(el).attr(attr);
      if (!ref || /^\s*data:/i.test(ref)) continue;
      const name = ref.split(/[?#]/)[0].split(/[\\/]/).pop().toLowerCase();
      if (assetUrls.has(name)) $(el).attr(attr, assetUrls.get(name));
    }
  });
  $("link[rel=stylesheet]").each((_, el) => {
    const ref = $(el).attr("href") || "";
    const name = ref.split(/[?#]/)[0].split(/[\\/]/).pop().toLowerCase();
    const css = assets.find((a) => a.name === name && a.mime === "text/css");
    if (css) $(el).replaceWith(`<style>${inlineAssets(Buffer.from(css.data).toString("utf8"), assetUrls)}</style>`);
  });
  $("style").each((_, el) => $(el).text(inlineAssets($(el).text(), assetUrls)));
  $("[style]").each((_, el) => $(el).attr("style", inlineAssets($(el).attr("style"), assetUrls)));

  // 7) print settings and the PREVIEW / DEMO marks
  const page = PAGE[m.orientation];
  const marks = [];
  if (mode !== "issue") marks.push(`<div class="yd-mark yd-mark-preview">${mode === "sample" ? "TEMPLATE CHECK" : "PREVIEW – NOT ISSUED"}</div>`);
  if (isDemo) marks.push(`<div class="yd-mark yd-mark-demo">DEMO – NOT A REAL DOCUMENT</div>`);
  $("head").append(`<style id="yd-print">
    @page { size: ${page.css}; margin: 0; }
    html, body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    .yd-f { overflow-wrap: anywhere; }
    .yd-qr-placeholder { display:flex; align-items:center; justify-content:center; text-align:center; width:100%; height:100%;
      min-height:60px; border:2px dashed #999; font:600 10px/1.3 Arial, sans-serif; color:#777; box-sizing:border-box; }
    .yd-mark { position: fixed; left: 50%; top: 50%; z-index: 2147483647; pointer-events: none; white-space: nowrap;
      transform: translate(-50%, -50%) rotate(-24deg); font: 900 64px/1 Arial, sans-serif; letter-spacing: 4px; }
    .yd-mark-preview { color: rgba(30,30,30,0.13); }
    .yd-mark-demo { color: rgba(179,38,30,0.22); top: 68%; font-size: 46px; }
  </style>`);
  $("body").append(marks.join(""));
  return { html: $.html(), page, orientation: m.orientation, protect: m.protect };
}

// Runs inside the page: shrinks any field that overflows its box, leaves the page, or covers
// the QR code, the signature or another protected part. Reports what it could not fix.
function fitText({ pageW, pageH, protect, minScale }) {
  const pad = 1.5;
  const hit = (a, b) => a.left < b.right - pad && a.right > b.left + pad && a.top < b.bottom - pad && a.bottom > b.top + pad;
  let protectedEls = [];
  const sel = ["[data-yd-protect]", "img[alt*='sign' i]", "[class*='signature' i]", protect].filter(Boolean).join(",");
  try {
    protectedEls = [...document.querySelectorAll(sel)];
  } catch {
    protectedEls = [...document.querySelectorAll("[data-yd-protect]")];
  }
  const spans = [...document.querySelectorAll(".yd-f")].filter((s) => s.textContent.trim());
  const box = (el) => {
    let c = el.parentElement;
    while (c && c !== document.body && getComputedStyle(c).display.startsWith("inline")) c = c.parentElement;
    return c || document.body;
  };
  const groups = new Map();
  for (const s of spans) {
    const c = box(s);
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(s);
  }
  const problemsOf = (container, list) => {
    const out = [];
    if (container !== document.body && (container.scrollHeight > container.clientHeight + 2 || container.scrollWidth > container.clientWidth + 2)) out.push("does not fit in its space");
    for (const s of list) {
      for (const r of s.getClientRects()) {
        if (r.right > pageW + pad || r.bottom > pageH + pad || r.left < -pad || r.top < -pad) out.push("runs off the page");
        for (const p of protectedEls) {
          if (p.contains(s) || s.contains(p)) continue;
          if (hit(r, p.getBoundingClientRect())) out.push(`overlaps ${p.dataset.ydProtect === "qr" ? "the QR code" : "the signature or a protected area"}`);
        }
        for (const other of spans) {
          if (other === s || groups.get(container)?.includes(other)) continue;
          for (const o of other.getClientRects()) if (hit(r, o)) out.push(`overlaps ${other.dataset.f.replace(/_/g, " ")}`);
        }
      }
    }
    return [...new Set(out)];
  };
  const scaled = [];
  for (const [container, list] of groups) {
    if (!problemsOf(container, list).length) continue;
    const fieldText = list.reduce((n, s) => n + s.textContent.length, 0);
    const dominated = fieldText >= 0.6 * container.textContent.trim().length;
    const targets = dominated ? [container, ...list] : list;
    const orig = targets.map((el) => {
      const cs = getComputedStyle(el);
      return { el, fs: parseFloat(cs.fontSize), lh: cs.lineHeight.endsWith("px") ? parseFloat(cs.lineHeight) : null };
    });
    let s = 1;
    while (s > minScale && problemsOf(container, list).length) {
      s = Math.max(minScale, +(s - 0.03).toFixed(2));
      for (const o of orig) {
        o.el.style.setProperty("font-size", `${o.fs * s}px`, "important");
        if (o.lh) o.el.style.setProperty("line-height", `${o.lh * s}px`, "important");
      }
    }
    scaled.push({ fields: list.map((x) => x.dataset.f), scale: s });
  }
  const problems = [];
  for (const [container, list] of groups) {
    for (const p of problemsOf(container, list)) problems.push({ field: list.map((x) => x.dataset.f).join(", "), problem: p });
  }
  if (document.documentElement.scrollHeight > pageH + 3) problems.push({ field: "page", problem: "the content is taller than one page" });
  return { problems, scaled };
}

const countPages = (pdf) => (Buffer.from(pdf).toString("latin1").match(/\/Type\s*\/Page(?!s)/g) || []).length;

/** Makes the PDF and/or a JPEG picture of the page, and a report of any text that did not fit. */
export async function renderPage(built, { pdf = false, png = false, pngScale = 1.4 } = {}) {
  const { width, height } = built.page;
  return withPage(built.html, built.page, async (page) => {
    await page.evaluate(() => document.fonts.ready);
    const report = await page.evaluate(fitText, { pageW: width, pageH: height, protect: built.protect, minScale: MIN_SCALE });
    const out = { report };
    if (pdf) {
      out.pdf = Buffer.from(await page.pdf({ printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } }));
      out.pages = countPages(out.pdf);
      if (out.pages > 1) report.problems.push({ field: "page", problem: `the PDF has ${out.pages} pages instead of 1` });
    }
    if (png) {
      await page.setViewport({ width, height, deviceScaleFactor: pngScale });
      out.png = Buffer.from(await page.screenshot({ type: "jpeg", quality: 88, clip: { x: 0, y: 0, width, height } }));
    }
    return out;
  });
}
