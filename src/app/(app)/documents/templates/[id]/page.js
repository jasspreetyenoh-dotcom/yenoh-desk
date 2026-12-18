import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { get } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { DOC_TYPES, FIELDS, SYSTEM_TOKENS, ALL_TOKENS } from "@/lib/documents/types";
import { ASSET_EXTENSIONS } from "@/lib/documents/sanitize";
import { versionsOf, getVersion, assetsOf, versionChecks, renderVersionSample, auditFor } from "@/lib/documents/service";
import {
  uploadTemplateFiles, deleteAsset, saveMapping, activateVersion, newTemplateVersion, deleteDraftVersion, updateTemplate,
} from "@/app/document-actions";
import { PageHead } from "@/components/ui";
import ConfirmButton from "@/components/ConfirmButton";
import { DocTabs, Problems, AuditList, RenderError, when } from "@/components/documents";
import { renderErrorText } from "@/lib/documents/browser";

export const metadata = { title: "Template · Yenoh Desk" };
export const maxDuration = 60;

const ERRORS = {
  locked: "This version is active or already used, so it cannot be changed. Start a new version instead.",
  selector: "The QR area or protected parts is not a valid CSS selector (for example .qr-box or #signature).",
  checks: "Fix the points under “Before activating” first.",
  fit: "With the sample details some text does not fit or overlaps. Adjust the template or the protected parts, then try again.",
  render: "The template could not be drawn, so it was not activated. The reason is below.",
  hasdraft: "There is already a draft version. Finish or delete it first.",
};
const SAVED = { files: "Files saved.", mapping: "Field mapping saved.", active: "This version is now active. New documents will use it.", template: "Saved." };
const LABEL = (k) => FIELDS[k]?.label || SYSTEM_TOKENS[k] || k;

async function Sample({ version, type, long }) {
  let out;
  try {
    out = await renderVersionSample(version, type, { long });
  } catch (e) {
    console.error("Template sample failed", e);
    return <RenderError error={renderErrorText(e)} />;
  }
  return (
    <div className="card">
      <h2>{long ? "Test with very long details" : "Preview with sample details"}</h2>
      <img className="doc-preview" src={`data:image/jpeg;base64,${out.png.toString("base64")}`} alt="Template preview" />
      <p style={{ margin: "8px 0" }}>
        <a className="linkbtn" target="_blank" rel="noopener" href={`/api/document-templates/versions/${version.id}/sample${long ? "?long=1" : ""}`}>Open as PDF</a>
      </p>
      {long && out.report.problems.length > 0 && <p className="muted">Long details may not fit; staff will be asked to shorten text like this before issuing.</p>}
      <Problems report={out.report} />
      {!out.report.problems.length && <span className="chip green">Fits on one page, nothing overlaps</span>}
    </div>
  );
}

export default async function TemplatePage({ params, searchParams }) {
  await requireOwner();
  const { id } = await params;
  const sp = await searchParams;
  const t = await get("SELECT * FROM doc_templates WHERE id = ?", Number(id) || 0);
  if (!t) notFound();
  const versions = await versionsOf(t.id);
  const pickId = Number(sp.v) || versions.find((v) => v.status === "draft")?.id || t.active_version_id || versions[0]?.id;
  const version = pickId ? await getVersion(pickId) : null;
  if (version && version.template_id !== t.id) notFound();
  const assets = version ? await assetsOf(version.id) : [];
  const checks = version ? await versionChecks(version, t.doc_type) : null;
  const history = await auditFor("template", t.id);
  const draft = version?.status === "draft";
  const m = checks?.mapping;
  const found = checks ? checks.scan.found : [];

  return (
    <>
      <span id="top" />
      <PageHead title={t.name} sub={`${DOC_TYPES[t.doc_type].title}${t.archived ? " · archived" : ""}`} />
      <DocTabs on="/documents/templates" owner />
      {ERRORS[sp.error] && (
        <div className="msg err">
          {ERRORS[sp.error]}
          {sp.detail && <code style={{ display: "block", marginTop: 6, fontWeight: 400, overflowWrap: "anywhere" }}>{sp.detail}</code>}
        </div>
      )}
      {SAVED[sp.saved] && <div className="msg ok">{SAVED[sp.saved]}</div>}
      {sp.notes && <div className="msg" style={{ whiteSpace: "pre-line" }}>{sp.notes}</div>}

      <div className="bar">
        {versions.map((v) => (
          <Link key={v.id} href={`/documents/templates/${t.id}?v=${v.id}`} className={`chip ${v.id === version?.id ? "yellow" : ""}`}>
            v{v.version} · {v.status === "active" ? "active" : v.status === "draft" ? "draft" : "old"}{v.used ? ` · ${v.used} used` : ""}
          </Link>
        ))}
      </div>

      {version && (
        <div className="doc-cols">
          <div className="stack">
            <div className="card">
              <h2>Version {version.version} {draft ? <span className="chip soft">Draft: editable</span> : version.status === "active" ? <span className="chip green">Active: frozen</span> : <span className="chip grey">Old: frozen</span>}</h2>
              <p className="muted">
                Made {when(version.created_at)}{version.activated_at ? ` · activated ${when(version.activated_at)}` : ""}. Documents keep the version they were issued with, and their stored PDF never changes.
              </p>
              {!draft && (
                <form action={newTemplateVersion} style={{ marginTop: 12 }}>
                  <input type="hidden" name="version_id" value={version.id} />
                  <button className="btn-sm">Start a new version from this one</button>
                </form>
              )}
            </div>

            <div className="card">
              <h2>Files</h2>
              <div className="row">
                <div><div className="t">Template HTML</div><div className="muted">{version.html ? `${Math.round(version.html.length / 1024)} KB, cleaned of scripts` : "Not uploaded yet"}</div></div>
              </div>
              {assets.map((a) => (
                <div className="row" key={a.id}>
                  <div className="acts">
                    {a.mime.startsWith("image/") && <img src={`/api/document-templates/assets/${a.id}`} alt="" className="asset-thumb" />}
                    <div><div className="t">{a.name}</div><div className="muted">{a.mime} · {Math.round(a.size / 1024)} KB</div></div>
                  </div>
                  {draft && (
                    <form action={deleteAsset}>
                      <input type="hidden" name="id" value={a.id} />
                      <button className="linkbtn">Remove</button>
                    </form>
                  )}
                </div>
              ))}
              {draft && (
                <form action={uploadTemplateFiles} style={{ marginTop: 12 }}>
                  <input type="hidden" name="version_id" value={version.id} />
                  <div className="fld">
                    <label htmlFor="files">Add or replace files</label>
                    <input id="files" name="files" type="file" multiple required accept={[".html", ".htm", ...ASSET_EXTENSIONS.map((e) => "." + e)].join(",")} />
                    <p className="muted">A new .html replaces the old one. A file with the same name replaces the old file. Files are matched by name, so the template can refer to logo.png or assets/logo.png.</p>
                  </div>
                  <button className="btn-sm">Upload</button>
                </form>
              )}
            </div>

            <div className="card">
              <h2>Field mapping</h2>
              <p className="muted" style={{ marginBottom: 10 }}>
                Found in the template: {checks.scan.found.length ? checks.scan.found.map((tk) => `{{${tk}}}`).join(" ") : "no {{placeholders}}"}.
              </p>
              <form action={saveMapping}>
                <input type="hidden" name="version_id" value={version.id} />
                <fieldset disabled={!draft} style={{ border: 0 }}>
                  {found.length > 0 && <p className="lbl">What each placeholder shows</p>}
                  <div className="grid2">
                  {found.map((tk) => (
                    <div className="fld" key={tk}>
                      <label htmlFor={`map-${tk}`} className="muted">{`{{${tk}}}`}</label>
                      <select id={`map-${tk}`} name={`map:${tk}`} defaultValue={checks.tokens[tk] || (ALL_TOKENS.includes(tk) ? tk : "")}>
                        <option value="">Choose a field…</option>
                        {ALL_TOKENS.map((k) => <option key={k} value={k}>{LABEL(k)}{k === "body" ? " (full wording)" : ""}</option>)}
                      </select>
                    </div>
                  ))}
                  </div>
                  <div className="fld">
                    <label htmlFor="literals">Replace sample text (one per line: <code>Sample text =&gt; field</code>)</label>
                    <textarea id="literals" name="literals" defaultValue={m.literals.map((l) => `${l.text} => ${l.field}`).join("\n")} placeholder={"John Doe => recipient_name\nYEN-0000 => document_number"} />
                    <p className="muted">Fields: {ALL_TOKENS.filter((k) => k !== "qr_code").join(", ")}</p>
                  </div>
                  <div className="grid2">
                    <div className="fld">
                      <label htmlFor="qr_selector">QR area (CSS selector)</label>
                      <input id="qr_selector" name="qr_selector" type="text" maxLength={300} defaultValue={m.qrSelector} placeholder=".qr-box" />
                      <p className="muted">Leave empty if the template has {"{{qr_code}}"}.</p>
                    </div>
                    <div className="fld">
                      <label htmlFor="protect">Parts text must never cover</label>
                      <input id="protect" name="protect" type="text" maxLength={300} defaultValue={m.protect} placeholder=".signature, .meta" />
                      <p className="muted">The QR code and images named “sign…” are always protected.</p>
                    </div>
                    <div className="fld">
                      <label htmlFor="orientation">Page</label>
                      <select id="orientation" name="orientation" defaultValue={m.orientation}>
                        <option value="landscape">A4 landscape</option>
                        <option value="portrait">A4 portrait</option>
                      </select>
                    </div>
                  </div>
                  {draft && <button className="btn-sm">Save mapping</button>}
                </fieldset>
              </form>
            </div>

            {draft && (
              <div className="card">
                <h2>Before activating</h2>
                {checks.issues.length ? (
                  <ul className="plain">{checks.issues.map((i) => <li key={i}>✗ {i}</li>)}</ul>
                ) : (
                  <p>✓ Placeholders, QR code, name and number are all in place.</p>
                )}
                <form action={activateVersion} style={{ marginTop: 12 }}>
                  <input type="hidden" name="version_id" value={version.id} />
                  <button className="btn" disabled={checks.issues.length > 0}>Activate version {version.version}</button>
                </form>
                <form action={deleteDraftVersion} style={{ marginTop: 12 }}>
                  <input type="hidden" name="version_id" value={version.id} />
                  <ConfirmButton className="linkbtn" message="Delete this draft version and its files?">Delete this draft version</ConfirmButton>
                </form>
              </div>
            )}

            <div className="card">
              <h2>Template settings</h2>
              <form action={updateTemplate}>
                <input type="hidden" name="id" value={t.id} />
                <div className="fld">
                  <label htmlFor="tname">Name</label>
                  <input id="tname" name="name" type="text" maxLength={100} defaultValue={t.name} />
                </div>
                <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
                  <label><input type="checkbox" name="archived" defaultChecked={!!t.archived} /> Archived (hidden from New document; issued documents are kept)</label>
                </div>
                <button className="btn-sm btn-white">Save</button>
              </form>
            </div>
          </div>

          <div className="stack">
            {version.html ? (
              <>
                <Suspense fallback={<div className="card"><p className="muted">Drawing the preview…</p></div>}>
                  <Sample version={version} type={t.doc_type} long={false} />
                </Suspense>
                <Suspense fallback={<div className="card"><p className="muted">Testing long details…</p></div>}>
                  <Sample version={version} type={t.doc_type} long />
                </Suspense>
              </>
            ) : (
              <div className="card"><p className="muted">Upload the HTML file to see a preview.</p></div>
            )}
            <div className="card">
              <h2>History</h2>
              <AuditList rows={history} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
