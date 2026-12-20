// Public verification page: the QR code on every issued document points here.
// It is one self-contained HTML page (no scripts, no outside files), so yenoh.in can show it
// at yenoh.in/verify/... by passing the request through to Desk (see README).
//
// It shows only what someone needs to check the document is real. It never shows the
// description, responsibilities, achievement text, department, the revoke reason or who issued it.
import { get } from "@/lib/db";
import { DOC_TYPES } from "@/lib/documents/types";
import { parseFields } from "@/lib/documents/service";
import { fmtLongDate } from "@/lib/documents/render";
import { LOGO_DATA_URL } from "@/lib/documents/logo-data";

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (ms) => fmtLongDate(new Date(Number(ms) + 5.5 * 3600e3).toISOString().slice(0, 10)); // India date

// When this check was made, shown on the page like the stamp on an official record (India time).
const checkedAt = () =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
  }).format(new Date()) + " IST";

// The seal in the status banner: a ring with a tick (valid), a cross (revoked, not found) or a dash (demo).
const SEAL = {
  valid: '<path d="M15 25.5l6.5 6.5L34 18" />',
  revoked: '<path d="M17 17l14 14M31 17L17 31" />',
  missing: '<path d="M17 17l14 14M31 17L17 31" />',
  demo: '<path d="M16 24h16" />',
};
const seal = (status) => `<svg class="seal" viewBox="0 0 48 48" aria-hidden="true">
  <circle cx="24" cy="24" r="21" class="seal-ring" /><circle cx="24" cy="24" r="16.5" class="seal-inner" />
  <g class="seal-mark">${SEAL[status] || SEAL.missing}</g></svg>`;

// Faint security-paper lines behind the record, like the background of a printed certificate.
const GUILLOCHE = `url("data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='240' height='60' viewBox='0 0 240 60'><g fill='none' stroke='#1E1E1E' stroke-opacity='0.045' stroke-width='0.8'>${[0, 10, 20, 30, 40]
    .map((y) => `<path d='M0 ${y + 10} C 30 ${y - 4}, 90 ${y + 24}, 120 ${y + 10} S 210 ${y - 4}, 240 ${y + 10}'/>`)
    .join("")}</g></svg>`
)}")`;

function page(status, title, banner, details = "", httpStatus = 200) {
  const html = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive">
<title>${esc(title)} · Yenoh document check</title>
<style>
  :root { --paper:#F7F6F2; --ink:#1E1E1E; --muted:#5f5f5c; --faint:#8a8a86; --rule:#E2DFD6; --gold:#C99A00;
          --green:#1F5E37; --green-bg:#EEF6F0; --red:#9E2A22; --red-bg:#FBEFEC; --amber:#7A5A00; --amber-bg:#FFF7DD; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { background:var(--paper); color:var(--ink); font:15px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
         min-height:100vh; display:flex; flex-direction:column; align-items:center; padding:40px 16px 28px; }
  .doc { width:min(680px, 100%); background:#fff; border:1px solid var(--rule); border-top:4px solid var(--gold);
         box-shadow:0 1px 2px rgba(0,0,0,.04), 0 12px 32px rgba(0,0,0,.06); }
  header { display:flex; align-items:center; justify-content:space-between; gap:16px; padding:22px 32px; border-bottom:1px solid var(--rule); }
  header img { height:30px; width:auto; display:block; }
  .svc { text-align:right; font-size:11px; letter-spacing:.16em; text-transform:uppercase; color:var(--muted); font-weight:600; line-height:1.5; }
  .banner { display:flex; gap:18px; align-items:center; padding:24px 32px; border-bottom:1px solid var(--rule); }
  .banner.valid { background:var(--green-bg); color:var(--green); }
  .banner.revoked, .banner.missing { background:var(--red-bg); color:var(--red); }
  .banner.demo { background:var(--amber-bg); color:var(--amber); }
  .seal { width:54px; height:54px; flex-shrink:0; }
  .seal-ring { fill:none; stroke:currentColor; stroke-width:2.2; }
  .seal-inner { fill:none; stroke:currentColor; stroke-width:1; stroke-dasharray:2 2.4; opacity:.7; }
  .seal-mark path { fill:none; stroke:currentColor; stroke-width:3.4; stroke-linecap:round; stroke-linejoin:round; }
  .state { font-size:11.5px; letter-spacing:.18em; text-transform:uppercase; font-weight:700; }
  h1 { font-family:Georgia, "Times New Roman", serif; font-weight:400; font-size:25px; line-height:1.25; color:var(--ink); margin-top:2px; }
  .banner p { color:var(--muted); font-size:14px; margin-top:4px; }
  .record { padding:8px 32px 6px; background-image:${GUILLOCHE}; }
  .record h2 { font-size:11px; letter-spacing:.16em; text-transform:uppercase; color:var(--faint); font-weight:700; padding:18px 0 6px; }
  table { width:100%; border-collapse:collapse; }
  th, td { text-align:left; vertical-align:top; padding:12px 0; border-top:1px solid var(--rule); }
  tr:first-child th, tr:first-child td { border-top:0; }
  th { width:34%; padding-right:16px; font-size:12.5px; font-weight:600; color:var(--muted); }
  td { font-size:15.5px; font-weight:500; overflow-wrap:anywhere; }
  td.name { font-family:Georgia, "Times New Roman", serif; font-size:19px; font-weight:400; }
  td.num { font-family:ui-monospace, "SF Mono", Consolas, "Liberation Mono", monospace; font-size:14.5px; letter-spacing:.04em; }
  .pill { display:inline-block; font-size:12px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; padding:2px 10px; border-radius:3px; border:1px solid currentColor; }
  .pill.valid { color:var(--green); background:var(--green-bg); }
  .pill.revoked { color:var(--red); background:var(--red-bg); }
  .pill.demo { color:var(--amber); background:var(--amber-bg); }
  .meta { display:flex; flex-wrap:wrap; gap:6px 24px; justify-content:space-between; padding:16px 32px; border-top:1px solid var(--rule); font-size:12.5px; color:var(--muted); background:#FCFBF8; }
  .meta b { color:var(--ink); font-weight:600; }
  .about { padding:16px 32px 22px; border-top:1px solid var(--rule); font-size:12.5px; color:var(--muted); }
  .about b { display:block; color:var(--ink); font-size:11px; letter-spacing:.14em; text-transform:uppercase; margin-bottom:4px; }
  .about a, .foot a { color:inherit; text-decoration:underline; text-underline-offset:2px; }
  .foot { width:min(680px, 100%); display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-top:16px; font-size:12px; color:var(--faint); }
  @media (max-width:560px) {
    header, .banner, .record, .meta, .about { padding-left:20px; padding-right:20px; }
    .banner { align-items:flex-start; } .seal { width:44px; height:44px; }
    h1 { font-size:21px; } th { width:40%; }
  }
  @media print { body { background:#fff; padding:0; } .doc { box-shadow:none; } }
</style></head>
<body>
<main class="doc">
  <header>
    <img src="${LOGO_DATA_URL}" alt="Yenoh">
    <div class="svc">Document<br>Verification</div>
  </header>
  <section class="banner ${status}">${seal(status)}<div>${banner}</div></section>
  ${details}
  <div class="meta"><span>Checked on <b>${esc(checkedAt())}</b></span><span>Source: <b>Yenoh issuing records</b></span></div>
  <div class="about"><b>About this check</b>This page reads Yenoh's own record of the document at the moment you open it.
    The signature on the document is an image of a handwritten signature; the PDF itself is not digitally signed,
    so this page is the way to confirm it. If anything here does not match the document you were given,
    please <a href="https://yenoh.in/contact">contact Yenoh</a>.</div>
</main>
<footer class="foot"><span>© ${new Date().getFullYear()} Yenoh</span><a href="https://yenoh.in">yenoh.in</a></footer>
</body></html>`;
  return new Response(html, {
    status: httpStatus,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": status === "missing" ? "no-store" : "no-cache",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
}

export async function GET(_request, { params }) {
  const { token } = await params;
  const clean = /^[A-Za-z0-9_-]{20,40}$/.test(token || "") ? token : "";
  // Only issued or revoked documents have a token, so a draft can never show up here.
  // Exact match first. Certificates printed before this fix show the link in capitals, so a
  // typed or copied link arrives in capitals: then the code is matched ignoring case. Codes are
  // 144 random bits, so ignoring case still leaves no realistic chance of two matching.
  const COLS = "doc_type, status, recipient_name, fields, is_demo, doc_number, issued_at, revoked_at";
  const doc = clean
    ? (await get(`SELECT ${COLS} FROM documents WHERE verify_token = ? AND status IN ('issued','revoked')`, clean)) ??
      (await get(`SELECT ${COLS} FROM documents WHERE UPPER(verify_token) = UPPER(?) AND status IN ('issued','revoked')`, clean))
    : null;

  if (!doc) {
    return page(
      "missing",
      "Not found",
      `<div class="state">No matching record</div>
       <h1>This link does not match any document issued by Yenoh.</h1>
       <p>Check that the complete link or QR code was used. If you were given this document, contact Yenoh directly before relying on it.</p>`,
      "",
      404
    );
  }

  const f = parseFields(doc.fields);
  const type = DOC_TYPES[doc.doc_type];
  const state = doc.status === "revoked" ? "revoked" : doc.is_demo ? "demo" : "valid";
  const STATE_LABEL = { valid: "Valid", revoked: "Revoked", demo: "Demo record" };
  const rows = [
    ["Issued to", doc.recipient_name, "name"],
    ["Document", type?.title],
    ["Document number", doc.doc_number, "num"],
    f.role && ["Role", f.role],
    f.programme && ["Programme", f.programme],
    f.start_date && ["Period", `${fmtLongDate(f.start_date)}${f.end_date ? ` – ${fmtLongDate(f.end_date)}` : ""}`],
    ["Date of issue", fmtLongDate(f.issue_date) || day(doc.issued_at)],
    doc.status === "revoked" && ["Revoked on", day(doc.revoked_at)],
    ["Issued by", "Yenoh"],
  ].filter(Boolean);
  const details = `<section class="record"><h2>Document record</h2><table>
    ${rows.map(([k, v, cls]) => `<tr><th scope="row">${esc(k)}</th><td${cls ? ` class="${cls}"` : ""}>${esc(v)}</td></tr>`).join("")}
    <tr><th scope="row">Status</th><td><span class="pill ${state}">${STATE_LABEL[state]}</span></td></tr>
  </table></section>`;

  // Revoked always wins, so a withdrawn document can never look usable.
  if (doc.status === "revoked") {
    return page("revoked", "Revoked", `<div class="state">Revoked</div>
      <h1>This document has been withdrawn and is no longer valid.</h1>
      <p>${doc.is_demo ? "It was a demo made only to test the system." : "Yenoh issued this document and later withdrew it. It should not be relied on."}</p>`, details);
  }
  if (doc.is_demo) {
    return page("demo", "Demo", `<div class="state">Demo record</div>
      <h1>This is a test record, not a document issued by Yenoh.</h1>
      <p>It was made only to test the system and confirms nothing about the person named.</p>`, details);
  }
  return page("valid", "Valid", `<div class="state">Verified</div>
    <h1>This document was issued by Yenoh and is valid.</h1>
    <p>Confirm that the details below match the document you were shown.</p>`, details);
}
