import Link from "next/link";
import { DOC_TYPES, FIELDS, fieldsFor, requiredFor, STATUS_LABEL } from "@/lib/documents/types";

export function DocTabs({ on, owner }) {
  // The owner can go from here to the other papers too (see PaperTabs in papers.js).
  const tabs = [
    ...(owner ? [["/papers", "← Proposals & invoices"], ["/offers", "← Offer letters"]] : []),
    ["/documents", "Certificates"],
    ["/documents/new", "New certificate"],
    ...(owner ? [["/documents/templates", "Templates"], ["/documents/wording", "Default wording"]] : []),
  ];
  return (
    <div className="doc-tabs">
      {tabs.map(([href, label]) => (
        <Link key={href} href={href} className={on === href ? "on" : ""}>{label}</Link>
      ))}
    </div>
  );
}

export function StatusChip({ status, demo }) {
  const cls = { draft: "soft", issued: "green", revoked: "red", issuing: "yellow" }[status] || "";
  return (
    <span className="chips" style={{ display: "inline-flex" }}>
      <span className={`chip ${cls}`}>{STATUS_LABEL[status] || "Issuing…"}</span>
      {demo ? <span className="chip grey">Demo</span> : null}
    </span>
  );
}

// The details form for one document type: shows only the fields that type uses.
export function DocFields({ type, values = {}, wording, defaultWording }) {
  const required = new Set(requiredFor(type));
  return (
    <>
      <div className="grid2">
        {fieldsFor(type).filter((k) => FIELDS[k].kind !== "lines").map((k) => (
          <div className="fld" key={k}>
            <label htmlFor={`f-${k}`}>
              {FIELDS[k].label} {required.has(k) ? <span className="req">required</span> : <span className="muted">optional</span>}
            </label>
            <input
              id={`f-${k}`} name={k} type={FIELDS[k].kind === "date" ? "date" : "text"}
              maxLength={FIELDS[k].max} required={required.has(k)} defaultValue={values[k] ?? ""}
            />
          </div>
        ))}
      </div>
      {fieldsFor(type).filter((k) => FIELDS[k].kind === "lines").map((k) => (
        <div className="fld" key={k}>
          <label htmlFor={`f-${k}`}>
            {FIELDS[k].label} {required.has(k) ? <span className="req">required</span> : <span className="muted">optional</span>}
          </label>
          <textarea id={`f-${k}`} name={k} maxLength={FIELDS[k].max} required={required.has(k)} defaultValue={values[k] ?? ""} />
          {FIELDS[k].hint && <p className="muted">{FIELDS[k].hint}</p>}
        </div>
      ))}
      <div className="fld">
        <label htmlFor="f-wording">Wording on the document</label>
        <textarea id="f-wording" name="wording" style={{ minHeight: 120 }} maxLength={3000} defaultValue={wording ?? defaultWording} />
        <p className="muted">
          Shown where the template has {"{{body}}"}. {"{{recipient_name}}"} and other details are filled in for you;
          text inside [[ ]] is left out when a detail in it is empty. Clear the box to use the default wording for {DOC_TYPES[type].title}.
        </p>
      </div>
    </>
  );
}

export function Problems({ report }) {
  if (!report) return null;
  const { problems, scaled } = report;
  const shrunk = scaled.filter((s) => s.scale < 1 && !problems.some((p) => s.fields.some((f) => p.field.includes(f))));
  return (
    <>
      {problems.length > 0 && (
        <div className="msg err">
          Some text does not fit, so this cannot be issued yet. Shorten it:
          <ul className="plain">
            {problems.map((p, i) => (
              <li key={i}><b>{p.field.replace(/_/g, " ")}</b> {p.problem}</li>
            ))}
          </ul>
        </div>
      )}
      {problems.length === 0 && shrunk.length > 0 && (
        <div className="msg">
          Long text was made smaller to fit:{" "}
          {shrunk.map((s) => `${s.fields.join(", ").replace(/_/g, " ")} (${Math.round(s.scale * 100)}%)`).join("; ")}.
        </div>
      )}
    </>
  );
}

// Shown when a template cannot be drawn: the plain reason, plus the technical detail to pass on.
export function RenderError({ error }) {
  return (
    <div className="msg err">
      {error.why}
      <details style={{ marginTop: 6, fontWeight: 400 }}>
        <summary style={{ cursor: "pointer" }}>Technical detail</summary>
        <code style={{ display: "block", whiteSpace: "pre-wrap", overflowWrap: "anywhere", marginTop: 6 }}>{error.detail}</code>
      </details>
    </div>
  );
}

export const when = (ms) =>
  ms
    ? new Date(Number(ms)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "";

export function AuditList({ rows }) {
  if (!rows.length) return <p className="empty">Nothing yet.</p>;
  return (
    <div>
      {rows.map((r) => (
        <div className="row" key={r.id} style={{ alignItems: "flex-start" }}>
          <div style={{ minWidth: 0 }}>
            <div className="t">{r.action}</div>
            {r.detail && <div className="muted" style={{ overflowWrap: "anywhere" }}>{r.detail}</div>}
          </div>
          <div className="muted" style={{ textAlign: "right", flexShrink: 0 }}>
            {r.who || "—"}
            <br />
            {when(r.at)}
          </div>
        </div>
      ))}
    </div>
  );
}
