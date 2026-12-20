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

function page(status, title, body, httpStatus = 200) {
  const html = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive">
<title>${esc(title)} · Yenoh document check</title>
<style>
  :root { --paper:#FAF9F6; --ink:#1E1E1E; --muted:rgba(30,30,30,.6); --yellow:#F6C000; --green:#1F6B3B; --green-soft:#DFF1E4; --red:#B3261E; --red-soft:#FBE4E1; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { background:var(--paper); color:var(--ink); font:16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; min-height:100vh; display:grid; place-items:center; padding:28px 16px; }
  .wrap { width:min(560px,100%); }
  .logo { display:block; height:42px; width:auto; margin:0 auto 22px; }
  .card { background:#fff; border:2px solid var(--ink); border-radius:18px; padding:26px; box-shadow:6px 7px 0 var(--ink); }
  .badge { display:inline-flex; align-items:center; gap:10px; font-weight:800; font-size:20px; padding:8px 16px; border:2px solid; border-radius:999px; margin-bottom:16px; }
  .valid { background:var(--green-soft); color:var(--green); border-color:var(--green); }
  .revoked, .missing { background:var(--red-soft); color:var(--red); border-color:var(--red); }
  .demo { background:#FFF5D1; color:var(--ink); border-color:var(--ink); }
  h1 { font-size:24px; line-height:1.2; margin-bottom:6px; }
  p { color:var(--muted); }
  dl { margin-top:18px; display:grid; grid-template-columns:auto 1fr; gap:10px 18px; }
  dt { color:var(--muted); font-size:14px; }
  dd { font-weight:600; overflow-wrap:anywhere; }
  .foot { text-align:center; margin-top:18px; font-size:13px; color:var(--muted); }
  .note { margin-top:16px; font-size:13.5px; border-top:1.5px dashed #ddd; padding-top:12px; }
</style></head>
<body><main class="wrap">
<img class="logo" src="${LOGO_DATA_URL}" alt="Yenoh">
<div class="card">${body}</div>
<p class="foot">Yenoh document verification</p>
</main></body></html>`;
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
      `<span class="badge missing">✗ Not found</span>
       <h1>We could not find a Yenoh document for this link.</h1>
       <p>Check that the full link or QR code was used. If you were given this document, please contact Yenoh directly.</p>`,
      404
    );
  }

  const f = parseFields(doc.fields);
  const type = DOC_TYPES[doc.doc_type];
  const rows = [
    ["Recipient", doc.recipient_name],
    ["Document", type?.title],
    ["Number", doc.doc_number],
    f.role && ["Role", f.role],
    f.programme && ["Programme", f.programme],
    f.start_date && ["Period", `${fmtLongDate(f.start_date)}${f.end_date ? ` – ${fmtLongDate(f.end_date)}` : ""}`],
    ["Issued on", fmtLongDate(f.issue_date) || day(doc.issued_at)],
    doc.status === "revoked" && ["Revoked on", day(doc.revoked_at)],
  ].filter(Boolean);
  const list = `<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;

  // Revoked always wins, so a withdrawn document can never look usable.
  if (doc.status === "revoked") {
    return page("revoked", "Revoked", `<span class="badge revoked">✗ Revoked</span>${doc.is_demo ? ` <span class="badge demo">Demo record</span>` : ""}
      <h1>This document is no longer valid.</h1>
      <p>${doc.is_demo ? "This was a demo made only to test the system, and it has been withdrawn." : "Yenoh issued this document and later withdrew it. Do not rely on it."}</p>${list}`);
  }
  if (doc.is_demo) {
    return page("demo", "Demo", `<span class="badge demo">Demo record</span>
      <h1>This is a demo, not a real Yenoh document.</h1>
      <p>It was made only to test the system.</p>${list}`);
  }
  return page("valid", "Valid", `<span class="badge valid">✓ Valid</span>
    <h1>This is a genuine document issued by Yenoh.</h1>
    <p>Check that the details below match the document you were shown.</p>${list}
    <p class="note">The signature on the document is an image of a handwritten signature. The PDF is not digitally (cryptographically) signed; this page is the way to confirm it.</p>`);
}
