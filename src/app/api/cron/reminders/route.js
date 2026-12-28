import { NextResponse } from "next/server";
import { all, get, run } from "@/lib/db";
import { isCronRequest } from "@/lib/cronAuth";
import { ensureRecurring } from "@/lib/recurring";
import { notify, peopleWho } from "@/lib/notify";
import { today, addDays } from "@/lib/time";
import { SLOW } from "@/lib/jobRules";
import { PHOTO_KEEP_DAYS } from "@/lib/photos";
import { remindLeads } from "@/lib/leads";
import { importRecent, inboxReady, remindMail } from "@/lib/mail";
import { remindPay } from "@/lib/pay";
import { expireAttachments } from "@/lib/taskAttachments";
import { remindPapers } from "@/lib/papers/service";

// Called every morning by Vercel (see vercel.json).
//  - Each person gets a reminder if they have work due today or overdue.
//  - People with All tasks get one summary of what is late across the team, and people who check attendance how many
//    selfies are waiting.
//  - Whoever owns a sales lead is told when its follow-up date has come.
//  - Mail that Resend could not hand over is fetched, and unanswered mail is mentioned.
//  - The owner is told which invoices are past their date.
//  - The owner is told when the monthly pay list is ready, and who is not paid yet.
// Safe to run twice in a day: nobody gets the same reminder twice.
export async function GET(request) {
  if (!isCronRequest(request)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });

  await ensureRecurring();
  await expireAttachments();
  const t = today();
  await run("DELETE FROM notifications WHERE created_at < ?", Date.now() - 60 * 864e5); // keep 60 days
  await run("DELETE FROM email_log WHERE at < ?", Date.now() - 60 * 864e5);
  // Selfies are personal, so they are deleted after a while. The attendance record (times) stays.
  await run("DELETE FROM attendance_photos WHERE created_at < ?", Date.now() - PHOTO_KEEP_DAYS * 864e5);

  const open = await all(
    // What someone has to do goes by the day of their own step.
    `SELECT t.assignee_id, t.title, t.status, COALESCE(NULLIF(k.day, ''), t.due) AS due, k.name AS step, u.name AS person
     FROM tasks t JOIN users u ON u.id = t.assignee_id LEFT JOIN task_steps k ON k.id = t.step_id
     WHERE t.status != 'done' AND (t.due <= ?1 OR k.day <= ?1) AND u.active = 1 ORDER BY due, t.id`,
    t
  );
  const already = new Set(
    (await all("SELECT user_id, kind FROM notifications WHERE day = ? AND kind IN ('reminder','summary')", t)).map(
      (r) => `${r.user_id}|${r.kind}`
    )
  );

  // Per person
  const byPerson = new Map();
  for (const r of open.filter((r) => ["todo", "doing"].includes(r.status) && r.due <= t)) {
    if (!byPerson.has(r.assignee_id)) byPerson.set(r.assignee_id, []);
    byPerson.get(r.assignee_id).push(r);
  }
  let reminders = 0;
  for (const [userId, rows] of byPerson) {
    if (already.has(`${userId}|reminder`)) continue;
    const late = rows.filter((r) => r.due < t).length;
    const dueToday = rows.length - late;
    const list = rows.slice(0, 5).map((r) => `• ${r.step && r.step !== "Do it" ? `${r.step}: ` : ""}${r.title}${r.due < t ? " (overdue)" : ""}`).join("\n");
    await notify(userId, {
      kind: "reminder",
      title: `Today: ${dueToday} due, ${late} overdue`,
      body: list + (rows.length > 5 ? `\n…and ${rows.length - 5} more` : ""),
      link: "/my-day",
    });
    reminders++;
  }

  // One summary per person, with what they look after
  const overdueRows = open.filter((r) => ["todo", "doing"].includes(r.status) && r.due < t);
  const waiting = (await get("SELECT COUNT(*) AS n FROM tasks WHERE status = 'review'")).n;
  const slow = (await get("SELECT COUNT(*) AS n FROM tasks t JOIN task_steps k ON k.id = t.step_id WHERE t.status = 'client' AND k.ready_at < ?", Date.parse(`${addDays(t, 1 - SLOW)}T00:00:00+05:30`))).n;
  const unverified = (
    await get(
      `SELECT COUNT(*) AS n FROM attendance a JOIN users u ON u.id = a.user_id
       WHERE a.in_time != '' AND a.verdict = '' AND a.date >= ? AND u.active = 1`,
      addDays(t, -14)
    )
  ).n;
  let summaries = 0;
  if (overdueRows.length + waiting + slow + unverified > 0) {
    const counts = new Map();
    for (const r of overdueRows) counts.set(r.person, (counts.get(r.person) ?? 0) + 1);
    const who = [...counts].map(([name, n]) => `${name} (${n})`).join(", ");
    const [work, checks] = await Promise.all([peopleWho("tasks"), peopleWho("team")]);
    for (const id of new Set([...work, ...checks])) {
      const seesWork = work.includes(id) && overdueRows.length + waiting + slow > 0, sees = checks.includes(id) && unverified > 0;
      if (already.has(`${id}|summary`) || (!seesWork && !sees)) continue;
      await notify(id, {
        kind: "summary",
        title: `Team: ${[work.includes(id) && `${overdueRows.length} overdue, ${waiting} to check${slow ? `, ${slow} waiting for the client` : ""}`, checks.includes(id) && `${unverified} selfies to verify`].filter(Boolean).join(", ")}`,
        body: !work.includes(id) ? "Compare them with the reference photos." : overdueRows.length ? `Overdue: ${who}` : "Nothing is overdue.",
        link: "/dashboard",
      });
      summaries++;
    }
  }
  const leadReminders = await remindLeads(t);
  const mail = inboxReady() ? (await importRecent({ days: 3, announce: true })).added : 0;
  const mailReminders = await remindMail(t);
  const payReminders = await remindPay(t);
  const paperReminders = await remindPapers(t);
  return NextResponse.json({ ok: true, reminders, summaries, leadReminders, mail, mailReminders, payReminders, paperReminders });
}
