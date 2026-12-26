import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { can, seesDashboard } from "@/lib/roles";
import { today, fmtDate, weekday } from "@/lib/time";
import { dashboardData } from "@/lib/dashboard";
import { atNow, askYes, linkIn, stepNow, stepsOf, todayPart } from "@/lib/jobRules";
import { finishJob } from "@/app/job-actions";
import { PageHead, DueChip, PriorityChip, TodayChip, Hidden, WhatsApp } from "@/components/ui";
import { SendBack } from "@/components/JobParts";
import { FollowChip } from "@/components/leads";

export const metadata = { title: "Dashboard · Yenoh Desk" };

const things = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

// A number at the top. It opens the page where you deal with it, and stays quiet when it is 0.
function Tile({ n, label, href, tone = "" }) {
  return (
    <Link href={href} className={`tile ${n === 0 ? "zero" : tone}`}>
      <div className="n">{n}</div>
      <div className="l">{label}</div>
    </Link>
  );
}

// One kind of thing that is waiting. It is left out when there is nothing of that kind.
function Waiting({ title, n, shown, href, children }) {
  if (!n) return null;
  return (
    <section className="wait">
      <h3>{title} <span className="chip soft">{n}</span></h3>
      {children}
      {n > shown && <p className="more"><Link href={href} className="linkbtn">See all {n}</Link></p>}
    </section>
  );
}

function Proof({ text }) {
  if (!text) return <span>No proof added</span>;
  return /^https?:\/\//i.test(text)
    ? <a href={text} target="_blank" rel="noopener noreferrer" className="linkbtn">See the work</a>
    : <span>“{text.length > 90 ? text.slice(0, 89) + "…" : text}”</span>;
}

function Finish({ task, children }) {
  return <form action={finishJob}><Hidden id={task.id} /><input type="hidden" name="at" value={stepNow(stepsOf(task)).pos} /><input type="hidden" name="back" value="/dashboard" /><button className="btn-sm">{children}</button></form>;
}

function WaitChip({ since }) {
  const hours = Math.floor((Date.now() - since) / 36e5);
  if (hours < 1) return <span className="chip">Just came</span>;
  if (hours < 24) return <span className="chip yellow">{things(hours, "hour")}</span>;
  return <span className="chip red">{things(Math.floor(hours / 24), "day")}</span>;
}

export default async function Dashboard() {
  const me = await requireUser();
  if (!seesDashboard(me)) redirect("/my-day");
  // Each part shows only for people who use it (see roles.js).
  const has = Object.fromEntries(["tasks", "ask", "leads", "inbox", "team", "clients"].map((f) => [f, can(me, f)]));
  const t = today();
  const d = await dashboardData(me, t);
  const { count } = d;
  const sunday = weekday(t) === 0;
  const came = d.team.filter((m) => m.status === "present").length;
  const busiest = Math.max(1, ...d.week.map((x) => x.n));
  const tiles = (has.tasks ? 3 : 0) + (has.leads ? (has.tasks ? 1 : 3) : 0) + (has.inbox ? 1 : 0) + (has.team ? 1 : 0);

  return (
    <>
      <PageHead
        title="Today at"
        mark="Yenoh"
        sub={`${fmtDate(t, { weekday: "long", day: "numeric", month: "long" })} · ${
          d.waiting ? `${things(d.waiting, "thing")} waiting for you` : "nothing is waiting for you"
        }`}
      >
        {has.ask && <Link href="/tasks/new" className="btn">{has.tasks ? "+ New work" : "+ Ask for work"}</Link>}
      </PageHead>

      <div className={`tiles${tiles > 4 ? " tiles-6" : ""}`}>
        {has.tasks && <Tile n={count.review} label="To check" href="/tasks#review" tone="hot" />}
        {has.tasks && <Tile n={count.overdue} label="Overdue tasks" href="/tasks?due=overdue" tone="bad" />}
        {has.tasks && <Tile n={count.today} label="Due today" href="/tasks?due=today" />}
        {has.leads && <Tile n={count.leads} label="Leads to contact" href="/leads" tone="hot" />}
        {has.inbox && <Tile n={count.mail} label="Emails to answer" href="/inbox" tone="hot" />}
        {has.leads && !has.tasks && <Tile n={d.sales.talking} label="Leads in talks" href="/leads" />}
        {has.leads && !has.tasks && <Tile n={d.sales.won} label="Won this month" href="/leads?show=won" />}
        {has.team && <Link href="/attendance" className={"tile" + (d.team.length === 0 || (sunday && !came) ? " zero" : "")}>
          <div className="n">{came}<small>/{d.team.length}</small></div>
          <div className="l">{sunday ? "In (Sunday off)" : "Team in today"}</div>
        </Link>}
      </div>

      {/* Left: what needs you. Right: how the team and the clients are doing. */}
      <div className="cols2">
        <div className="stack">
          <div className="card">
            <h2>Waiting for you</h2>
            {d.waiting === 0 && <div className="empty">All clear. Nothing needs you right now.</div>}

            <Waiting title="Work to check" n={count.review} shown={d.review.length} href="/tasks#review">
              {d.review.map((task) => (
                <div className="row review-row" key={task.id}>
                  <div>
                    <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
                    <div className="muted">{task.client} · {task.assignee} · <Proof text={task.proof} /></div>
                  </div>
                  <div className="acts">
                    <Finish task={task}>Approve</Finish>
                    <SendBack task={task} now={stepNow(stepsOf(task))} back="/dashboard" />
                  </div>
                </div>
              ))}
            </Waiting>

            <Waiting title="Clients who have not answered" n={count.slow} shown={d.slow.length} href="/tasks#client">
              {d.slow.map((task) => (
                <div className="row review-row" key={task.id}>
                  <div>
                    <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
                    <div className="muted">{task.client} · {todayPart(task, me, t).why.toLowerCase()}</div>
                  </div>
                  <div className="acts">
                    <WhatsApp text={askYes(task.title, linkIn(task.proof))}>Remind</WhatsApp>
                    <Finish task={task}>Client said yes</Finish>
                  </div>
                </div>
              ))}
            </Waiting>

            <Waiting title="Leads to contact" n={count.leads} shown={d.leads.length} href="/leads">
              {d.leads.map((l) => (
                <div className="row" key={l.id}>
                  <div>
                    <Link href={`/leads/${l.id}`} className="t">{l.name}</Link>
                    <div className="muted">From {l.source} · {l.assignee || "nobody has taken it"}</div>
                  </div>
                  {l.follow_up ? <FollowChip lead={l} /> : <span className="chip yellow">New</span>}
                </div>
              ))}
            </Waiting>

            <Waiting title="Emails to answer" n={count.mail} shown={d.mail.length} href="/inbox">
              {d.mail.map((m) => (
                <div className="row" key={m.id}>
                  <div>
                    <Link href={`/inbox/${m.id}`} className="t">{m.contact_name || m.contact_email}</Link>
                    <div className="muted">{m.subject || "(no subject)"}</div>
                  </div>
                  <WaitChip since={m.last_at} />
                </div>
              ))}
            </Waiting>

            <Waiting title="Feedback on website samples" n={count.notes} shown={d.notes.length} href="/samples">
              {d.notes.map((s) => (
                <div className="row" key={s.id}>
                  <div>
                    <Link href={`/samples/${s.id}`} className="t">{s.title || s.slug}</Link>
                    {s.client && <div className="muted">{s.client}</div>}
                  </div>
                  <span className="chip yellow">{things(s.n, "comment")}</span>
                </div>
              ))}
            </Waiting>

            <Waiting title="Check-in selfies" n={count.verify} shown={count.verify}>
              <div className="row">
                <div className="muted">Compare each one with the person's reference photo.</div>
                <Link href={`/attendance?day=${d.verify.oldest}#photos`} className="btn-sm btn-white">Check now</Link>
              </div>
            </Waiting>

            <Waiting title="Your own tasks" n={count.own} shown={count.own}>
              <div className="row">
                <div className="muted">Given to you, and overdue or due today.</div>
                <Link href="/my-day" className="btn-sm btn-white">Open My Day</Link>
              </div>
            </Waiting>
          </div>
        </div>

        <div className="stack">
          {has.tasks && (
            <div className="card">
              <h2>Overdue and due today</h2>
              {d.work.length === 0 && <div className="empty">Nobody has anything overdue or due today.</div>}
              {d.work.map((task) => (
                <div className="row" key={task.id}>
                  <div>
                    <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
                    <div className="muted">{task.client} · {atNow(task)}</div>
                  </div>
                  <span className="chips end"><PriorityChip task={task} /><DueChip task={{ ...task, due: task.now_due }} /></span>
                </div>
              ))}
              {count.overdue + count.today > d.work.length && (
                <p className="more">
                  {count.overdue > 0 && <Link href="/tasks?due=overdue" className="linkbtn">All {count.overdue} overdue</Link>}
                  {count.today > 0 && <Link href="/tasks?due=today" className="linkbtn">All {count.today} due today</Link>}
                </p>
              )}
            </div>
          )}

          {(has.tasks || has.team) && (
            <div className="card">
              <h2>Team today</h2>
              {d.team.length === 0 && (
                <div className="empty">No team members yet.{me.role === "owner" && <> <Link href="/team" style={{ textDecoration: "underline" }}>Add your team</Link>.</>}</div>
              )}
              {d.team.map((m) => (
                <div className="row" key={m.id}>
                  <div className="grow">
                    {has.tasks ? (
                      <>
                        <Link href={`/tasks?person=${m.id}`} className="t">{m.name}</Link>
                        <div className="muted">
                          {m.todo ? `${m.todo} to do` : "Nothing to do"}
                          {m.overdue > 0 && <> · <b className="late">{m.overdue} overdue</b></>}
                          {m.todo === 0 && m.status !== "leave" && !m.out_time && (
                            <> · <Link href={`/tasks/new?person=${m.id}`} className="linkbtn">Give a task</Link></>
                          )}
                        </div>
                        {m.doing && <div className="muted clip">Working on: {m.doing}</div>}
                      </>
                    ) : <span className="t">{m.name}</span>}
                  </div>
                  {has.team && (sunday && !m.status ? <span className="chip grey">Day off</span> : <TodayChip att={m} />)}
                </div>
              ))}
            </div>
          )}

          {has.ask && !has.tasks && (
            <div className="card">
              <h2>Work you asked for</h2>
              {d.asked.length === 0 && <div className="empty">Nothing right now. Need a design, a video or a page for a client? Ask the team.</div>}
              {d.asked.map((task) => (
                <div className="row" key={task.id}>
                  <div>
                    <Link href={`/tasks/${task.id}`} className="t">{task.title}</Link>
                    <div className="muted">{task.client} · {atNow(task)}</div>
                  </div>
                  <span className="chips end"><PriorityChip task={task} /><DueChip task={task} /></span>
                </div>
              ))}
            </div>
          )}

          {d.clients.length > 0 && (
            <div className="card">
              <h2>Clients to look at</h2>
              {d.clients.map((c) => (
                <div className="row" key={c.id}>
                  <Link href={`/tasks?client=${c.id}`} className="t">{c.name}</Link>
                  {c.overdue > 0
                    ? <span className="chip red">{c.overdue} overdue</span>
                    : <Link href={`/tasks/new?client=${c.id}`} className="linkbtn">No work planned, add some</Link>}
                </div>
              ))}
              {has.clients && d.clientsTotal > d.clients.length && <p className="more"><Link href="/clients" className="linkbtn">See all clients</Link></p>}
            </div>
          )}

          {has.tasks && (
            <div className="card">
              <h2>Work due in the next 7 days</h2>
              <div className="week">
                {d.week.map(({ day, n }, i) => (
                  <Link
                    key={day}
                    href={`/tasks?due=${day}`}
                    title={`${fmtDate(day, { weekday: "long", day: "numeric", month: "long" })}: ${things(n, "task")} due`}
                    aria-label={`${fmtDate(day, { weekday: "long", day: "numeric", month: "long" })}: ${things(n, "task")} due`}
                  >
                    <span className="week-n">{n || ""}</span>
                    <span className={"week-bar" + (n ? "" : " none")} style={{ height: n ? Math.max(8, Math.round((n / busiest) * 84)) : 2 }} />
                    <span className={"week-day" + (i === 0 ? " now" : "")}>{i === 0 ? "Today" : fmtDate(day, { weekday: "short" })}</span>
                  </Link>
                ))}
              </div>
              <div className={`stats${has.leads ? " stats-3" : ""}`}>
                <div className="stat"><b>{d.done.this_week}</b><span>Done this week</span><span className="then">{d.done.last_week} last week</span></div>
                {has.leads && <Link href="/leads" className="stat"><b>{d.sales.talking}</b><span>Leads in talks</span></Link>}
                {has.leads && <Link href="/leads?show=won" className="stat"><b>{d.sales.won}</b><span>Won this month</span></Link>}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
