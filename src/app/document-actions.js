"use server";

// Certificates and letters. Every action checks permission on the server first:
//   templates and default wording: owner only
//   documents (create, edit, issue, revoke): owner, and leads the owner gave "Documents" access
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import * as cheerio from "cheerio";
import { get, run } from "@/lib/db";
import { requireOwner, requireDocuments } from "@/lib/auth";
import { today } from "@/lib/time";
import { notify, ownerIds } from "@/lib/notify";
import { DOC_TYPES, isDocType, ALL_TOKENS } from "@/lib/documents/types";
import { sanitizeTemplateHtml, checkAsset, MAX_HTML_BYTES, MAX_ASSETS, MAX_VERSION_BYTES } from "@/lib/documents/sanitize";
import { parseMapping } from "@/lib/documents/render";
import { renderErrorText } from "@/lib/documents/browser";
import {
  audit, newDraftVersion, getVersion, versionChecks, renderVersionSample,
  cleanFields, issueDocument, parseFields, wordingFor,
} from "@/lib/documents/service";

const str = (fd, k, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const int = (fd, k) => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const refresh = () => revalidatePath("/documents", "layout");
const files = (fd, k) => fd.getAll(k).filter((f) => f && typeof f === "object" && "arrayBuffer" in f && f.size > 0);

/* ---------------- Templates (owner) ---------------- */

async function draftVersionOr404(id) {
  const v = await getVersion(id);
  if (!v) redirect("/documents/templates");
  return v;
}
const back = (v, q = "") => redirect(`/documents/templates/${v.template_id}?v=${v.id}${q ? "&" + q : ""}#top`);

// Saves uploaded files into a draft version: one .html file (the template) and its assets.
async function storeFiles(version, uploads, userId) {
  const notes = [];
  for (const file of uploads) {
    const buf = Buffer.from(await file.arrayBuffer());
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".html") || lower.endsWith(".htm")) {
      if (buf.length > MAX_HTML_BYTES) {
        notes.push(`${file.name} is larger than 800 KB.`);
        continue;
      }
      const { html, removed } = sanitizeTemplateHtml(buf.toString("utf8"));
      await run("UPDATE doc_template_versions SET html = ? WHERE id = ? AND status = 'draft'", html, version.id);
      await audit("template", version.template_id, "uploaded HTML", userId, `v${version.version} ${file.name}${removed.length ? ` · removed: ${removed.join(", ")}` : ""}`);
      if (removed.length) notes.push(`Removed from ${file.name} for safety: ${removed.slice(0, 8).join(", ")}${removed.length > 8 ? "…" : ""}`);
      continue;
    }
    const a = checkAsset(file.name, buf);
    if (a.error) {
      notes.push(a.error);
      continue;
    }
    const totals = await get("SELECT COUNT(*) AS n, COALESCE(SUM(size),0) AS b FROM doc_assets WHERE version_id = ? AND name != ?", version.id, a.name);
    if (Number(totals.n) >= MAX_ASSETS || Number(totals.b) + a.data.length > MAX_VERSION_BYTES) {
      notes.push(`${file.name}: this template already has the most files allowed (40 files, 12 MB).`);
      continue;
    }
    await run(
      `INSERT INTO doc_assets(version_id, name, mime, size, data, created_at) VALUES(?,?,?,?,?,?)
       ON CONFLICT(version_id, name) DO UPDATE SET mime = excluded.mime, size = excluded.size, data = excluded.data, created_at = excluded.created_at`,
      version.id, a.name, a.mime, a.data.length, a.data, Date.now()
    );
    await audit("template", version.template_id, "uploaded file", userId, `v${version.version} ${a.name}`);
  }
  return notes;
}

export async function createTemplate(fd) {
  const user = await requireOwner();
  const name = str(fd, "name", 100);
  const type = str(fd, "doc_type", 30);
  if (!name || !isDocType(type)) redirect("/documents/templates?error=details");
  const t = await run("INSERT INTO doc_templates(name, doc_type, created_by, created_at) VALUES(?,?,?,?)", name, type, user.id, Date.now());
  await audit("template", t.id, "created", user.id, `${name} · ${DOC_TYPES[type].title}`);
  const vid = await newDraftVersion(t.id, null, user.id);
  const notes = await storeFiles(await getVersion(vid), files(fd, "files"), user.id);
  refresh();
  redirect(`/documents/templates/${t.id}?v=${vid}${notes.length ? "&notes=" + encodeURIComponent(notes.join("\n").slice(0, 1500)) : ""}`);
}

export async function uploadTemplateFiles(fd) {
  const user = await requireOwner();
  const v = await draftVersionOr404(int(fd, "version_id"));
  if (v.status !== "draft") back(v, "error=locked");
  const notes = await storeFiles(v, files(fd, "files"), user.id);
  refresh();
  back(v, notes.length ? "notes=" + encodeURIComponent(notes.join("\n").slice(0, 1500)) : "saved=files");
}

export async function deleteAsset(fd) {
  const user = await requireOwner();
  const a = await get("SELECT a.id, a.name, a.version_id FROM doc_assets a WHERE a.id = ?", int(fd, "id"));
  if (!a) redirect("/documents/templates");
  const v = await getVersion(a.version_id);
  if (v.status !== "draft") back(v, "error=locked");
  await run("DELETE FROM doc_assets WHERE id = ?", a.id);
  await audit("template", v.template_id, "removed file", user.id, `v${v.version} ${a.name}`);
  back(v, "saved=files");
}

export async function saveMapping(fd) {
  const user = await requireOwner();
  const v = await draftVersionOr404(int(fd, "version_id"));
  if (v.status !== "draft") back(v, "error=locked");

  const tokens = {};
  for (const key of fd.keys()) {
    if (!key.startsWith("map:")) continue;
    const token = key.slice(4).slice(0, 60);
    const field = str(fd, key, 40);
    if (/^[a-zA-Z0-9_]+$/.test(token) && ALL_TOKENS.includes(field)) tokens[token] = field;
  }
  // "Sample text => field", one per line
  const literals = [];
  for (const line of str(fd, "literals", 4000).split(/\r?\n/)) {
    const [text, field] = line.split("=>").map((s) => (s ?? "").trim());
    if (text && text.length >= 2 && ALL_TOKENS.includes(field) && field !== "qr_code") literals.push({ text: text.slice(0, 200), field });
  }
  const selector = (k) => {
    const s = str(fd, k, 300);
    if (!s) return "";
    try {
      cheerio.load("<div></div>")(s); // throws when the selector is not valid CSS
      return s;
    } catch {
      return null;
    }
  };
  const qrSelector = selector("qr_selector");
  const protect = selector("protect");
  if (qrSelector === null || protect === null) back(v, "error=selector");
  const mapping = { tokens, literals: literals.slice(0, 30), qrSelector, protect, orientation: str(fd, "orientation") === "portrait" ? "portrait" : "landscape" };
  await run("UPDATE doc_template_versions SET mapping = ? WHERE id = ? AND status = 'draft'", JSON.stringify(mapping), v.id);
  await audit("template", v.template_id, "saved field mapping", user.id, `v${v.version}`);
  back(v, "saved=mapping");
}

export async function activateVersion(fd) {
  const user = await requireOwner();
  const v = await draftVersionOr404(int(fd, "version_id"));
  const t = await get("SELECT * FROM doc_templates WHERE id = ?", v.template_id);
  if (v.status !== "draft") back(v, "error=locked");
  const checks = await versionChecks(v, t.doc_type);
  if (checks.issues.length) back(v, "error=checks");
  // The normal sample must render on one page with nothing overlapping.
  let out;
  try {
    out = await renderVersionSample(v, t.doc_type);
  } catch (e) {
    console.error("Template sample failed", e);
    const r = renderErrorText(e);
    back(v, "error=render&detail=" + encodeURIComponent(`${r.why} ${r.detail}`.slice(0, 500)));
  }
  if (out.report.problems.length) {
    back(v, "error=fit&detail=" + encodeURIComponent(out.report.problems.map((p) => `${p.field.replace(/_/g, " ")} ${p.problem}`).join("; ").slice(0, 500)));
  }
  await run("UPDATE doc_template_versions SET status = 'retired' WHERE template_id = ? AND status = 'active'", t.id);
  await run("UPDATE doc_template_versions SET status = 'active', activated_by = ?, activated_at = ? WHERE id = ?", user.id, Date.now(), v.id);
  await run("UPDATE doc_templates SET active_version_id = ?, archived = 0 WHERE id = ?", v.id, t.id);
  await audit("template", t.id, "activated", user.id, `version ${v.version}`);
  refresh();
  back(v, "saved=active");
}

export async function newTemplateVersion(fd) {
  const user = await requireOwner();
  const v = await draftVersionOr404(int(fd, "version_id"));
  const draft = await get("SELECT id FROM doc_template_versions WHERE template_id = ? AND status = 'draft'", v.template_id);
  if (draft) redirect(`/documents/templates/${v.template_id}?v=${draft.id}&error=hasdraft`);
  const id = await newDraftVersion(v.template_id, v.id, user.id);
  const nv = await getVersion(id);
  await audit("template", v.template_id, "started new version", user.id, `version ${nv.version} (copied from ${v.version})`);
  refresh();
  back(nv);
}

export async function deleteDraftVersion(fd) {
  const user = await requireOwner();
  const v = await draftVersionOr404(int(fd, "version_id"));
  const used = await get("SELECT COUNT(*) AS n FROM documents WHERE version_id = ?", v.id);
  if (v.status !== "draft" || Number(used.n) > 0) back(v, "error=locked");
  await run("DELETE FROM doc_assets WHERE version_id = ?", v.id);
  await run("DELETE FROM doc_template_versions WHERE id = ?", v.id);
  await audit("template", v.template_id, "deleted draft version", user.id, `version ${v.version}`);
  refresh();
  redirect(`/documents/templates/${v.template_id}`);
}

export async function updateTemplate(fd) {
  const user = await requireOwner();
  const t = await get("SELECT * FROM doc_templates WHERE id = ?", int(fd, "id"));
  if (!t) redirect("/documents/templates");
  const name = str(fd, "name", 100) || t.name;
  const archived = fd.get("archived") === "on" ? 1 : 0;
  await run("UPDATE doc_templates SET name = ?, archived = ? WHERE id = ?", name, archived, t.id);
  if (name !== t.name) await audit("template", t.id, "renamed", user.id, `${t.name} → ${name}`);
  if (archived !== t.archived) await audit("template", t.id, archived ? "archived" : "restored", user.id);
  refresh();
  redirect(`/documents/templates/${t.id}?saved=template`);
}

/* ---------------- Default wording (owner) ---------------- */

export async function saveWording(fd) {
  const user = await requireOwner();
  const type = str(fd, "doc_type", 30);
  if (!isDocType(type)) redirect("/documents/wording");
  const wording = str(fd, "wording", 3000);
  if (fd.get("reset") === "1" || !wording) {
    await run("DELETE FROM doc_type_wording WHERE doc_type = ?", type);
  } else {
    await run(
      `INSERT INTO doc_type_wording(doc_type, wording, updated_by, updated_at) VALUES(?,?,?,?)
       ON CONFLICT(doc_type) DO UPDATE SET wording = excluded.wording, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      type, wording, user.id, Date.now()
    );
  }
  await audit("wording", 0, "changed default wording", user.id, DOC_TYPES[type].title);
  redirect(`/documents/wording?saved=${type}#${type}`);
}

/* ---------------- Documents ---------------- */

function formInput(fd) {
  const input = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") input[k] = v;
  return input;
}

async function pickTemplate(type, templateId) {
  return get(
    `SELECT id, active_version_id FROM doc_templates WHERE id = ? AND doc_type = ? AND archived = 0 AND active_version_id IS NOT NULL`,
    templateId, type
  );
}

function withWording(fields, fd, defaultWording) {
  const wording = String(fd.get("wording") ?? "").replace(/\r\n/g, "\n").trim().slice(0, 3000);
  // Only store wording when it differs from the default, so later changes to the default still apply to drafts.
  if (wording && wording !== defaultWording.trim()) fields.__wording = wording;
  return fields;
}

export async function createDocument(fd) {
  const user = await requireDocuments();
  const type = str(fd, "doc_type", 30);
  if (!isDocType(type)) redirect("/documents/new");
  const t = await pickTemplate(type, int(fd, "template_id"));
  if (!t) redirect(`/documents/new?type=${type}&error=template`);
  const { fields, errors } = cleanFields(type, formInput(fd));
  if (errors.length) redirect(`/documents/new?type=${type}&error=${encodeURIComponent(errors.join("\n"))}`);
  withWording(fields, fd, await wordingFor(type));
  const isDemo = fd.get("is_demo") === "on" ? 1 : 0;
  const d = await run(
    `INSERT INTO documents(doc_type, template_id, version_id, status, recipient_name, fields, is_demo, created_by, created_at, updated_by, updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    type, t.id, t.active_version_id, "draft", fields.recipient_name, JSON.stringify(fields), isDemo, user.id, Date.now(), user.id, Date.now()
  );
  await audit("document", d.id, "created draft", user.id, `${DOC_TYPES[type].title}${isDemo ? " · DEMO" : ""}`);
  refresh();
  redirect(`/documents/${d.id}`);
}

export async function updateDocument(fd) {
  const user = await requireDocuments();
  const doc = await get("SELECT * FROM documents WHERE id = ?", int(fd, "id"));
  if (!doc) redirect("/documents");
  if (doc.status !== "draft") redirect(`/documents/${doc.id}?error=locked`);
  const { fields, errors } = cleanFields(doc.doc_type, formInput(fd));
  if (errors.length) redirect(`/documents/${doc.id}?error=${encodeURIComponent(errors.join("\n"))}`);
  withWording(fields, fd, await wordingFor(doc.doc_type));
  // A draft may switch to another active template of the same type; it always uses that template's current version.
  const t = (await pickTemplate(doc.doc_type, int(fd, "template_id"))) || (await pickTemplate(doc.doc_type, doc.template_id));
  if (!t) redirect(`/documents/${doc.id}?error=template`);
  await run(
    "UPDATE documents SET recipient_name = ?, fields = ?, template_id = ?, version_id = ?, is_demo = ?, updated_by = ?, updated_at = ? WHERE id = ? AND status = 'draft'",
    fields.recipient_name, JSON.stringify(fields), t.id, t.active_version_id, fd.get("is_demo") === "on" ? 1 : 0, user.id, Date.now(), doc.id
  );
  await audit("document", doc.id, "edited draft", user.id);
  refresh();
  redirect(`/documents/${doc.id}?saved=1#preview`);
}

export async function deleteDocumentDraft(fd) {
  const user = await requireDocuments();
  const doc = await get("SELECT id, status, recipient_name FROM documents WHERE id = ?", int(fd, "id"));
  if (!doc || doc.status !== "draft") redirect("/documents");
  await run("DELETE FROM documents WHERE id = ? AND status = 'draft'", doc.id);
  await audit("document", doc.id, "deleted draft", user.id, doc.recipient_name);
  refresh();
  redirect("/documents?deleted=1");
}

export async function issueDocumentAction(fd) {
  const user = await requireDocuments();
  const id = int(fd, "id");
  if (fd.get("confirm") !== "on") redirect(`/documents/${id}?error=${encodeURIComponent("Tick the box to confirm the details are correct.")}#issue`);
  const out = await issueDocument(id, user.id);
  refresh();
  if (out.error) redirect(`/documents/${id}?error=${encodeURIComponent(out.error)}#issue`);
  const made = await get("SELECT doc_number, recipient_name, is_demo FROM documents WHERE id = ?", id);
  if (!made.is_demo) await notify(await ownerIds(user.id), { kind: "document", title: `${made.doc_number} was issued`, body: `${user.name} issued it for ${made.recipient_name}.`, link: `/documents/${id}` });
  redirect(`/documents/${id}?issued=1`);
}

export async function revokeDocument(fd) {
  const user = await requireDocuments();
  const doc = await get("SELECT id, status, doc_number, recipient_name FROM documents WHERE id = ?", int(fd, "id"));
  if (!doc) redirect("/documents");
  const reason = str(fd, "reason", 300);
  if (!reason) redirect(`/documents/${doc.id}?error=${encodeURIComponent("Write a short reason for revoking.")}#revoke`);
  if (doc.status !== "issued") redirect(`/documents/${doc.id}`);
  await run(
    "UPDATE documents SET status = 'revoked', revoked_by = ?, revoked_at = ?, revoke_reason = ? WHERE id = ? AND status = 'issued'",
    user.id, Date.now(), reason, doc.id
  );
  await audit("document", doc.id, "revoked", user.id, reason);
  await notify(await ownerIds(user.id), { kind: "document", title: `${doc.doc_number} was revoked`, body: `${user.name} revoked it (${doc.recipient_name}). Reason: ${reason}`, link: `/documents/${doc.id}` });
  refresh();
  redirect(`/documents/${doc.id}?revoked=1`);
}

// Copies any document's details into a new draft (to correct a revoked one, or issue a similar one).
export async function duplicateDocument(fd) {
  const user = await requireDocuments();
  const doc = await get("SELECT * FROM documents WHERE id = ?", int(fd, "id"));
  if (!doc) redirect("/documents");
  const t = (await pickTemplate(doc.doc_type, doc.template_id)) ||
    (await get("SELECT id, active_version_id FROM doc_templates WHERE doc_type = ? AND archived = 0 AND active_version_id IS NOT NULL ORDER BY id LIMIT 1", doc.doc_type));
  if (!t) redirect(`/documents/${doc.id}?error=template`);
  const fields = parseFields(doc.fields);
  fields.issue_date = today();
  const d = await run(
    `INSERT INTO documents(doc_type, template_id, version_id, status, recipient_name, fields, is_demo, created_by, created_at, updated_by, updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    doc.doc_type, t.id, t.active_version_id, "draft", doc.recipient_name, JSON.stringify(fields), doc.is_demo, user.id, Date.now(), user.id, Date.now()
  );
  await audit("document", d.id, "created draft", user.id, `copied from ${doc.doc_number || "draft #" + doc.id}`);
  refresh();
  redirect(`/documents/${d.id}`);
}

/* ---------------- Who may make documents (owner) ---------------- */

export async function setDocumentAccess(fd) {
  const owner = await requireOwner();
  const id = int(fd, "id");
  const target = await get("SELECT id, role, name FROM users WHERE id = ?", id);
  if (!target || target.role === "owner") redirect("/team");
  const on = fd.get("doc_access") === "on" && target.role === "lead" ? 1 : 0;
  await run("UPDATE users SET doc_access = ? WHERE id = ?", on, id);
  await audit("access", id, on ? "documents access given" : "documents access removed", owner.id, target.name);
  redirect(`/team/${id}?saved=1`);
}
