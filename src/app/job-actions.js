"use server";

// The buttons on a job: ready, checked, sent back, the client said yes. What they do is in lib/jobs.js; here Desk finds
// out who pressed, sends the messages, and goes back to the page they were on.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { get, transaction } from "@/lib/db";
import { requireCan, requireUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { fmtDate, isDate, today } from "@/lib/time";
import { notify, peopleWho } from "@/lib/notify";
import { clientsToPick } from "@/lib/clients";
import { TASK_SELECT } from "@/lib/queries";
import { PRIORITIES, canOpenTask, readPriority } from "@/lib/taskRules";
import { CHECKERS, changeJob, changeSteps, finishStep, giveStep, moveJob, returnJob, startStep, takeBack, tickList, tickNeed } from "@/lib/jobs";
import { mayChange } from "@/lib/jobRules";
import { readJob } from "@/lib/tasks";
import { saveTasks } from "@/lib/newWork";
import { deleteAttachmentRows } from "@/lib/taskAttachments";
import { MAX_TASK_ATTACHMENTS, validAttachmentId } from "@/lib/taskAttachmentRules";
import { SEND_ERRORS, sendOutside } from "@/lib/emails";

const MOST_JOBS = 10;
const SOURCES = ["WhatsApp", "Call", "Email", "Internal"];

const str = (fd, k, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const int = (fd, k) => (Number.isInteger(Number(fd.get(k))) ? Number(fd.get(k)) : 0);
const line = (v, max) => String(v ?? "").trim().slice(0, max);
const num = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
const refresh = () => revalidatePath("/", "layout");

async function send(result, user) {
  for (const { to, ...message } of result.tell ?? []) await notify(to === CHECKERS ? await peopleWho("tasks", user.id) : to, message);
}

// Back to where the button was. did = the job, so the page can say who has it now.
// Someone who pressed twice did it with the first one, so they do not get "already moved on".
const PAGES = ["/tasks", "/my-day", "/dashboard"];
async function goBack(fd, id, result, user) {
  refresh();
  const twice = result.stale && (await get("SELECT 1 AS yes FROM task_log WHERE task_id = ? AND user_id = ? AND at > ?", id, user.id, Date.now() - 10_000));
  const page = str(fd, "back", 20), did = result.ok || twice ? `did=${id}` : result.list ? "wrong=list" : "wrong=1";
  redirect(PAGES.includes(page) ? `${page}?${did}` : `/tasks/${id}?${did}`);
}

/* ---------------- On a job ---------------- */

export async function startJob(fd) {
  await startStep(int(fd, "id"), int(fd, "at"), await requireUser());
  refresh();
}

export async function tickCheck(fd) {
  await tickList(int(fd, "id"), int(fd, "i"), await requireUser());
  refresh();
}

// What the client still had to send has come. Everyone on the job may say so.
export async function tickSent(fd) {
  const user = await requireUser(), id = int(fd, "id"), task = await get(`${TASK_SELECT} WHERE t.id = ?`, id);
  if (task && canOpenTask(user, task)) await tickNeed(id, int(fd, "i"), user);
  refresh();
}

export async function finishJob(fd) {
  const user = await requireUser(), id = int(fd, "id");
  const r = await finishStep(id, int(fd, "at"), user, str(fd, "proof", 500));
  await send(r, user);
  // Only when the box "Email the client too" was ticked.
  const text = str(fd, "client_message", 3000).replace(/\r\n?/g, "\n");
  if (r.ok && r.finished.kind === "check" && fd.get("tell_client") === "on" && can(user, "clients") && text) {
    const { email } = await get("SELECT email FROM clients WHERE id = ?", r.task.client_id);
    if (email) {
      after(async () => {
        const sent = await sendOutside({ kind: "work-ready", to: email, subject: "Your work is ready", text, ref: `work:${id}:${today()}`, about: `task:${id}`, userId: user.id });
        if (!sent.ok) await notify(user.id, { kind: "mail-returned", title: `The client was not emailed about: ${r.task.title}`, body: SEND_ERRORS[sent.why], link: `/tasks/${id}`, email: false });
      });
    }
  }
  await goBack(fd, id, r, user);
}

export async function returnWork(fd) {
  const user = await requireUser(), id = int(fd, "id");
  const note = str(fd, "note", 500) || "Please look at it again.";
  const r = await returnJob(id, int(fd, "at"), user, { to: fd.has("to") ? int(fd, "to") : -1, note });
  await send(r, user);
  await goBack(fd, id, r, user);
}

export async function openAgain(fd) {
  const user = await requireUser(), id = int(fd, "id");
  const r = await takeBack(id, user);
  await send(r, user);
  await goBack(fd, id, r, user);
}

export async function giveTo(fd) {
  const user = await requireCan("ask"), id = int(fd, "id");
  const r = await giveStep(id, int(fd, "at"), user, int(fd, "person"));
  await send(r, user);
  await goBack(fd, id, r, user);
}

// From the board, after pulling a card to another column.
export async function moveTo(id, column) {
  const user = await requireCan("tasks");
  const r = await moveJob(num(id), String(column), user);
  await send(r, user);
  refresh();
  return r.ok ? { ok: true } : { error: r.nobody ? "Nobody has this job yet. Open it and pick someone first." : r.none ? "This job has no such step." : "Someone else just changed this job. Look again." };
}

/* ---------------- Changing a job ---------------- */

// steps: the list from the page, for what is still to do.
export async function saveSteps(id, steps) {
  const user = await requireCan("ask");
  const r = await changeSteps(num(id), user, steps);
  await send(r, user);
  refresh();
  return r.ok ? { ok: true } : { error: r.no ? "Only a manager can change this now." : "Give every step a name. A job needs at least one step." };
}

export async function updateTask(fd) {
  const user = await requireCan("ask"), id = int(fd, "id");
  const title = str(fd, "title", 160), details = str(fd, "details", 2000).replace(/\r\n?/g, "\n"), due = str(fd, "due", 10), priority = readPriority(fd.get("priority"));
  if (!title || !isDate(due)) redirect(`/tasks/${id}?wrong=change`);
  const r = await changeJob(id, user, { title, details, due, priority });
  if (!r.ok) redirect("/tasks");
  const { before, task } = r;
  // Tell the person who has it now what is different.
  const changes = [
    before.title !== title && `New name: ${title}`,
    before.due !== due && `Now due ${fmtDate(due)} (was ${fmtDate(before.due)})`,
    before.priority !== priority && `Priority is now ${PRIORITIES[priority]}`,
    before.details.replace(/\r\n?/g, "\n") !== details && "The details were changed",
  ].filter(Boolean);
  if (["todo", "doing"].includes(task.status) && task.assignee_id !== user.id && changes.length)
    await notify(task.assignee_id, { kind: "task-change", title: `Job changed: ${before.title}`, body: `${user.name} changed it.\n${changes.join("\n")}`, link: `/tasks/${id}` });
  refresh();
  redirect(`/tasks/${id}?saved=1`);
}

export async function deleteTask(fd) {
  const user = await requireCan("ask");
  const task = await get(`${TASK_SELECT} WHERE t.id = ?`, int(fd, "id"));
  if (!task || !mayChange(user, task)) redirect("/tasks");
  // Its steps, comments and messages go too: the next new job can get the same number.
  await transaction((tx) => tx.batch([
    ...deleteAttachmentRows("task_id = ?", [task.id]),
    ...["task_comments", "task_steps", "task_log"].map((t) => ({ sql: `DELETE FROM ${t} WHERE task_id = ?`, args: [task.id] })),
    { sql: "DELETE FROM notifications WHERE link = ?", args: [`/tasks/${task.id}`] },
    { sql: "DELETE FROM tasks WHERE id = ?", args: [task.id] },
  ]));
  if (task.status !== "done" && task.assignee_id !== user.id)
    await notify(task.assignee_id, { kind: "task-change", title: `Job deleted: ${task.title}`, body: `${user.name} deleted it, so you do not need to do it.`, link: "/my-day" });
  refresh();
  redirect("/tasks");
}

/* ---------------- New jobs ---------------- */

// The drafts as they are on the screen, checked from the start. All of them are saved, or none.
export async function giveJobs(list, from) {
  const user = await requireCan("ask");
  const drafts = Array.isArray(list) ? list.slice(0, MOST_JOBS) : [];
  if (!drafts.length) return { error: "There is no work in here yet." };
  const mine = await clientsToPick(user), jobs = [];
  for (const [i, d] of drafts.entries()) {
    const n = drafts.length > 1 ? `Job ${i + 1}` : "This job", client = mine.find((c) => c.id === num(d?.client));
    if (!client) return { error: `${n} still needs a client.` };
    if (!line(d.title, 160)) return { error: `${n} still needs a name.` };
    if (!isDate(String(d.due ?? "")) || d.due < today()) return { error: `${n} needs a date that is not over yet.` };
    const quote = line(d.quote, 1000), details = [line(d.details, 1000), quote && `The client wrote: “${quote}”`].filter(Boolean).join("\n\n");
    const task = await readJob({
      title: line(d.title, 160), details, serviceId: num(d.service), due: d.due, priority: d.priority,
      source: SOURCES.includes(d.source) ? d.source : "WhatsApp", steps: d.steps, needs: d.needs,
    });
    if (!task) return { error: `${n} still needs a service, and a name for every step.` };
    const attachments = d.attachments ?? [];
    if (!Array.isArray(attachments) || attachments.length > MAX_TASK_ATTACHMENTS || attachments.some((v) => !validAttachmentId(v))) return { error: `${n} has invalid attachments.` };
    jobs.push({ task, client, attachments });
  }
  if (!(await saveTasks(user, jobs))) return { error: "One or more files could not be attached. Please try again. No jobs were saved." };
  refresh();
  const one = from === "client" && can(user, "clients") && jobs.every((j) => j.client.id === jobs[0].client.id);
  return { to: one ? `/clients/${jobs[0].client.id}#tasks` : `/tasks?given=${jobs.length}` };
}
