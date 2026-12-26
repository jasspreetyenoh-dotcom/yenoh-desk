import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { canPapers, requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { clientFor, notesOf, teamFor } from "@/lib/clients";
import { phoneIn } from "@/lib/phone";
import { rupees } from "@/lib/payMath";
import { CLIENT_KINDS } from "@/lib/papers/kinds";
import { listPapers } from "@/lib/papers/service";
import { NewPaper, PaperTable } from "@/components/papers";
import { TASK_ORDER, TASK_SELECT, dayNow, worksOn, services } from "@/lib/queries";
import { describeRule } from "@/lib/recurring";
import { when } from "@/lib/samples-ui";
import { fmtDate, today } from "@/lib/time";
import { updateClient } from "@/app/actions";
import { addClientNote, removeClientNote } from "@/app/work-actions";
import { PageHead, Hidden, DueChip, PriorityChip, Typed } from "@/components/ui";
import { atNow, stepNow, stepsOf } from "@/lib/jobRules";
import ClientLinks from "@/components/ClientLinks";
import ConfirmButton from "@/components/ConfirmButton";
import "@/components/work.css";

export const metadata = { title: "Client · Yenoh Desk" };

const SHOW = 12; // open tasks on this page; the rest is one click away on the board

const TaskRow = ({ task, mine }) => (
  <div className="row">
    <div className="lead-wrap">
      <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
      <div className="muted">
        {[task.service, mine && stepNow(stepsOf(task))?.person === task.assignee_id ? "with you now" : atNow(task), task.comments > 0 && `${task.comments} ${task.comments === 1 ? "comment" : "comments"}`].filter(Boolean).join(" · ")}
      </div>
    </div>
    <span className="chips end"><PriorityChip task={task} /><DueChip task={task} /></span>
  </div>
);

const Samples = ({ samples }) =>
  samples.length > 0 && (
    <div className="card">
      <h2>Website samples</h2>
      {samples.map((s) => <div className="row" key={s.id}><Link href={`/samples/${s.id}`} className="t">{s.title || s.slug}</Link></div>)}
    </div>
  );

const samplesOf = (user, clientId) =>
  can(user, "samples") ? all("SELECT id, title, slug FROM samples WHERE client_id = ? AND archived = 0 ORDER BY id DESC", clientId) : [];
const boughtBy = (clientId) =>
  all("SELECT s.id, s.name FROM client_services cs JOIN services s ON s.id = cs.service_id WHERE cs.client_id = ? ORDER BY s.sort", clientId);

// For someone who works for this client: what they need for the work, and nothing about contacts or money.
async function ForMyWork({ user, client, error }) {
  const [bought, tasks, samples] = await Promise.all([
    boughtBy(client.id),
    all(`${TASK_SELECT} WHERE t.client_id = ?1 AND ${worksOn("t", "?2")} AND t.status != 'done' ORDER BY ${TASK_ORDER}`, client.id, user.id),
    samplesOf(user, client.id),
  ]);
  return (
    <>
      <PageHead title="Client:" mark={client.name} sub={<Link href="/clients">← My clients</Link>} />
      <div className="cols2">
        <ClientLinks client={client} user={user} error={error === "link"} />
        <div className="stack">
          <div className="card">
            <h2>Your tasks here</h2>
            {tasks.length === 0 && <div className="empty">Nothing open right now.</div>}
            {tasks.map((task) => <TaskRow key={task.id} task={task} mine />)}
          </div>
          {bought.length > 0 && <div className="card"><h2>What they get from Yenoh</h2><div className="chips">{bought.map((b) => <span className="chip soft" key={b.id}>{b.name}</span>)}</div></div>}
          <Samples samples={samples} />
        </div>
      </div>
    </>
  );
}

function EditClient({ client: c, bought, open }) {
  const has = new Set(bought.map((b) => b.id));
  return (
    <div className="card" id="edit">
      <details open={open}>
        <summary className="fold">Edit details</summary>
        <form action={updateClient} style={{ marginTop: 14 }}>
          <Hidden id={c.id} />
          <div className="fld">
            <label htmlFor="name">Client name</label>
            <input id="name" name="name" type="text" required maxLength={120} defaultValue={c.name} />
          </div>
          <div className="fld">
            <label htmlFor="contact">Contact (person, phone)</label>
            <input id="contact" name="contact" type="text" maxLength={200} defaultValue={c.contact} placeholder="e.g. Raj, 98765 43210" />
          </div>
          <div className="fld">
            <label htmlFor="email">Email (optional, used when Desk emails them)</label>
            <input id="email" name="email" type="email" maxLength={254} defaultValue={c.email} />
          </div>
          <span className="lbl">Services they have bought</span>
          <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
            {c.services.map((s) => (
              <label key={s.id}><input type="checkbox" name="services" value={s.id} defaultChecked={has.has(s.id)} /> {s.name}</label>
            ))}
          </div>
          <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
            <label><input type="checkbox" name="active" defaultChecked={!!c.active} /> Active client (untick when they stop working with Yenoh)</label>
          </div>
          <button className="btn-sm">Save changes</button>
        </form>
      </details>
    </div>
  );
}

export default async function ClientPage({ params, searchParams }) {
  const me = await requireCan("myclients");
  const { id } = await params;
  const c = await clientFor(me, Number(id) || 0);
  if (!c) notFound();
  const { error, added, saved } = await searchParams;
  if (!can(me, "clients")) return <ForMyWork user={me} client={c} error={error} />;

  const seesAll = can(me, "tasks"), t = today();
  // Someone without "All tasks", like Sales, sees the tasks they asked for or do themselves, and how many there are in all.
  const mine = seesAll ? "" : `AND (t.created_by = ${me.id} OR ${worksOn("t", me.id)})`;
  const [svc, bought, count, open, finished, team, repeating, notes, samples, papers] = await Promise.all([
    services(),
    boughtBy(c.id),
    get(
      `SELECT COUNT(*) FILTER (WHERE status != 'done') AS open, COUNT(*) FILTER (WHERE status != 'done' AND ${dayNow("tasks")} < ?2) AS overdue,
         COUNT(*) FILTER (WHERE status = 'review') AS review, COUNT(*) FILTER (WHERE status = 'done' AND done_at >= ?3) AS done
       FROM tasks WHERE client_id = ?1`,
      c.id, t, `${t.slice(0, 7)}-01`
    ),
    all(`${TASK_SELECT} WHERE t.client_id = ? AND t.status != 'done' ${mine} ORDER BY ${TASK_ORDER} LIMIT ${SHOW}`, c.id),
    all(`${TASK_SELECT} WHERE t.client_id = ? AND t.status = 'done' ${mine} ORDER BY t.done_at DESC, t.id DESC LIMIT 5`, c.id),
    teamFor(c.id),
    seesAll ? all("SELECT r.*, u.name AS person FROM recurring r JOIN users u ON u.id = r.assignee_id WHERE r.client_id = ? AND r.active = 1 ORDER BY r.title", c.id) : [],
    notesOf(c.id),
    samplesOf(me, c.id),
    canPapers(me) ? listPapers(CLIENT_KINDS, "AND p.client_id = ?", c.id) : null,
  ]);
  const owed = (papers ?? []).filter((p) => p.kind === "invoice" && p.status === "sent" && !p.is_test).reduce((n, p) => n + Math.max(0, p.total - p.paid), 0);
  const phone = phoneIn(c.contact);
  const hidden = count.open - open.length;

  return (
    <>
      <PageHead title="Client:" mark={c.name} sub={<Link href="/clients">← All clients</Link>}>
        <div className="acts">
          {!c.active && <span className="chip grey">Inactive</span>}
          {can(me, "ask") && !!c.active && <Link href={`/tasks/new?client=${c.id}&from=client`} className="btn">{seesAll ? "+ New work" : "+ Ask for work"}</Link>}
        </div>
      </PageHead>
      {added && <div className="msg ok">{c.name} is added{Number(added) > 1 ? `, with ${Number(added) - 1} first ${Number(added) === 2 ? "task" : "tasks"}. The team was told.` : "."}</div>}
      {saved && <div className="msg ok">Saved.</div>}
      {error === "email" && <div className="msg err">That email address is not right. Nothing was saved.</div>}

      <div className="stats client-stats">
        <div className="stat"><b>{count.open}</b><span>Open tasks</span></div>
        <div className={"stat" + (count.overdue ? " bad" : "")}><b>{count.overdue}</b><span>Overdue</span></div>
        <div className="stat"><b>{count.done}</b><span>Finished this month</span></div>
        {papers ? <div className="stat"><b>{rupees(owed)}</b><span>Still to collect</span></div> : <div className="stat"><b>{count.review}</b><span>To check</span></div>}
      </div>

      <div className="cols2 client-cols">
        <div className="stack">
          <div className="card" id="tasks">
            <h2>Tasks</h2>
            {open.length === 0 && <div className="empty">{count.open ? "None that you asked for." : "Nothing open right now."}</div>}
            {open.map((task) => <TaskRow key={task.id} task={task} />)}
            {hidden > 0 && (
              <p className="muted" style={{ marginTop: 10 }}>
                {seesAll ? <Link href={`/tasks?client=${c.id}`} className="linkbtn">See all {count.open} open tasks</Link> : `The team has ${hidden} more open ${hidden === 1 ? "task" : "tasks"} for this client.`}
              </p>
            )}
            {repeating.length > 0 && (
              <div className="also">
                <span className="lbl">Repeats by itself</span>
                {repeating.map((r) => <div key={r.id}><Link href="/recurring" className="t">{r.title}</Link> <span className="muted">{describeRule(r)} · {r.person}</span></div>)}
              </div>
            )}
            {finished.length > 0 && (
              <details className="also">
                <summary className="fold">Finished lately</summary>
                {finished.map((task) => (
                  <div className="row" key={task.id}>
                    <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
                    <span className="muted">{task.assignee} · {fmtDate(task.done_at)}</span>
                  </div>
                ))}
              </details>
            )}
          </div>

          {papers && (
            <div className="card" id="papers">
              <h2>Proposals, agreements &amp; invoices</h2>
              {papers.length > 0 ? <PaperTable rows={papers} client={false} /> : <p className="empty">Nothing yet.</p>}
              <div style={{ marginTop: 14 }}><NewPaper kinds={CLIENT_KINDS} who={`client:${c.id}`} /></div>
            </div>
          )}

          <div className="card" id="notes">
            <h2>Notes</h2>
            <form action={addClientNote} key={notes[0]?.id ?? 0}>
              <input type="hidden" name="client_id" value={c.id} />
              <div className="fld">
                <label htmlFor="body" className="sr">New note</label>
                <textarea id="body" name="body" required maxLength={2000} placeholder="e.g. Call after 5 pm. Likes short captions, no red." />
              </div>
              <div className="acts"><button className="btn-sm btn-white">Add note</button><span className="muted">Only people who see all clients can read these.</span></div>
            </form>
            {notes.length > 0 && (
              <div className="also">
                {notes.map((n) => (
                  <div className="note-item" key={n.id}>
                    <div className="meta"><b>{n.who ?? "Someone who left"}</b><span>{when(n.at)}</span>
                      {(n.user_id === me.id || me.role === "owner") && (
                        <form action={removeClientNote}><Hidden id={n.id} /><ConfirmButton className="linkbtn" message="Delete this note for good?">Delete</ConfirmButton></form>
                      )}
                    </div>
                    <p><Typed text={n.body} /></p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="stack">
          <div className="card" id="contact">
            <h2>Contact</h2>
            <div className="lead-wrap" style={{ marginBottom: 12 }}>
              {c.contact && <div><b>{c.contact}</b></div>}
              {c.email && !c.contact.includes(c.email) && <div>{c.email}</div>}
              {!phone && <div className="muted">{c.contact || c.email ? "No phone number yet." : "No contact yet."} Add one under Edit details, then you can call and WhatsApp from here.</div>}
            </div>
            <div className="acts">
              {phone && <a className="btn-sm" href={`https://wa.me/${phone}?text=${encodeURIComponent("Hi, this is Yenoh.")}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
              {phone && <a className="btn-sm btn-white" href={`tel:+${phone}`}>Call</a>}
              {c.email && <a className="btn-sm btn-white" href={`mailto:${encodeURIComponent(c.email).replace("%40", "@")}`}>Email</a>}
            </div>
            <div className="also">
              <span className="lbl">Services they have bought</span>
              <div className="chips">
                {bought.length === 0 && <span className="muted">None ticked yet.</span>}
                {bought.map((b) => <span className="chip soft" key={b.id}>{b.name}</span>)}
              </div>
            </div>
          </div>

          <ClientLinks client={c} user={me} error={error === "link"} />

          <div className="card" id="team">
            <h2>Who works on it</h2>
            {team.length === 0 && <div className="empty">Nobody yet. Give someone a task and they show up here.</div>}
            {team.map((p) => (
              <div className="row" key={p.id}>
                <div><span className="t">{p.name}</span>{p.job_title && <div className="muted">{p.job_title}</div>}</div>
                <span className="muted">{p.open ? `${p.open} open` : p.repeating ? "Repeating work" : "Nothing open"}</span>
              </div>
            ))}
          </div>

          <Samples samples={samples} />
          <EditClient client={{ ...c, services: svc }} bought={bought} open={error === "email"} key={`${c.name}|${c.contact}|${c.email}|${c.active}|${bought.map((b) => b.id)}`} />
        </div>
      </div>
    </>
  );
}
