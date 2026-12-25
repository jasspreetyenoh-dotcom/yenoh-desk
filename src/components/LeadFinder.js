"use client";

// The search box and results on the Find leads page. Results live only on this screen:
// Google does not allow saving them, so leaving the page clears them.
import { useRef, useState } from "react";
import Link from "next/link";
import { addFound, findPlaces, skipFound } from "@/app/finder-actions";
import { GoogleMapsMark, SiteChip } from "@/components/GoogleMapsNote";

const IDEAS = [
  "Dentists", "Clinics", "Gyms", "Salons", "Restaurants", "Cafes", "Bakeries", "Boutiques", "Jewellers", "Hotels", "Schools",
  "Coaching centres", "Interior designers", "Real estate agents", "Wedding planners", "Car dealers", "Furniture shops",
];
const FAILED = "Desk could not be reached. Check your internet and try again.";

export default function LeadFinder({ left: startLeft }) {
  const [found, setFound] = useState(null); // { what, where, places, next }
  const [left, setLeft] = useState(startLeft);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [rows, setRows] = useState({}); // place id -> { busy, leadId, read, skipped, error }
  const latest = useRef(0);
  const working = useRef(new Set()); // stops a double click from sending twice
  const setRow = (id, v) => setRows((r) => ({ ...r, [id]: { ...r[id], ...v } }));

  async function search(what, where, pageToken = "") {
    const turn = ++latest.current;
    setBusy(pageToken ? "more" : "search");
    setError("");
    try {
      const r = await findPlaces({ what, where, pageToken });
      if (turn !== latest.current) return;
      if (typeof r.left === "number") setLeft(r.left);
      if (r.error) setError(r.error);
      else {
        setFound((f) => {
          const old = pageToken && f ? f.places : [];
          const seen = new Set(old.map((p) => p.id));
          return { what, where, next: r.next, places: [...old, ...r.places.filter((p) => !seen.has(p.id))] };
        });
        if (!pageToken) setRows({});
      }
    } catch {
      if (turn === latest.current) setError(FAILED);
    }
    if (turn === latest.current) setBusy("");
  }

  function submit(e) {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    search(String(fd.get("what")).trim(), String(fd.get("where")).trim());
  }

  async function add(p) {
    if (working.current.has(p.id)) return;
    working.current.add(p.id);
    setRow(p.id, { busy: true, error: "" });
    try {
      const r = await addFound(p.id, found, p.site === "own" ? p.website : "");
      setRow(p.id, r.error ? { busy: false, error: r.error } : { busy: false, added: true, ...r });
    } catch {
      setRow(p.id, { busy: false, error: FAILED });
    }
    working.current.delete(p.id);
  }

  async function skip(p, on) {
    setRow(p.id, { busy: true, error: "" });
    try {
      const r = await skipFound(p.id, on, found);
      setRow(p.id, r.error ? { busy: false, error: r.error } : { busy: false, skipped: on });
    } catch {
      setRow(p.id, { busy: false, error: FAILED });
    }
  }

  const noSite = found?.places.filter((p) => p.site !== "own").length ?? 0;

  return (
    <>
      <form className="card find-form" onSubmit={submit}>
        <div className="fld">
          <label htmlFor="what">What kind of business?</label>
          <input id="what" name="what" type="text" list="ideas" required minLength={2} maxLength={80} placeholder="e.g. Dentists" autoComplete="off" />
          <datalist id="ideas">{IDEAS.map((i) => <option key={i} value={i} />)}</datalist>
        </div>
        <div className="fld">
          <label htmlFor="where">Which city or area?</label>
          <input id="where" name="where" type="text" required minLength={2} maxLength={80} placeholder="e.g. Ludhiana" />
        </div>
        <button className="btn-sm" disabled={busy !== ""}>{busy === "search" ? "Searching…" : "Search"}</button>
      </form>
      <p className="muted" style={{ margin: "10px 0 18px" }}>
        {`${left} free ${left === 1 ? "search" : "searches"} left this month. Each "Show more" counts as one too.`}
      </p>

      <div aria-live="polite">
        {error && <div className="msg err">{error}</div>}
        {found && !busy && !error && found.places.length === 0 && <div className="msg">Nothing found. Try other words, or a bigger city nearby.</div>}
      </div>

      {found?.places.length > 0 && (
        <div className="card">
          <div className="find-head">
            <h2 className="lead-wrap">{found.what} in {found.where}</h2>
            <GoogleMapsMark />
          </div>
          <p className="muted" style={{ marginBottom: 12 }}>
            {found.places.length} shown. {noSite > 0 ? `${noSite} ${noSite === 1 ? "has" : "have"} no website of their own.` : "All have a website."}
          </p>
          {found.places.map((p) => {
            const r = rows[p.id] ?? {};
            const leadId = r.leadId ?? p.leadId;
            const skipped = r.skipped ?? p.skipped;
            return (
              <div className={"find-row" + (skipped && !leadId ? " off" : "")} key={p.id}>
                <div className="lead-wrap">
                  <b>{p.name}</b>
                  <div className="muted">
                    {[p.type, p.rating ? `${p.rating} stars (${p.ratings})` : ""].filter(Boolean).join(" · ")}
                  </div>
                  {p.address && <div className="muted">{p.address}</div>}
                  <div className="find-links">
                    {p.phone && <a href={`tel:+${p.digits}`}>{p.phone}</a>}
                    {p.website && <a href={p.website} target="_blank" rel="noopener noreferrer nofollow">{p.site === "own" ? "Website" : "Their page"}</a>}
                    {p.maps && <a href={p.maps} target="_blank" rel="noopener noreferrer">Open on the map</a>}
                    <SiteChip site={p.site} />
                    {p.closed && <span className="chip red">{p.closed}</span>}
                  </div>
                </div>
                <div className="find-do">
                  {leadId ? (
                    <>
                      <span className="chip green">{r.added && !r.existing ? "Added" : "Already a lead"}</span>
                      <Link href={`/leads/${leadId}`} className="btn-sm btn-white" target="_blank">Open lead</Link>
                      {r.added && !r.existing && (
                        <span className="muted">{r.read?.length ? `Got their ${r.read.join(", ").replace(/, ([^,]*)$/, " and $1")} from their website.` : "Write their name when you speak to them."}</span>
                      )}
                    </>
                  ) : skipped ? (
                    <>
                      <span className="chip grey">Not a fit</span>
                      <button type="button" className="linkbtn" disabled={r.busy} onClick={() => skip(p, false)}>Undo</button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="btn-sm" disabled={r.busy || p.closed === "Closed for good"} onClick={() => add(p)} aria-label={`Add ${p.name} to leads`}>
                        {r.busy ? "Wait…" : "Add to leads"}
                      </button>
                      <button type="button" className="linkbtn" disabled={r.busy} onClick={() => skip(p, true)} aria-label={`${p.name} is not a fit`}>Not a fit</button>
                    </>
                  )}
                  {r.error && <span style={{ color: "var(--red)", fontSize: 13 }}>{r.error}</span>}
                </div>
              </div>
            );
          })}
          {found.next && (
            <button type="button" className="btn-sm btn-white" style={{ marginTop: 14 }} disabled={busy !== ""} onClick={() => search(found.what, found.where, found.next)}>
              {busy === "more" ? "Loading…" : "Show more"}
            </button>
          )}
        </div>
      )}
    </>
  );
}
