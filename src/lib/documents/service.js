// Database work for templates and documents. Pages and actions call these; they check who is
// allowed first (see requireDocuments / requireOwner in auth.js).
import crypto from "node:crypto";
import { all, get, run, transaction } from "@/lib/db";
import { today } from "@/lib/time";
import { DOC_TYPES, FIELDS, isDocType } from "./types";
import { buildPage, renderPage, scanTemplate, parseMapping, tokenTargets } from "./render";
import { renderErrorText } from "./browser";

/* ---------------- Records of who did what ---------------- */

export const audit = (entity, entityId, action, userId, detail = "") =>
  run("INSERT INTO doc_audit(entity, entity_id, action, user_id, at, detail) VALUES(?,?,?,?,?,?)", entity, entityId, action, userId ?? null, Date.now(), String(detail).slice(0, 500));

export const auditFor = (entity, id) =>
  all(
    `SELECT a.*, u.name AS who FROM doc_audit a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.entity = ? AND a.entity_id = ? ORDER BY a.id DESC LIMIT 100`,
    entity, id
  );

/* ---------------- Wording ---------------- */

export async function wordingFor(type) {
  const row = await get("SELECT wording FROM doc_type_wording WHERE doc_type = ?", type);
  return row?.wording ?? DOC_TYPES[type]?.wording ?? "";
}

/* ---------------- Templates ---------------- */

export const templateList = () =>
  all(`SELECT t.*, v.version AS active_version,
         (SELECT MAX(version) FROM doc_template_versions WHERE template_id = t.id) AS latest,
         (SELECT COUNT(*) FROM documents d WHERE d.template_id = t.id) AS used
       FROM doc_templates t LEFT JOIN doc_template_versions v ON v.id = t.active_version_id
       ORDER BY t.archived, t.doc_type, t.name`);

export const activeTemplatesFor = (type) =>
  all(
    `SELECT t.id, t.name, t.active_version_id FROM doc_templates t
     WHERE t.doc_type = ? AND t.archived = 0 AND t.active_version_id IS NOT NULL ORDER BY t.name`,
    type
  );

export const versionsOf = (templateId) =>
  all(
    `SELECT v.id, v.version, v.status, v.created_at, v.activated_at, u.name AS creator, a.name AS activator,
       (SELECT COUNT(*) FROM documents d WHERE d.version_id = v.id) AS used
     FROM doc_template_versions v JOIN users u ON u.id = v.created_by LEFT JOIN users a ON a.id = v.activated_by
     WHERE v.template_id = ? ORDER BY v.version DESC`,
    templateId
  );

export const getVersion = (id) => get("SELECT * FROM doc_template_versions WHERE id = ?", id);

export const assetsOf = (versionId) =>
  all("SELECT id, name, mime, size, data FROM doc_assets WHERE version_id = ? ORDER BY name", versionId);

// Starts a new draft version, copying the given one (its HTML, mapping and files).
export async function newDraftVersion(templateId, fromVersionId, userId) {
  return transaction(async (tx) => {
    const latest = await tx.get("SELECT COALESCE(MAX(version), 0) AS n FROM doc_template_versions WHERE template_id = ?", templateId);
    const from = fromVersionId ? await tx.get("SELECT html, mapping FROM doc_template_versions WHERE id = ? AND template_id = ?", fromVersionId, templateId) : null;
    const v = await tx.run(
      "INSERT INTO doc_template_versions(template_id, version, status, html, mapping, created_by, created_at) VALUES(?,?,?,?,?,?,?)",
      templateId, Number(latest.n) + 1, "draft", from?.html ?? "", from?.mapping ?? "{}", userId, Date.now()
    );
    if (from) {
      await tx.run(
        "INSERT INTO doc_assets(version_id, name, mime, size, data, created_at) SELECT ?, name, mime, size, data, ? FROM doc_assets WHERE version_id = ?",
        v.id, Date.now(), fromVersionId
      );
    }
    return v.id;
  });
}

// What must be true before a version can be activated.
export async function versionChecks(version, docType) {
  const mapping = parseMapping(version.mapping);
  const scan = scanTemplate(version.html, mapping);
  const { resolve, tokens } = tokenTargets(version.html, mapping);
  const issues = [];
  if (!version.html.trim()) issues.push("Upload the template's HTML file.");
  if (version.html.trim() && !scan.hasQr) issues.push("Say where the QR code goes: add {{qr_code}} to the template, or set the QR area below.");
  if (scan.unknown.length) issues.push(`Map these placeholders to a field: ${scan.unknown.map((t) => `{{${t}}}`).join(", ")}.`);
  const usesName = scan.found.some((t) => resolve(t) === "recipient_name") || mapping.literals.some((l) => l.field === "recipient_name") || scan.hasBody;
  if (version.html.trim() && !usesName) issues.push("The template never shows the recipient's name. Add {{recipient_name}} or {{body}}.");
  const numbered = scan.found.some((t) => resolve(t) === "document_number") || mapping.literals.some((l) => l.field === "document_number");
  if (version.html.trim() && !numbered) issues.push("The template never shows the document number. Add {{document_number}}.");
  return { scan, mapping, tokens, issues, docType };
}

/* ---------------- Sample details for checking a template ---------------- */

export function sampleFields(type, long = false) {
  const f = {
    recipient_name: long ? "Aleksandra Bhattacharya-Venkataraman Kaur-Fitzgerald Rodrigues" : "Demo Person",
    role: long ? "Senior Social Media Strategist and Performance Marketing Coordinator" : "Social Media Intern",
    department: "Digital Marketing",
    start_date: "2026-06-01",
    end_date: "2026-08-31",
    issue_date: today(),
    programme: long ? "Brand Identity, Performance Marketing and Social Media Management Programme for Regional Clients" : "Summer Marketing Programme",
    responsibilities: "Planned weekly content\nReplied to client comments\nPrepared monthly reports",
    achievement: long
      ? "outstanding work leading three client campaigns, reaching more than two million people and improving engagement by forty per cent across all platforms during the season"
      : "excellent work on client campaigns",
    description: long
      ? "Throughout the period they showed initiative, reliability and care in every task, supported colleagues across teams, and consistently delivered high-quality work ahead of deadlines. This sentence is deliberately long to test how the template copes with long descriptions."
      : "",
  };
  const keep = new Set(["recipient_name", "issue_date", ...(DOC_TYPES[type]?.fields ?? [])]);
  return Object.fromEntries(Object.entries(f).filter(([k]) => keep.has(k)));
}

export async function renderVersionSample(version, type, { long = false } = {}) {
  const assets = await assetsOf(version.id);
  const built = await buildPage({
    html: version.html, mapping: version.mapping, assets, docType: type,
    fields: sampleFields(type, long), wording: await wordingFor(type), mode: "sample", isDemo: true,
  });
  return renderPage(built, { png: true, pdf: true });
}

/* ---------------- Documents ---------------- */

export const parseFields = (json) => {
  try {
    const v = JSON.parse(json || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
};

export const verifyUrlFor = (token) =>
  `${(process.env.VERIFY_BASE_URL || "https://yenoh.in/verify").replace(/\/+$/, "")}/${token}`;

// Yenoh_Internship_Certificate_Recipient_Name.pdf
export function pdfName(type, name, number) {
  const clean = (s) =>
    String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const person = clean(name).slice(0, 60) || clean(number) || "Document";
  return `Yenoh_${clean(DOC_TYPES[type].title)}_${person}.pdf`;
}

export async function getDocument(id) {
  return get(
    `SELECT d.id, d.doc_type, d.template_id, d.version_id, d.status, d.recipient_name, d.fields, d.is_demo,
       d.doc_number, d.verify_token, d.pdf_name, d.pdf_sha256, d.created_at, d.updated_at, d.issued_at, d.revoked_at,
       d.revoke_reason, LENGTH(d.pdf) AS pdf_size,
       t.name AS template_name, v.version AS template_version,
       c.name AS created_by_name, i.name AS issued_by_name, r.name AS revoked_by_name
     FROM documents d JOIN doc_templates t ON t.id = d.template_id JOIN doc_template_versions v ON v.id = d.version_id
     JOIN users c ON c.id = d.created_by LEFT JOIN users i ON i.id = d.issued_by LEFT JOIN users r ON r.id = d.revoked_by
     WHERE d.id = ?`,
    id
  );
}

// Searchable history: any word matches name, number, type or template.
export async function searchDocuments({ q = "", type = "", status = "" } = {}) {
  const where = [];
  const args = [];
  if (isDocType(type)) where.push("d.doc_type = ?") && args.push(type);
  if (["draft", "issued", "revoked"].includes(status)) where.push("d.status = ?") && args.push(status);
  const typeHits = (w) => Object.entries(DOC_TYPES).filter(([, t]) => t.title.toLowerCase().includes(w)).map(([k]) => k);
  for (const word of String(q).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6)) {
    const like = `%${word.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
    const types = typeHits(word);
    where.push(
      `(LOWER(d.recipient_name) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(d.doc_number,'')) LIKE ? ESCAPE '\\' OR LOWER(t.name) LIKE ? ESCAPE '\\'${types.length ? ` OR d.doc_type IN (${types.map(() => "?").join(",")})` : ""})`
    );
    args.push(like, like, like, ...types);
  }
  return all(
    `SELECT d.id, d.doc_type, d.status, d.recipient_name, d.doc_number, d.is_demo, d.created_at, d.issued_at, d.revoked_at,
       d.pdf_name, t.name AS template_name, u.name AS created_by_name
     FROM documents d JOIN doc_templates t ON t.id = d.template_id JOIN users u ON u.id = d.created_by
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY d.id DESC LIMIT 300`,
    ...args
  );
}

// Builds and renders a document. mode "preview" for drafts, "issue" for the final PDF.
export async function renderDocument(doc, { mode, docNumber, verifyUrl, png = false, pdf = false }) {
  const version = await getVersion(doc.version_id);
  const fields = parseFields(doc.fields);
  const built = await buildPage({
    html: version.html, mapping: version.mapping, assets: await assetsOf(version.id), docType: doc.doc_type,
    fields, wording: fields.__wording ?? (await wordingFor(doc.doc_type)), docNumber, verifyUrl, mode, isDemo: !!doc.is_demo,
  });
  return renderPage(built, { png, pdf });
}

// Issues a draft: gives it the next number for its type and year, a secret verification token,
// and stores the final PDF, which never changes after this.
export async function issueDocument(id, userId) {
  const doc = await get("SELECT * FROM documents WHERE id = ?", id);
  // A document left half-issued (for example the server stopped mid-way) can be issued again after 3 minutes.
  const stuck = (d) => d.status === "issuing" && Number(d.updated_at) < Date.now() - 180000;
  if (!doc || (doc.status !== "draft" && !stuck(doc))) return { error: "Only drafts can be issued." };
  const version = await getVersion(doc.version_id);
  if (version?.status !== "active" && version?.status !== "retired") return { error: "This template version is not active." };

  const year = Number(today().slice(0, 4));
  const token = crypto.randomBytes(18).toString("base64url"); // 144 random bits: cannot be guessed
  const verifyUrl = verifyUrlFor(token);

  // Reserve the number first, so two people issuing at once never get the same one.
  const number = await transaction(async (tx) => {
    const fresh = await tx.get("SELECT status, updated_at FROM documents WHERE id = ?", id);
    if (fresh.status !== "draft" && !stuck(fresh)) return null;
    const last = await tx.get("SELECT COALESCE(MAX(doc_seq), 0) AS n FROM documents WHERE doc_type = ? AND doc_year = ?", doc.doc_type, year);
    const seq = Number(last.n) + 1;
    const num = `YEN-${DOC_TYPES[doc.doc_type].code}-${year}-${String(seq).padStart(4, "0")}`;
    await tx.run(
      "UPDATE documents SET status = 'issuing', doc_number = ?, doc_year = ?, doc_seq = ?, verify_token = ?, updated_at = ? WHERE id = ?",
      num, year, seq, token, Date.now(), id
    );
    return num;
  });
  if (!number) return { error: "This document was already issued." };

  try {
    const out = await renderDocument(doc, { mode: "issue", docNumber: number, verifyUrl, pdf: true });
    if (out.report.problems.length) throw new Error("fit");
    const sha = crypto.createHash("sha256").update(out.pdf).digest("hex");
    const name = pdfName(doc.doc_type, doc.recipient_name, number);
    await run(
      "UPDATE documents SET status = 'issued', pdf = ?, pdf_sha256 = ?, pdf_name = ?, issued_by = ?, issued_at = ? WHERE id = ? AND status = 'issuing'",
      out.pdf, sha, name, userId, Date.now(), id
    );
    await audit("document", id, "issued", userId, `${number} · PDF ${Math.round(out.pdf.length / 1024)} KB · sha256 ${sha.slice(0, 16)}…`);
    return { ok: true, number };
  } catch (e) {
    // Put it back to a draft. The number is released (it was never on a PDF).
    await run("UPDATE documents SET status = 'draft', doc_number = NULL, doc_year = NULL, doc_seq = NULL, verify_token = NULL WHERE id = ? AND status = 'issuing'", id);
    if (e.message === "fit") return { error: "Some text does not fit. Check the preview and shorten it." };
    console.error("Issuing document failed", e);
    const r = renderErrorText(e);
    return { error: `The PDF could not be made, so it was not issued. ${r.why}\nTechnical detail: ${r.detail}` };
  }
}

// Clean values from a submitted form for a document type. Returns { fields, errors }.
export function cleanFields(type, input) {
  const t = DOC_TYPES[type];
  const fields = {};
  const errors = [];
  for (const key of ["recipient_name", "issue_date", ...t.fields]) {
    const def = FIELDS[key];
    let v = String(input[key] ?? "").replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
    if (def.kind !== "lines") v = v.replace(/\s+/g, " ");
    if (def.kind === "date" && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      errors.push(`${def.label} is not a valid date.`);
      v = "";
    }
    if (def.max && v.length > def.max) errors.push(`${def.label} is too long (${v.length} of ${def.max} characters).`);
    fields[key] = v.slice(0, def.max ?? 10);
  }
  for (const key of ["recipient_name", "issue_date", ...t.required]) {
    if (!fields[key]) errors.push(`${FIELDS[key].label} is needed for this document.`);
  }
  if (fields.start_date && fields.end_date && fields.end_date < fields.start_date) errors.push("The end date is before the start date.");
  return { fields, errors };
}
