"use client";

import { useState } from "react";
import { leaveCut, readDays, readRupees, rupees, totalOf } from "@/lib/payMath";

// The boxes for leave, bonus and cuts, with the total worked out while typing.
// The server works everything out again when the form is sent, with the same rules.
//   monthly: the full monthly pay (leave is a 30th of it per day). work: list of finished work to tick instead.
export default function PayExtras({ base: monthBase = 0, monthly = 0, work = null, start = {}, button }) {
  const [v, setV] = useState({
    leave_days: start.leave_days || "", bonus: start.bonus || "", bonus_note: start.bonus_note || "",
    cut: start.cut || "", cut_note: start.cut_note || "", tax: start.tax || "",
  });
  const [off, setOff] = useState([]);
  const put = (k) => (e) => setV({ ...v, [k]: e.target.value });

  const base = work ? work.filter((w) => !off.includes(w.id)).reduce((n, w) => n + w.amount, 0) : monthBase;
  const days = work ? 0 : readDays(v.leave_days);
  const [bonus, cut, tax] = [v.bonus, v.cut, v.tax].map(readRupees);
  const wrong = [days, bonus, cut, tax].includes(null);
  const lost = wrong ? 0 : leaveCut(monthly, days, base);
  const total = wrong ? null : totalOf({ base, leave_cut: lost, bonus, cut, tax });
  const ok = total !== null && (work ? total > 0 : total >= 0);

  return (
    <>
      {work && (
        <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
          {work.map((w) => (
            <label key={w.id}>
              <input
                type="checkbox" name="work" value={w.id} checked={!off.includes(w.id)}
                onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== w.id) : [...off, w.id])}
              />
              <span><b>{w.title}</b><br /><span className="muted">{w.line}</span></span>
            </label>
          ))}
        </div>
      )}
      {!work && (
        <div className="fld">
          <label htmlFor="leave_days">Unpaid leave days (0.5 is half a day)</label>
          <input id="leave_days" name="leave_days" type="text" inputMode="decimal" maxLength={4} value={v.leave_days} onChange={put("leave_days")} placeholder="0" />
        </div>
      )}
      <div className="grid2">
        <div className="fld">
          <label htmlFor="bonus">Add (bonus, travel) ₹</label>
          <input id="bonus" name="bonus" type="text" inputMode="numeric" maxLength={12} value={v.bonus} onChange={put("bonus")} placeholder="0" />
        </div>
        <div className="fld">
          <label htmlFor="bonus_note">What for</label>
          <input id="bonus_note" name="bonus_note" type="text" maxLength={80} value={v.bonus_note} onChange={put("bonus_note")} placeholder="Bonus" />
        </div>
        <div className="fld">
          <label htmlFor="cut">Take off (advance given) ₹</label>
          <input id="cut" name="cut" type="text" inputMode="numeric" maxLength={12} value={v.cut} onChange={put("cut")} placeholder="0" />
        </div>
        <div className="fld">
          <label htmlFor="cut_note">What for</label>
          <input id="cut_note" name="cut_note" type="text" maxLength={80} value={v.cut_note} onChange={put("cut_note")} placeholder="Advance" />
        </div>
      </div>
      <div className="fld">
        <label htmlFor="tax">Tax to cut ₹ (only if your CA said so)</label>
        <input id="tax" name="tax" type="text" inputMode="numeric" maxLength={12} value={v.tax} onChange={put("tax")} placeholder="0" />
      </div>
      <p className="pay-total" aria-live="polite">
        {wrong ? "Use whole rupees, and days like 1 or 0.5." : total < 0 ? "The cuts are more than the pay." : (
          <>To pay <b>{rupees(total)}</b>{lost > 0 && <span className="muted"> ({rupees(lost)} cut for leave)</span>}</>
        )}
      </p>
      <button className="btn" disabled={!ok}>{button}{ok ? ` ${rupees(total)}` : ""}</button>
    </>
  );
}
