import Link from "next/link";
import { today, fmtDate } from "@/lib/time";
import { METHODS, rupees } from "@/lib/payMath";
import { MAX_ITEMS, NEXT, PAPERS, fieldsOf, paperPath, paperTitle, standing } from "@/lib/papers/kinds";
import { newPaper } from "@/app/paper-actions";
import "./papers.css";

// One row of tabs over everything in Documents. Each person sees only what they may open.
export function PaperTabs({ on, user }) {
  const owner = user.role === "owner", papers = owner || (user.role === "lead" && user.paper_access), docs = owner || (user.role === "lead" && user.doc_access);
  const tabs = [
    papers && ["/papers", "Proposals, agreements & invoices"], owner && ["/offers", "Offer letters"], docs && ["/documents", "Certificates"], owner && ["/papers/business", "Business details"],
  ].filter(Boolean);
  return tabs.length > 1 ? <nav className="doc-tabs" aria-label="Documents">{tabs.map(([href, label]) => <Link key={href} href={href} className={on === href ? "on" : ""}>{label}</Link>)}</nav> : null;
}

export function PaperChip({ p }) {
  const [tone, words] = standing(p, today());
  return <span className="chips" style={{ display: "inline-flex" }}><span className={`chip ${tone}`}>{words}</span>{p.is_test ? <span className="chip grey">Test</span> : null}</span>;
}

export const priceOf = (p) => (p.kind === "invoice" ? p.total : p.kind === "offer" ? p.data.salary : p.data.fee) || 0;

export function PaperTable({ rows, client = true }) {
  return (
    <div className="scroll">
      <table>
        <thead><tr><th>Paper</th>{client && <th>For</th>}<th>Amount</th><th>Where it stands</th><th>Date</th></tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td><Link href={paperPath(p)} style={{ textDecoration: "underline" }}><b>{paperTitle(p.kind, p.data)}</b></Link><div className="muted">{p.number || "No number yet"}</div></td>
              {client && <td>{p.name || "–"}{p.client && p.client !== p.name && <div className="muted">{p.client}</div>}</td>}
              <td>{priceOf(p) ? rupees(priceOf(p)) : "–"}{p.kind === "invoice" && p.paid > 0 && p.paid < p.total && <div className="muted">{rupees(p.total - p.paid)} left</div>}</td>
              <td><PaperChip p={p} /></td>
              <td>{p.data.date ? fmtDate(p.data.date) : "–"}{p.kind === "invoice" && p.due && p.status === "sent" && p.paid < p.total && <div className="muted">Pay by {fmtDate(p.due)}</div>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Starts a paper for a client, a lead or someone new. With `who` it is already decided ("client:4").
export function NewPaper({ kinds, clients = [], leads = [], who }) {
  if (who)
    return (
      <div className="acts">
        {kinds.map((k) => (
          <form action={newPaper} key={k}><input type="hidden" name="kind" value={k} /><input type="hidden" name="for" value={who} /><button className="btn-sm btn-white">New {PAPERS[k].title.toLowerCase()}</button></form>
        ))}
      </div>
    );
  const offer = kinds[0] === "offer";
  return (
    <form action={newPaper}>
      <div className="paper-new">
        {offer ? <input type="hidden" name="kind" value="offer" /> : (
          <>
            <div className="fld"><label htmlFor="np-kind">What</label><select id="np-kind" name="kind">{kinds.map((k) => <option key={k} value={k}>{PAPERS[k].title}</option>)}</select></div>
            <div className="fld">
              <label htmlFor="np-for">For</label>
              <select id="np-for" name="for">
                <option value="">Someone new (write the name)</option>
                {clients.length > 0 && <optgroup label="Clients">{clients.map((c) => <option key={c.id} value={`client:${c.id}`}>{c.name}</option>)}</optgroup>}
                {leads.length > 0 && <optgroup label="Leads">{leads.map((l) => <option key={l.id} value={`lead:${l.id}`}>{l.name}</option>)}</optgroup>}
              </select>
            </div>
          </>
        )}
        <div className="fld"><label htmlFor="np-name">{offer ? "Full name" : "Name, if someone new"}</label><input id="np-name" name="name" type="text" maxLength={120} required={offer} autoComplete="off" /></div>
      </div>
      <div className="checks" style={{ gridTemplateColumns: "1fr" }}><label><input type="checkbox" name="is_test" /> Only a test (no real number, can be deleted later)</label></div>
      <button className="btn-sm">Start</button>
    </form>
  );
}

// The papers that belong together, from first to last.
export function Chain({ rows, here }) {
  const list = rows.filter((p) => p.id === here || p.status !== "cancelled");
  if (list.length < 2) return null;
  return (
    <ol className="paper-chain" aria-label="Linked papers">
      {list.map((p) => {
        const inside = <><b>{paperTitle(p.kind, p.data)}</b><span className="muted">{p.number || "Draft"}</span> <PaperChip p={p} /></>;
        return <li key={p.id}>{p.id === here ? <div className="here" aria-current="page">{inside}</div> : <Link href={paperPath(p)}>{inside}</Link>}</li>;
      })}
    </ol>
  );
}

function Field({ name, f, value }) {
  const id = `p-${name}`, label = <label htmlFor={id}>{f.label}{f.must && <> <span className="req">required</span></>}</label>;
  const hint = f.hint && <p className="muted">{f.hint}</p>;
  if (f.kind === "lines") return <div className="fld" style={{ gridColumn: "1 / -1" }}>{label}<textarea id={id} name={name} maxLength={f.max} defaultValue={value ?? ""} style={f.max > 800 ? { minHeight: 130 } : undefined} />{hint}</div>;
  if (f.kind === "pick") return <div className="fld">{label}<select id={id} name={name} defaultValue={value}>{Object.entries(f.options).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>;
  return (
    <div className="fld">
      {label}
      <input id={id} name={name} type={f.kind === "date" ? "date" : f.kind === "email" ? "email" : "text"} inputMode={f.kind === "rupees" ? "numeric" : undefined} maxLength={f.max} autoComplete="off"
        defaultValue={f.kind === "rupees" ? value || "" : value ?? ""} placeholder={f.kind === "rupees" ? "e.g. 10000" : undefined} />
      {hint}
    </div>
  );
}

function Items({ items = [] }) {
  const line = (i) => (
    <div className="paper-item" key={i}>
      <input type="text" name={`item_title_${i}`} aria-label={`Line ${i + 1}: what`} placeholder="What" maxLength={120} defaultValue={items[i]?.title} />
      <input type="text" name={`item_detail_${i}`} aria-label={`Line ${i + 1}: details`} placeholder="Details (optional)" maxLength={200} defaultValue={items[i]?.detail} />
      <input type="text" name={`item_qty_${i}`} aria-label={`Line ${i + 1}: how many`} placeholder="e.g. 1 month" maxLength={30} defaultValue={items[i]?.qty} />
      <input type="text" name={`item_amount_${i}`} aria-label={`Line ${i + 1}: amount in rupees`} placeholder="₹" inputMode="numeric" defaultValue={items[i]?.amount || ""} />
    </div>
  );
  const shown = Math.min(MAX_ITEMS, Math.max(3, items.length + 1)), rows = Array.from({ length: MAX_ITEMS }, (_, i) => i);
  return (
    <div className="paper-group">
      <h3>What it is for</h3>
      <div className="paper-items">{rows.slice(0, shown).map(line)}</div>
      {shown < MAX_ITEMS && <details><summary className="linkbtn" style={{ display: "inline-block", marginBottom: 10 }}>More lines</summary><div className="paper-items">{rows.slice(shown).map(line)}</div></details>}
    </div>
  );
}

export function PaperFields({ kind, data }) {
  return PAPERS[kind].groups.map(([title, fields], i) => {
    const inside = (
      <>
        {Object.values(fields).some((f) => f.tokens) && <p className="muted" style={{ marginBottom: 10 }}>Words in {"{{ }}"} are filled in for you from the boxes above. Empty a box to leave that part out.</p>}
        <div className="grid2">{Object.entries(fields).map(([k, f]) => <Field key={k} name={k} f={f} value={data[k]} />)}</div>
      </>
    );
    return (
      <div key={title}>
        {kind === "offer" && i === 3 ? <details className="paper-group"><summary>{title}</summary>{inside}</details> : <div className="paper-group"><h3>{title}</h3>{inside}</div>}
        {kind === "invoice" && i === 1 && <Items items={data.items} />}
      </div>
    );
  });
}

export const Pages = ({ n, src }) => (
  <div className="paper-pages">{Array.from({ length: n }, (_, i) => <img key={i} src={src(i + 1)} alt={`Page ${i + 1} of ${n}`} loading={i ? "lazy" : undefined} width={1270} height={1795} />)}</div>
);

export { METHODS, NEXT, fieldsOf };
