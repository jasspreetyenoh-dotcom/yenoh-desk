import Link from "next/link";
import { all } from "@/lib/db";
import { getPaper } from "@/lib/papers/service";
import { firstPassword, requireManager } from "@/lib/auth";
import { mailIsSetUp } from "@/lib/emails";
import { today } from "@/lib/time";
import { createMember } from "@/app/actions";
import { PageHead, TodayChip } from "@/components/ui";

export const metadata = { title: "Team · Yenoh Desk" };

const ERRORS = {
  details: "Enter a name and a valid email.",
  password: "The first password must be 8 characters or more, without spaces.",
  email: "Someone already uses that email.",
};
const ROLE = { owner: "Owner", lead: "Lead", member: "Member" };

export default async function TeamPage({ searchParams }) {
  const me = await requireManager();
  const { error, added, mail, offer: offerId } = await searchParams;
  const t = today();
  const people = await all(
    `SELECT u.*, a.status, a.in_time, a.out_time,
       (SELECT COUNT(*) FROM tasks k WHERE k.assignee_id = u.id AND k.status != 'done') AS open,
       (SELECT COUNT(*) FROM tasks k WHERE k.assignee_id = u.id AND k.status != 'done' AND k.due < ?) AS overdue
     FROM users u LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ?
     ORDER BY u.active DESC, u.name`,
    t, t
  );
  const isOwner = me.role === "owner";
  const fresh = isOwner && added ? people.find((p) => p.id === Number(added)) : null;
  const canMail = mailIsSetUp();
  // Coming from an accepted offer letter: what is in it is filled in below.
  const letter = isOwner && Number(offerId) ? await getPaper(Number(offerId)) : null;
  const offer = letter?.kind === "offer" && letter.status === "accepted" && !letter.is_test && !letter.user_id ? letter : null;

  return (
    <>
      <PageHead title="The" mark="team" sub="Who is working, how, and how much they have on their plate." />
      {fresh && mail !== "no" && (
        <div className="msg ok">{fresh.name} is added. Their login and first password were sent to {fresh.email}. Wrong address? <Link href={`/team/${fresh.id}`} style={{ textDecoration: "underline" }}>Open their page</Link> and untick Active right away.</div>
      )}
      {fresh && mail === "no" && (
        <div className="msg err">{fresh.name} is added, but no email went out. <Link href={`/team/${fresh.id}`} style={{ textDecoration: "underline" }}>Open their page</Link>, set a new password there and give it to them yourself.</div>
      )}
      {ERRORS[error] && <div className="msg err">{ERRORS[error]}</div>}

      <div className="stack">
        <div className="card scroll">
          <table>
            <thead>
              <tr>
                <th>Name</th><th>Job</th><th>Access</th><th>Type</th><th>Works from</th><th>Today</th><th>Open</th><th>Overdue</th>
                {isOwner && <th></th>}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id} style={p.active ? undefined : { opacity: 0.5 }}>
                  <td><b>{p.name}</b><br /><span className="muted">{p.email}</span>{p.active && p.must_change ? <><br /><span className="chip">Has not logged in yet</span></> : null}</td>
                  <td>{p.job_title || "–"}</td>
                  <td>{ROLE[p.role]}</td>
                  <td>{p.role === "owner" ? "–" : p.emp_type}</td>
                  <td>{p.role === "owner" ? "–" : p.work_mode}</td>
                  <td>
                    {!p.active ? <span className="chip grey">Deactivated</span> : p.role === "owner" ? "–" : <TodayChip att={p} />}
                  </td>
                  <td>{p.open}</td>
                  <td>{p.overdue ? <span className="chip red">{p.overdue}</span> : 0}</td>
                  {isOwner && <td><Link href={`/team/${p.id}`} className="btn-sm btn-white">Edit</Link></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {isOwner && (
          <div className="card" id="add" style={{ maxWidth: 720 }}>
            <h2>Add a team member</h2>
            {offer && <div className="msg">Filled in from the offer letter {offer.number}. Check it, above all the email address.</div>}
            <form action={createMember} key={offer?.id}>
              {offer && <input type="hidden" name="offer_id" value={offer.id} />}
              <div className="grid2">
                <div className="fld">
                  <label htmlFor="name">Name</label>
                  <input id="name" name="name" type="text" required maxLength={80} defaultValue={offer?.data.name.slice(0, 80)} />
                </div>
                <div className="fld">
                  <label htmlFor="job_title">Job</label>
                  <input id="job_title" name="job_title" type="text" maxLength={80} placeholder="e.g. Video Editor" defaultValue={offer?.data.role} />
                </div>
                <div className="fld">
                  <label htmlFor="email">Email (used to log in)</label>
                  <input id="email" name="email" type="email" required autoComplete="off" defaultValue={offer?.data.email} />
                </div>
                <div className="fld">
                  <label htmlFor="password">First password (keep this one or type your own)</label>
                  <input id="password" name="password" type="text" required minLength={8} pattern="\S+" title="No spaces" autoComplete="off" defaultValue={firstPassword()} />
                </div>
                <div className="fld">
                  <label htmlFor="emp_type">Type</label>
                  <select id="emp_type" name="emp_type" defaultValue={offer?.data.emp_type}>
                    <option>Full-time</option><option>Part-time</option><option>Intern</option>
                  </select>
                </div>
                <div className="fld">
                  <label htmlFor="work_mode">Works from</label>
                  <select id="work_mode" name="work_mode" defaultValue={offer?.data.work_mode}>
                    <option value="Onsite">Onsite</option><option value="WFH">Home (WFH)</option>
                  </select>
                </div>
                <div className="fld">
                  <label htmlFor="role">Access</label>
                  <select id="role" name="role">
                    <option value="member">Member: sees only their own tasks</option>
                    <option value="lead">Lead: assigns and reviews work</option>
                  </select>
                </div>
              </div>
              <p className="muted" style={{ marginBottom: 14 }}>
                {canMail ? "Desk emails them this password and a login button. At the first login they choose their own password." : "Email is not set up, so give them this password yourself. At the first login they choose their own password."}
              </p>
              <button className="btn">{canMail ? "Add and send email" : "Add member"}</button>
            </form>
          </div>
        )}
        {isOwner && <p className="muted">Made some of these only to try Desk? <Link href="/clean-up" className="linkbtn">Clean up tests</Link></p>}
      </div>
    </>
  );
}
