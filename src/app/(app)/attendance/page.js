import Link from "next/link";
import { all } from "@/lib/db";
import { requireManager } from "@/lib/auth";
import { today, addDays, weekday, fmtDate, isDate } from "@/lib/time";
import { markAttendance } from "@/app/actions";
import { PageHead } from "@/components/ui";
import { PHOTO_KEEP_DAYS } from "@/lib/photos";

export const metadata = { title: "Attendance · Yenoh Desk" };

// Hours between two "HH:MM" times, e.g. "8h 12m".
function worked(inTime, outTime) {
  if (!inTime || !outTime) return "";
  const [a, b] = [inTime, outTime].map((x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)));
  return b > a ? `${Math.floor((b - a) / 60)}h ${(b - a) % 60}m` : "";
}

function Selfie({ photoId, exists, flag, time, who, kind }) {
  if (!time) return <span className="muted">—</span>;
  return (
    <span className="selfie-cell">
      {exists ? (
        <a href={`/api/attendance/photo/${photoId}`} target="_blank" rel="noopener noreferrer" title="Open the full photo">
          <img src={`/api/attendance/photo/${photoId}`} alt={`${who}'s ${kind} selfie at ${time}`} width="56" height="56" loading="lazy" className="selfie-thumb" />
        </a>
      ) : flag === "no-camera" ? (
        <span className="chip red">No photo</span>
      ) : (
        <span className="chip grey">Photo deleted</span>
      )}
      <b>{time}</b>
    </span>
  );
}

export default async function AttendancePage({ searchParams }) {
  await requireManager();
  const sp = await searchParams;
  const t = today();
  const end = isDate(sp.end || "") && sp.end <= t ? sp.end : t;
  const days = Array.from({ length: 7 }, (_, i) => addDays(end, i - 6));
  // The day whose selfies are shown below the grid (click a box in the grid to change it).
  const day = isDate(sp.day || "") && sp.day <= t ? sp.day : t;

  const members = await all("SELECT * FROM users WHERE active = 1 AND role != 'owner' ORDER BY name");
  const rows = await all("SELECT * FROM attendance WHERE date BETWEEN ? AND ?", days[0], end);
  const byKey = new Map(rows.map((r) => [r.user_id + "|" + r.date, r]));
  const dayRows = await all(
    `SELECT a.user_id, a.status, a.in_time, a.out_time, a.in_photo_id, a.out_photo_id, a.in_flag, a.out_flag,
       (SELECT 1 FROM attendance_photos p WHERE p.id = a.in_photo_id) AS in_has,
       (SELECT 1 FROM attendance_photos p WHERE p.id = a.out_photo_id) AS out_has
     FROM attendance a WHERE a.date = ?`,
    day
  );
  const dayBy = new Map(dayRows.map((r) => [r.user_id, r]));

  // One cell: P present, L leave, A absent, – weekly off (Sunday), blank before they joined.
  function cell(m, d) {
    const a = byKey.get(m.id + "|" + d);
    if (a?.status === "leave") return { k: "L", tip: "On leave" };
    if (a?.status === "present") {
      const tip = a.in_time ? `In ${a.in_time}${a.out_time ? ", out " + a.out_time : ""}` : "Marked present";
      return { k: "P", tip };
    }
    if (d < m.created_at) return { k: "N", tip: "Not joined yet", text: "" };
    if (weekday(d) === 0) return { k: "O", tip: "Weekly off", text: "–" };
    if (d === t) return { k: "O", tip: "Not checked in yet", text: "?" };
    return { k: "A", tip: "Absent" };
  }

  return (
    <>
      <PageHead title="Team" mark="attendance" sub="P = present, L = leave, A = absent. Hover a box to see check-in times." />

      <div className="bar">
        <Link href={`/attendance?end=${addDays(end, -7)}`} className="btn-sm btn-white">← Earlier</Link>
        <b>{fmtDate(days[0])} to {fmtDate(end)}</b>
        {end < t && <Link href={`/attendance?end=${addDays(end, 7) > t ? t : addDays(end, 7)}`} className="btn-sm btn-white">Later →</Link>}
      </div>

      <div className="stack">
        <div className="card scroll">
          {members.length === 0 ? (
            <div className="empty">No team members yet.</div>
          ) : (
            <table className="att">
              <thead>
                <tr>
                  <th>Member</th>
                  {days.map((d) => (
                    <th key={d}>{fmtDate(d, { weekday: "short" })}<br />{fmtDate(d, { day: "numeric" })}</th>
                  ))}
                  <th>Present</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const cells = days.map((d) => cell(m, d));
                  const present = cells.filter((c) => c.k === "P").length;
                  const working = cells.filter((c) => c.k === "P" || c.k === "A" || c.k === "L").length;
                  return (
                    <tr key={m.id}>
                      <td><b>{m.name}</b><br /><span className="muted">{m.emp_type} · {m.work_mode}</span></td>
                      {cells.map((c, i) => (
                        <td key={days[i]}>
                          <Link href={`/attendance?end=${end}&day=${days[i]}#photos`} aria-label={`${m.name}, ${fmtDate(days[i])}: ${c.tip}. Show photos for this day`}>
                            <span className={"dot " + c.k + (days[i] === day ? " picked" : "")} title={c.tip}>{c.text ?? c.k}</span>
                          </Link>
                        </td>
                      ))}
                      <td><b>{present}/{working}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {members.length > 0 && (
          <div className="card scroll" id="photos">
            <h2>Check-in photos · {fmtDate(day, { weekday: "long", day: "numeric", month: "long" })}</h2>
            <p className="muted" style={{ marginBottom: 12 }}>
              Click a box in the grid above to see another day. Click a photo to open it larger. Photos are deleted after {PHOTO_KEEP_DAYS} days.
            </p>
            <table>
              <thead>
                <tr><th>Member</th><th>Check-in</th><th>Check-out</th><th>Worked</th></tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const r = dayBy.get(m.id);
                  return (
                    <tr key={m.id}>
                      <td><b>{m.name}</b><br /><span className="muted">{m.work_mode === "WFH" ? "Home" : "Onsite"}</span></td>
                      <td>
                        {r?.status === "leave" ? <span className="chip yellow">On leave</span> : (
                          <Selfie photoId={r?.in_photo_id} exists={!!r?.in_has} flag={r?.in_flag} time={r?.in_time} who={m.name} kind="check-in" />
                        )}
                      </td>
                      <td>
                        <Selfie photoId={r?.out_photo_id} exists={!!r?.out_has} flag={r?.out_flag} time={r?.out_time} who={m.name} kind="check-out" />
                      </td>
                      <td>{worked(r?.in_time, r?.out_time) || <span className="muted">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {members.length > 0 && (
          <div className="card" style={{ maxWidth: 720 }}>
            <h2>Correct a day</h2>
            <p className="muted" style={{ marginBottom: 12 }}>Use this for approved leave, or when someone forgot to check in.</p>
            <form action={markAttendance} className="bar" style={{ marginBottom: 0 }}>
              <select name="user_id" aria-label="Team member" required>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input type="date" name="date" aria-label="Date" required defaultValue={t} max={t} />
              <select name="value" aria-label="Mark as">
                <option value="leave">On leave</option>
                <option value="present">Present</option>
                <option value="absent">Absent</option>
              </select>
              <button className="btn-sm">Save</button>
            </form>
          </div>
        )}
      </div>
    </>
  );
}
