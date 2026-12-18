// Cleans uploaded template files before they are stored or rendered.
// Templates are only ever drawn by the server's own browser (never in a staff member's browser),
// which also blocks every network request except the font hosts below. This is a second layer.
import * as cheerio from "cheerio";

// Web font services a template may load fonts from. Everything else must be uploaded as an asset.
export const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com", "api.fontshare.com", "cdn.fontshare.com"];

const BAD_TAGS = [
  "script", "iframe", "frame", "frameset", "object", "embed", "applet", "form", "input", "button",
  "textarea", "select", "option", "base", "portal", "template", "audio", "video", "source", "track", "dialog",
];
const URL_ATTRS = ["href", "src", "xlink:href", "action", "formaction", "poster", "background", "srcset"];

const isFontUrl = (u) => {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && FONT_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
};
const isRemote = (u) => /^\s*([a-z][a-z0-9+.-]*:)?\/\//i.test(u);
const isDangerousScheme = (u) => /^\s*(javascript|vbscript|file|blob):/i.test(String(u).replace(/[\u0000-\u001f\s]+/g, ""));
const isSafeData = (u) => /^\s*data:(image\/(png|jpe?g|webp|gif)|font\/|application\/(font|x-font)|image\/svg\+xml)/i.test(u);

// CSS: drop @import of anything but the font hosts, scripts-in-CSS tricks, and remote url()s.
export function sanitizeCss(css, removed = []) {
  let out = String(css);
  out = out.replace(/@import\s+(url\()?\s*["']?([^"')\s;]+)["']?\s*\)?[^;]*;?/gi, (m, _u, href) => {
    if (isFontUrl(href) || !isRemote(href)) return m;
    removed.push(`@import ${href}`);
    return "";
  });
  out = out.replace(/expression\s*\(|behavior\s*:|-moz-binding\s*:/gi, (m) => {
    removed.push(`CSS ${m.trim()}`);
    return "/* removed */(";
  });
  out = out.replace(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi, (m, _q, href) => {
    if (isDangerousScheme(href) || (isRemote(href) && !isFontUrl(href)) || (/^\s*data:/i.test(href) && !isSafeData(href))) {
      removed.push(`url(${href.slice(0, 60)})`);
      return "none";
    }
    return m;
  });
  return out;
}

function cleanTree($, removed) {
  for (const tag of BAD_TAGS) {
    $(tag).each((_, el) => {
      removed.push(`<${tag}>`);
      $(el).remove();
    });
  }
  $("meta").each((_, el) => {
    const httpEquiv = ($(el).attr("http-equiv") || "").toLowerCase();
    if (httpEquiv && httpEquiv !== "content-type") {
      removed.push(`<meta http-equiv="${httpEquiv}">`);
      $(el).remove();
    }
  });
  $("link").each((_, el) => {
    const rel = ($(el).attr("rel") || "").toLowerCase();
    const href = $(el).attr("href") || "";
    const ok = (rel === "stylesheet" && (isFontUrl(href) || (!isRemote(href) && !/^\s*data:/i.test(href)))) || rel === "preconnect";
    if (!ok || isDangerousScheme(href)) {
      removed.push(`<link ${rel} ${href.slice(0, 60)}>`);
      $(el).remove();
    }
  });
  $("*").each((_, el) => {
    for (const name of Object.keys(el.attribs || {})) {
      const value = el.attribs[name];
      const lower = name.toLowerCase();
      if (lower.startsWith("on") || lower === "srcdoc" || lower === "formaction") {
        removed.push(`${lower}="…"`);
        $(el).removeAttr(name);
      } else if (URL_ATTRS.includes(lower) && el.name !== "link") {
        const bad =
          isDangerousScheme(value) ||
          (/^\s*data:/i.test(value) && !isSafeData(value)) ||
          (isRemote(value) && el.name !== "a");
        if (bad) {
          removed.push(`${lower}="${String(value).slice(0, 60)}"`);
          $(el).removeAttr(name);
        }
      } else if (lower === "style") {
        $(el).attr(name, sanitizeCss(value, removed));
      }
    }
  });
  $("style").each((_, el) => {
    $(el).text(sanitizeCss($(el).text(), removed));
  });
}

// Returns the cleaned page and a list of what was taken out, so the owner can see it.
export function sanitizeTemplateHtml(html) {
  const removed = [];
  const $ = cheerio.load(String(html));
  cleanTree($, removed);
  return { html: $.html(), removed: [...new Set(removed)] };
}

export function sanitizeSvg(text) {
  const removed = [];
  const $ = cheerio.load(String(text), { xml: true });
  cleanTree($, removed);
  $("foreignObject").remove();
  return { svg: $.xml(), removed };
}

/* ---------------- Asset uploads ---------------- */

export const MAX_ASSET_BYTES = 2 * 1024 * 1024; // per file
export const MAX_VERSION_BYTES = 12 * 1024 * 1024; // all assets of one template version
export const MAX_ASSETS = 40;
export const MAX_HTML_BYTES = 800 * 1024;

const KINDS = {
  png: { mime: "image/png", magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg: { mime: "image/jpeg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: "image/jpeg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  webp: { mime: "image/webp", magic: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  svg: { mime: "image/svg+xml", text: true },
  css: { mime: "text/css", text: true },
  woff: { mime: "font/woff", magic: (b) => b.subarray(0, 4).toString("latin1") === "wOFF" },
  woff2: { mime: "font/woff2", magic: (b) => b.subarray(0, 4).toString("latin1") === "wOF2" },
  ttf: { mime: "font/ttf", magic: (b) => b.readUInt32BE(0) === 0x00010000 || b.subarray(0, 4).toString("latin1") === "true" },
  otf: { mime: "font/otf", magic: (b) => b.subarray(0, 4).toString("latin1") === "OTTO" },
};
export const ASSET_EXTENSIONS = Object.keys(KINDS);

// A safe file name: letters, digits, dot, dash and underscore only, lower case.
export function assetName(name) {
  const base = String(name).split(/[\\/]/).pop().toLowerCase();
  return base.replace(/[^a-z0-9._-]+/g, "-").replace(/^[.-]+/, "").slice(0, 80);
}

// Checks one uploaded asset. Returns { name, mime, data } or { error }.
export function checkAsset(fileName, buffer) {
  const name = assetName(fileName);
  const ext = name.split(".").pop();
  const kind = KINDS[ext];
  if (!name || !kind) return { error: `${fileName}: this file type is not allowed. Use ${ASSET_EXTENSIONS.join(", ")}.` };
  if (buffer.length === 0) return { error: `${fileName} is empty.` };
  if (buffer.length > MAX_ASSET_BYTES) return { error: `${fileName} is larger than 2 MB.` };
  if (kind.text) {
    const text = buffer.toString("utf8");
    if (ext === "svg") {
      if (!/<svg[\s>]/i.test(text)) return { error: `${fileName} is not an SVG image.` };
      return { name, mime: kind.mime, data: Buffer.from(sanitizeSvg(text).svg, "utf8") };
    }
    return { name, mime: kind.mime, data: Buffer.from(sanitizeCss(text), "utf8") };
  }
  if (buffer.length < 12 || !kind.magic(buffer)) return { error: `${fileName} does not look like a real .${ext} file.` };
  return { name, mime: kind.mime, data: buffer };
}
