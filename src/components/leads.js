// Pieces shared by the Leads pages.
import Link from "next/link";
import { today, diffDays, fmtDate } from "@/lib/time";
import { SOURCES } from "@/lib/leads";

export function FollowChip({ lead }) {
  if (!lead.follow_up) return null;
  const d = diffDays(lead.follow_up, today());
  if (d < 0) return <span className="chip red">Follow-up late {-d} {d === -1 ? "day" : "days"}</span>;
  if (d === 0) return <span className="chip yellow">Follow up today</span>;
  if (d === 1) return <span className="chip soft">Follow up tomorrow</span>;
  return <span className="chip">Follow up {fmtDate(lead.follow_up)}</span>;
}

// The fields used by both "New lead" and "Edit".
export function LeadFields({ lead = {}, services, has = new Set(), people, me }) {
  return (
    <>
      <div className="grid2">
        <div className="fld">
          <label htmlFor="name">Business or person</label>
          <input id="name" name="name" type="text" required maxLength={160} defaultValue={lead.name} placeholder="e.g. Sharma Sweets" />
        </div>
        <div className="fld">
          <label htmlFor="person">Who to talk to (optional)</label>
          <input id="person" name="person" type="text" maxLength={120} defaultValue={lead.person} />
        </div>
        <div className="fld">
          <label htmlFor="phone">Phone or WhatsApp</label>
          <input id="phone" name="phone" type="tel" maxLength={40} defaultValue={lead.phone} />
        </div>
        <div className="fld">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" maxLength={254} defaultValue={lead.email} />
        </div>
        <div className="fld">
          <label htmlFor="city">City</label>
          <input id="city" name="city" type="text" maxLength={80} defaultValue={lead.city} />
        </div>
        <div className="fld">
          <label htmlFor="budget">Budget (optional)</label>
          <input id="budget" name="budget" type="text" maxLength={80} defaultValue={lead.budget} />
        </div>
        <div className="fld">
          <label htmlFor="source">Came from</label>
          <select id="source" name="source" defaultValue={lead.source || "WhatsApp"}>
            {SOURCES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="fld">
          <label htmlFor="assigned_to">Who handles it</label>
          <select id="assigned_to" name="assigned_to" defaultValue={lead.id ? lead.assigned_to || "" : me}>
            <option value="">Nobody yet</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>
      <span className="lbl">What they may want</span>
      <div className="checks">
        {services.map((s) => (
          <label key={s.id}>
            <input type="checkbox" name="services" value={s.id} defaultChecked={has.has(s.id)} /> {s.name}
          </label>
        ))}
      </div>
      <div className="fld">
        <label htmlFor="details">What they need</label>
        <textarea id="details" name="details" maxLength={5000} defaultValue={lead.details} placeholder="Paste their message or write what they asked for" />
      </div>
    </>
  );
}

export function LeadTabs({ on, counts }) {
  return (
    <nav className="doc-tabs" aria-label="Leads">
      {[["open", "/leads", "Open"], ["won", "/leads?show=won", "Won"], ["lost", "/leads?show=lost", "Lost"]].map(([key, href, label]) => (
        <Link key={key} href={href} className={on === key ? "on" : ""}>{label} ({counts[key]})</Link>
      ))}
    </nav>
  );
}
