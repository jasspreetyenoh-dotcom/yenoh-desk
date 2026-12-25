"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { all, get, run, transaction } from "@/lib/db";
import {
  createSession, destroySession, hashPassword, verifyPassword, NOBODY,
  requireUser, requireCan, requireOwner,
} from "@/lib/auth";
import { today, nowTime, isDate, fmtDate } from "@/lib/time";
import { parseList } from "@/lib/queries";
import { after } from "next/server";
import { notify, peopleWho, sendEmail } from "@/lib/notify";
import { GIVEN, can } from "@/lib/roles";
import { clientFor, clientsToPick } from "@/lib/clients";
import { insertTask, readTask, tellAboutNew } from "@/lib/tasks";
import { PRIORITIES, readPriority } from "@/lib/taskRules";
import { readLink } from "@/lib/webLink";
import { cleanEmail, logEmail, mailIsSetUp, sendOutside, SEND_ERRORS } from "@/lib/emails";
import { runAiCheck } from "@/lib/aiVerify";

const TYPES = ["Full-time", "Part-time", "Intern"];
const MODES = ["Onsite", "WFH"];
const SOURCES = ["WhatsApp", "Call", "Email", "Internal"];

const str = (fd, k, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const int = (fd, k) => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const pick = (v, list) => (list.includes(v) ? v : list[0]);
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const refresh = () => revalidatePath("/", "layout");

/* ---------------- Login ---------------- */

// Slows down password guessing: 5 wrong tries per email, then a 5 minute wait.
// Kept in the database (not memory) so it holds even when the app runs on several servers.
const WINDOW = 5 * 60 * 1000;
async function blocked(email) {
  const r = await get("SELECT count, last FROM login_attempts WHERE email = ?", email);
  if (!r) return false;
  if (Date.now() - r.last > WINDOW) {
    await run("DELETE FROM login_attempts WHERE email = ?", email);
    return false;
  }
  return r.count >= 5;
}
async function recordFailure(email) {
  await run(
    `INSERT INTO login_attempts(email, count, last) VALUES(?, 1, ?)
     ON CONFLICT(email) DO UPDATE SET count = login_attempts.count + 1, last = excluded.last`,
    email, Date.now()
  );
}

export async function setupOwner(fd) {
  const existing = await get("SELECT COUNT(*) n FROM users");
  if (existing.n > 0) redirect("/login");
  const name = str(fd, "name", 80);
  const email = str(fd, "email", 120).toLowerCase();
  const password = String(fd.get("password") ?? "");
  if (!name || !validEmail(email)) redirect("/setup?error=details");
  if (password.length < 8) redirect("/setup?error=password");
  const r = await run(
    "INSERT INTO users(name, email, pass_hash, role, job_title, created_at) VALUES(?,?,?,?,?,?)",
    name, email, hashPassword(password), "owner", "Owner", today()
  );
  await createSession(r.id);
  redirect("/dashboard");
}

export async function login(_, fd) {
  const email = str(fd, "email", 120).toLowerCase();
  const password = String(fd.get("password") ?? "");
  if (await blocked(email)) return { email, error: "Too many wrong tries. Wait 5 minutes and try again." };
  const u = await get("SELECT id, pass_hash FROM users WHERE email = ? AND active = 1", email);
  if (!verifyPassword(password, u?.pass_hash ?? NOBODY)) {
    await recordFailure(email);
    return { email, error: "That email or password is not right." };
  }
  await run("DELETE FROM login_attempts WHERE email = ?", email);
  await createSession(u.id);
  redirect("/");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

export async function changePassword(fd) {
  const user = await requireUser();
  const current = String(fd.get("current") ?? "");
  const next = String(fd.get("next") ?? "");
  const row = await get("SELECT pass_hash FROM users WHERE id = ?", user.id);
  if (!verifyPassword(current, row.pass_hash)) redirect("/account?error=current");
  if (next.length < 8) redirect("/account?error=short");
  await run("UPDATE users SET pass_hash = ? WHERE id = ?", hashPassword(next), user.id);
  await run("DELETE FROM sessions WHERE user_id = ?", user.id);
  await run("DELETE FROM password_resets WHERE user_id = ?", user.id);
  await createSession(user.id);
  await notify(user.id, { kind: "account", title: "Your Desk password was changed", body: "If this was not you, tell the owner now.", link: "/account" });
  redirect("/account?ok=1");
}

/* ---------------- Notifications and email preference ---------------- */

export async function setEmailNotify(fd) {
  const user = await requireUser();
  await run("UPDATE users SET email_notify = ? WHERE id = ?", fd.get("email_notify") === "on" ? 1 : 0, user.id);
  refresh();
  redirect("/account?ok=email");
}

export async function markAllRead() {
  const user = await requireUser();
  await run("UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0", user.id);
  refresh();
}

// The dot on a notification: mark one as read without opening it, or as unread to come back to it.
export async function toggleNotification(fd) {
  const user = await requireUser();
  await run("UPDATE notifications SET read = ? WHERE id = ? AND user_id = ?", fd.get("read") === "1" ? 1 : 0, int(fd, "id"), user.id);
  refresh();
}

// Clicking a notification marks it read and goes to the task. Only the owner of a notification can open it.
export async function openNotification(fd) {
  const user = await requireUser();
  const n = await get("SELECT id, link FROM notifications WHERE id = ? AND user_id = ?", int(fd, "id"), user.id);
  if (n) await run("UPDATE notifications SET read = 1 WHERE id = ?", n.id);
  refresh();
  redirect(n && n.link.startsWith("/") ? n.link : "/notifications");
}

/* ---------------- Attendance ---------------- */

// The selfie arrives from the camera screen as a small JPEG written as text. Check it really is a JPEG
// and not too big, so nobody can use this to store something else.
function readSelfie(fd) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(fd.get("photo") ?? ""));
  if (!m || m[1].length > 220000) return null; // about 160 KB
  const bytes = Buffer.from(m[1], "base64");
  const looksLikeJpeg = bytes.length > 1000 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return looksLikeJpeg ? bytes : null;
}

// Saves a check-in or check-out. The time always comes from the server, never from the phone.
// A live selfie is required. If the camera is blocked or missing, the person can continue without
// one, but the record is flagged "no photo" so the owner can see it.
async function recordAttendance(kind, fd) {
  const user = await requireUser();
  if (user.role === "owner") return;
  const t = today();
  const row = await get("SELECT in_time, out_time FROM attendance WHERE user_id = ? AND date = ?", user.id, t);
  // Already checked in (or out, or not in yet): keep the first record and just refresh the page,
  // so a second open tab shows the true state.
  if ((kind === "in" && row?.in_time) || (kind === "out" && (!row?.in_time || row.out_time))) {
    refresh();
    return;
  }

  const photo = readSelfie(fd);
  if (!photo && fd.get("flag") !== "no-camera") redirect("/my-day?error=photo");
  let photoId = null;
  if (photo) {
    const saved = await run(
      "INSERT INTO attendance_photos(user_id, date, kind, image, created_at) VALUES(?,?,?,?,?)",
      user.id, t, kind, photo, Date.now()
    );
    photoId = saved.id;
  }
  const flag = photo ? "" : "no-camera";

  if (kind === "in") {
    await run(
      `INSERT INTO attendance(user_id, date, status, in_time, in_photo_id, in_flag) VALUES(?,?,'present',?,?,?)
       ON CONFLICT(user_id, date) DO UPDATE SET status = 'present', in_time = excluded.in_time,
         in_photo_id = excluded.in_photo_id, in_flag = excluded.in_flag
       WHERE attendance.in_time = ''`,
      user.id, t, nowTime(), photoId, flag
    );
  } else {
    await run(
      `UPDATE attendance SET out_time = ?, out_photo_id = ?, out_flag = ?
       WHERE user_id = ? AND date = ? AND in_time != '' AND out_time = ''`,
      nowTime(), photoId, flag, user.id, t
    );
  }
  // The AI face check (when switched on). It must never stop someone from checking in.
  if (photoId) {
    try {
      await runAiCheck(user.id, t, kind);
    } catch (e) {
      console.error("AI face check failed:", e?.message);
    }
  }
  refresh();
}

export async function checkIn(fd) {
  await recordAttendance("in", fd);
}

export async function checkOut(fd) {
  await recordAttendance("out", fd);
}

export async function markAttendance(fd) {
  await requireCan("team");
  const userId = int(fd, "user_id");
  const date = str(fd, "date", 10);
  const value = str(fd, "value", 10);
  if (!userId || !isDate(date) || date > today()) redirect("/attendance?error=1");
  if (value === "absent") {
    await run("DELETE FROM attendance WHERE user_id = ? AND date = ?", userId, date);
  } else {
    const status = value === "leave" ? "leave" : "present";
    await run(
      `INSERT INTO attendance(user_id, date, status) VALUES(?,?,?)
       ON CONFLICT(user_id, date) DO UPDATE SET status = excluded.status`,
      userId, date, status
    );
  }
  refresh();
}

/* ---------------- Verifying selfies (people with Team and attendance) ---------------- */

// Marks one of a person's selfies as the photo to compare future selfies against.
// A copy is kept, so it stays even after the original selfie is deleted. You cannot set your own.
export async function setReferencePhoto(fd) {
  const me = await requireCan("team");
  const photo = await get("SELECT id, user_id, date, image FROM attendance_photos WHERE id = ?", int(fd, "photo_id"));
  if (!photo || photo.user_id === me.id) redirect("/attendance");
  await run(
    `INSERT INTO reference_photos(user_id, image, set_by, set_at) VALUES(?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET image = excluded.image, set_by = excluded.set_by, set_at = excluded.set_at`,
    photo.user_id, photo.image, me.id, Date.now()
  );
  refresh();
  redirect(`/attendance?day=${photo.date}&ref=1#photos`);
}

// Someone who checks attendance looks at the day's selfie next to the reference photo and decides:
// "ok" = it is them, "bad" = it is not them. Nobody can verify their own selfie.
export async function verifyAttendance(fd) {
  const me = await requireCan("team");
  const userId = int(fd, "user_id");
  const date = str(fd, "date", 10);
  const verdict = ["ok", "bad"].includes(String(fd.get("verdict"))) ? String(fd.get("verdict")) : "";
  if (!userId || !isDate(date) || !verdict) redirect("/attendance");
  if (userId === me.id) redirect(`/attendance?day=${date}&error=self#photos`);
  const row = await get("SELECT in_time FROM attendance WHERE user_id = ? AND date = ?", userId, date);
  if (!row?.in_time) redirect(`/attendance?day=${date}#photos`);

  const note = verdict === "bad" ? str(fd, "note", 200) : "";
  await run(
    "UPDATE attendance SET verdict = ?, verdict_by = ?, verdict_at = ?, verdict_note = ? WHERE user_id = ? AND date = ?",
    verdict, me.id, Date.now(), note, userId, date
  );
  if (verdict === "bad") {
    const person = await get("SELECT name FROM users WHERE id = ?", userId);
    await notify(userId, {
      kind: "verify",
      title: `Your check-in on ${fmtDate(date)} was not verified`,
      body: `${me.name} could not confirm it was you.${note ? ` Note: ${note}.` : ""} Please speak to them.`,
      link: "/my-day",
    });
    const others = (await peopleWho("team", me.id)).filter((id) => id !== userId);
    await notify(others, {
      kind: "verify",
      title: `Not verified: ${person?.name ?? "a team member"} on ${fmtDate(date)}`,
      body: `${me.name} marked this check-in as not them.${note ? ` Note: ${note}` : ""}`,
      link: `/attendance?day=${date}#photos`,
    });
  }
  refresh();
  redirect(`/attendance?day=${date}#photos`);
}

/* ---------------- Tasks ---------------- */

export async function createTask(fd) {
  const user = await requireCan("ask");
  const client = (await clientsToPick(user)).find((c) => c.id === int(fd, "client_id"));
  const task = await readTask({
    title: str(fd, "title", 160), details: str(fd, "details", 1000), serviceId: int(fd, "service_id"), personId: int(fd, "assignee_id"),
    due: str(fd, "due", 10), priority: fd.get("priority"), source: pick(str(fd, "source", 20), SOURCES),
  });
  if (!client || !task) redirect("/tasks/new?error=1");
  const { sql, args } = insertTask(task, client.id, user.id);
  await run(sql, ...args);
  await tellAboutNew([task], client.name, user);
  refresh();
  redirect(fd.get("from") === "client" && can(user, "clients") ? `/clients/${client.id}#tasks` : "/tasks");
}

// A team member may only touch tasks assigned to them.
async function ownTask(fd) {
  const user = await requireUser();
  const task = await get("SELECT * FROM tasks WHERE id = ? AND assignee_id = ?", int(fd, "id"), user.id);
  return task;
}

export async function startTask(fd) {
  const task = await ownTask(fd);
  if (task && task.status === "todo") await run("UPDATE tasks SET status = 'doing' WHERE id = ?", task.id);
  refresh();
}

export async function toggleCheck(fd) {
  const task = await ownTask(fd);
  if (task && task.status === "doing") {
    const list = parseList(task.checklist);
    const i = Number(fd.get("i"));
    if (list[i]) {
      list[i].done = !list[i].done;
      await run("UPDATE tasks SET checklist = ? WHERE id = ?", JSON.stringify(list), task.id);
    }
  }
  refresh();
}

export async function submitTask(fd) {
  const task = await ownTask(fd);
  if (task && task.status === "doing" && parseList(task.checklist).every((c) => c.done)) {
    await run("UPDATE tasks SET status = 'review', note = '', proof = ? WHERE id = ?", str(fd, "proof", 500), task.id);
    const who = await get("SELECT name FROM users WHERE id = ?", task.assignee_id);
    await notify(await peopleWho("tasks", task.assignee_id), {
      kind: "review",
      title: `Ready for review: ${task.title}`,
      body: `${who?.name ?? "A team member"} submitted this work for review.`,
      link: `/tasks/${task.id}`,
    });
  }
  refresh();
}

export async function approveTask(fd) {
  const user = await requireCan("tasks");
  const id = int(fd, "id");
  const r = await run("UPDATE tasks SET status = 'done', note = '', done_at = ? WHERE id = ? AND status = 'review'", today(), id);
  if (r.changes) {
    const task = await get(
      `SELECT t.title, t.assignee_id, t.created_by, c.name AS client, c.email, u.role, u.access
       FROM tasks t JOIN clients c ON c.id = t.client_id JOIN users u ON u.id = t.created_by WHERE t.id = ?`,
      id
    );
    if (task.assignee_id !== user.id) {
      await notify(task.assignee_id, { kind: "approved", title: `Approved: ${task.title}`, body: `${user.name} approved your work. Well done.`, link: "/my-day" });
    }
    // Someone who asked for it but does not see all tasks, like Sales, would not know it is ready.
    if (![user.id, task.assignee_id].includes(task.created_by) && can(task, "ask") && !can(task, "tasks")) {
      await notify(task.created_by, { kind: "approved", title: `Ready: ${task.title}`, body: `The work you asked for is done and checked. It was for ${task.client}.`, link: `/tasks/${id}` });
    }
    // Only when the box "Email the client too" was ticked on the task's page.
    const message = str(fd, "client_message", 3000).replace(/\r\n?/g, "\n");
    if (fd.get("tell_client") === "on" && can(user, "clients") && task.email && message) {
      after(async () => {
        const sent = await sendOutside({
          kind: "work-ready", to: task.email, subject: "Your work is ready", text: message, ref: `work:${id}:${today()}`, about: `task:${id}`, userId: user.id,
        });
        if (!sent.ok) {
          await notify(user.id, { kind: "mail-returned", title: `The client was not emailed about: ${task.title}`, body: SEND_ERRORS[sent.why], link: `/tasks/${id}`, email: false });
        }
      });
    }
  }
  refresh();
}

export async function sendBackTask(fd) {
  await requireCan("tasks");
  const note = str(fd, "note", 500) || "Sent back after review. Please fix and submit again.";
  const task = await get("SELECT id, checklist, title, assignee_id FROM tasks WHERE id = ? AND status = 'review'", int(fd, "id"));
  if (task) {
    // Untick the checklist so the work is checked again before it is resubmitted.
    const list = parseList(task.checklist).map((c) => ({ ...c, done: false }));
    await run("UPDATE tasks SET status = 'doing', note = ?, checklist = ? WHERE id = ?", note, JSON.stringify(list), task.id);
    await notify(task.assignee_id, {
      kind: "sentback",
      title: `Sent back: ${task.title}`,
      body: `Please fix it and submit again. Note: ${note}`,
      link: "/my-day",
    });
  }
  refresh();
}

// People with "All tasks" may change every task. Someone who only asked for it may change or delete it until it is started.
async function taskToChange(fd) {
  const user = await requireCan("ask");
  const task = await get("SELECT id, title, details, due, status, priority, assignee_id, created_by FROM tasks WHERE id = ?", int(fd, "id"));
  if (!task || (!can(user, "tasks") && (task.created_by !== user.id || task.status !== "todo"))) redirect("/tasks");
  return { user, task };
}

export async function updateTask(fd) {
  const { user, task: before } = await taskToChange(fd);
  const id = before.id;
  const title = str(fd, "title", 160);
  const due = str(fd, "due", 10);
  const assignee = await get("SELECT id FROM users WHERE id = ? AND active = 1", int(fd, "assignee_id"));
  if (!title || !assignee || !isDate(due)) redirect(`/tasks/${id}?error=1`);
  const details = str(fd, "details", 1000), priority = readPriority(fd.get("priority"));
  await run(
    "UPDATE tasks SET title = ?, details = ?, assignee_id = ?, due = ?, priority = ? WHERE id = ?",
    title, details, assignee.id, due, priority, id
  );
  // Handed to someone new: tell them.
  if (before.assignee_id !== assignee.id && assignee.id !== user.id) {
    await notify(assignee.id, {
      kind: "assigned",
      title: `New task: ${title}`,
      body: `${user.name} gave you this task. It is due ${fmtDate(due)}.`,
      link: "/my-day",
    });
  }
  // Tell the person who had it: it moved to someone else, or something in it changed.
  if (before.status !== "done" && before.assignee_id !== user.id) {
    const moved = before.assignee_id !== assignee.id;
    const changes = [
      before.title !== title && `New title: ${title}`,
      before.due !== due && `Now due ${fmtDate(due)} (was ${fmtDate(before.due)})`,
      before.priority !== priority && `Priority is now ${PRIORITIES[priority]}`,
      before.details.replace(/\r\n?/g, "\n") !== details.replace(/\r\n?/g, "\n") && "The details were changed",
    ].filter(Boolean);
    if (moved || changes.length) {
      await notify(before.assignee_id, {
        kind: "task-change",
        title: moved ? `No longer yours: ${before.title}` : `Task changed: ${before.title}`,
        body: moved ? `${user.name} gave this task to someone else.` : `${user.name} changed it.\n${changes.join("\n")}`,
        link: "/my-day",
      });
    }
  }
  refresh();
  redirect(`/tasks/${id}?saved=1`);
}

export async function deleteTask(fd) {
  const { user, task } = await taskToChange(fd);
  // Its comments and messages go too: the next new task can get the same number.
  await transaction((tx) => tx.batch([
    { sql: "DELETE FROM task_comments WHERE task_id = ?", args: [task.id] },
    { sql: "DELETE FROM notifications WHERE link = ?", args: [`/tasks/${task.id}`] },
    { sql: "DELETE FROM tasks WHERE id = ?", args: [task.id] },
  ]));
  if (task.status !== "done" && task.assignee_id !== user.id) {
    await notify(task.assignee_id, { kind: "task-change", title: `Task deleted: ${task.title}`, body: `${user.name} deleted it, so you do not need to do it.`, link: "/my-day" });
  }
  refresh();
  redirect("/tasks");
}

/* ---------------- Team (owner only) ---------------- */

// The activation email. The password in it only works until the person chooses their own at the first login, because
// an email stays in a mailbox for years. It is never written anywhere else: not in the log, the bell or an address.
async function sendActivation({ name, email, password, by }) {
  if (!mailIsSetUp()) return false;
  const mail = { to: email, subject: "Your Yenoh Desk login" };
  const r = await sendEmail({
    ...mail,
    text: `Hi ${name},\n\n${by} added you to Yenoh Desk. This is where you check in for work and find your tasks.\n\nEmail: ${email}\nFirst password: ${password}\n\nUse this password for your first login. Desk then asks you to choose your own.`,
    link: "/login",
    button: "Log in to Yenoh Desk",
    foot: "You got this because someone at Yenoh added this email address. If you do not know Yenoh, ignore it.",
  });
  await logEmail({ ...mail, kind: "activation", status: r.ok ? "sent" : "failed", error: r.error, resendId: r.id });
  return r.ok;
}

export async function createMember(fd) {
  const owner = await requireOwner();
  const name = str(fd, "name", 80);
  const email = str(fd, "email", 120).toLowerCase();
  const password = String(fd.get("password") ?? "");
  // From an accepted offer letter (see PaperPage): a mistake keeps what the letter filled in.
  const offerId = int(fd, "offer_id");
  const fail = (why) => redirect(`/team?error=${why}${offerId ? `&offer=${offerId}#add` : ""}`);
  if (!name || !validEmail(email)) fail("details");
  if (password.length < 8 || /\s/.test(password)) fail("password");
  if (await get("SELECT id FROM users WHERE email = ?", email)) fail("email");
  const made = await run(
    `INSERT INTO users(name, email, pass_hash, role, job_title, emp_type, work_mode, created_at, must_change)
     VALUES(?,?,?,?,?,?,?,?,1)`,
    name, email, hashPassword(password), GIVEN.includes(str(fd, "role")) ? str(fd, "role") : "member", str(fd, "job_title", 80),
    pick(str(fd, "emp_type"), TYPES), pick(str(fd, "work_mode"), MODES), today()
  );
  await notify(made.id, { kind: "account", title: "Welcome to Yenoh Desk", body: `${owner.name} added you.`, link: "/my-day", email: false });
  const linked = offerId && (await run("UPDATE papers SET user_id = ? WHERE id = ? AND kind = 'offer' AND status = 'accepted' AND user_id IS NULL", made.id, offerId)).changes;
  const sent = await sendActivation({ name, email, password, by: owner.name });
  refresh();
  redirect(linked ? `/offers/${offerId}?login=${sent ? "sent" : "no"}` : `/team?added=${made.id}${sent ? "" : "&mail=no"}`);
}

export async function updateMember(fd) {
  const owner = await requireOwner();
  const id = int(fd, "id");
  const target = await get("SELECT id FROM users WHERE id = ?", id);
  const name = str(fd, "name", 80);
  if (!target || !name) redirect("/team");
  const isSelf = target.id === owner.id;
  const active = isSelf || fd.get("active") === "on" ? 1 : 0;
  await run(
    "UPDATE users SET name = ?, job_title = ?, emp_type = ?, work_mode = ?, active = ? WHERE id = ?",
    name, str(fd, "job_title", 80), pick(str(fd, "emp_type"), TYPES), pick(str(fd, "work_mode"), MODES), active, id
  );
  if (!active) {
    await run("DELETE FROM sessions WHERE user_id = ?", id);
    await run("DELETE FROM reference_photos WHERE user_id = ?", id); // a person who left should not keep their face on file
  }
  refresh();
  redirect(`/team/${id}?saved=1`);
}

export async function resetPassword(fd) {
  const owner = await requireOwner();
  const id = int(fd, "id");
  const password = String(fd.get("password") ?? "");
  if (!id || id === owner.id) redirect("/team");
  if (password.length < 8) redirect(`/team/${id}?error=password`);
  await run("UPDATE users SET pass_hash = ? WHERE id = ?", hashPassword(password), id);
  await run("DELETE FROM sessions WHERE user_id = ?", id);
  await run("DELETE FROM password_resets WHERE user_id = ?", id);
  await notify(id, { kind: "account", title: "Your Desk password was changed", body: `${owner.name} set a new password for you. Ask them for it.`, link: "/account" });
  redirect(`/team/${id}?reset=1`);
}

/* ---------------- Clients ---------------- */

async function saveClientServices(clientId, fd) {
  const valid = new Set((await all("SELECT id FROM services")).map((s) => s.id));
  await run("DELETE FROM client_services WHERE client_id = ?", clientId);
  for (const raw of fd.getAll("services")) {
    const sid = Number(raw);
    if (valid.has(sid)) await run("INSERT OR IGNORE INTO client_services(client_id, service_id) VALUES(?,?)", clientId, sid);
  }
}

// The first tasks in the form "Add a client". Every line sends all its boxes, so line 3 is number 3 in each list.
// A line without a title was left empty.
const FIRST_TASKS = 10;
async function readFirstTasks(fd) {
  const col = Object.fromEntries(["title", "service", "person", "due", "priority"].map((k) => [k, fd.getAll(`task_${k}`).map(String)]));
  const lines = col.title.slice(0, FIRST_TASKS).map((title, i) => ({
    title: title.trim().slice(0, 160), serviceId: Number(col.service[i]) || 0, personId: Number(col.person[i]) || 0,
    due: col.due[i] ?? "", priority: col.priority[i], source: "Internal",
  }));
  return Promise.all(lines.map((line) => (line.title ? readTask(line) : undefined)));
}

// Answers with what is wrong, so everything already typed stays in the form (see ClientForm.js).
export async function createClient(_, fd) {
  const user = await requireCan("clients");
  const name = str(fd, "name", 120);
  const email = str(fd, "email", 254);
  if (!name) return { error: "Enter the client's name." };
  if (email && !cleanEmail(email)) return { error: "That email address is not right." };
  const lines = can(user, "ask") ? await readFirstTasks(fd) : [];
  if (lines.includes(null)) return { error: `Pick a service, a person and a due date for task ${lines.indexOf(null) + 1}.` };
  const tasks = lines.filter(Boolean);
  const bought = new Set(fd.getAll("services").map(Number));
  const valid = (await all("SELECT id FROM services")).filter((s) => bought.has(s.id));
  // All or nothing, and the name is checked inside: pressing twice cannot make two clients.
  const made = await transaction(async (tx) => {
    const same = await tx.get("SELECT id, name FROM clients WHERE name = ? COLLATE NOCASE", name);
    if (same) return { same };
    const { id } = await tx.run("INSERT INTO clients(name, contact, email, created_at) VALUES(?,?,?,?)", name, str(fd, "contact", 200), cleanEmail(email), today());
    const more = [
      ...valid.map((s) => ({ sql: "INSERT INTO client_services(client_id, service_id) VALUES(?,?)", args: [id, s.id] })),
      ...tasks.map((t) => insertTask(t, id, user.id)),
    ];
    if (more.length) await tx.batch(more);
    return { id };
  });
  if (made.same) return { error: `There is already a client called ${made.same.name}.`, same: made.same.id };
  await notify(await peopleWho("clients", user.id), { kind: "client", title: `New client: ${name}`, body: `${user.name} added this client.`, link: `/clients/${made.id}` });
  await tellAboutNew(tasks, name, user);
  refresh();
  redirect(`/clients/${made.id}?added=${tasks.length + 1}`);
}

export async function updateClient(fd) {
  await requireCan("clients");
  const id = int(fd, "id");
  const name = str(fd, "name", 120);
  const email = str(fd, "email", 254);
  if (!id || !name) redirect("/clients");
  if (email && !cleanEmail(email)) redirect(`/clients/${id}?error=email`);
  await run(
    "UPDATE clients SET name = ?, contact = ?, email = ?, active = ? WHERE id = ?",
    name, str(fd, "contact", 200), cleanEmail(email), fd.get("active") === "on" ? 1 : 0, id
  );
  await saveClientServices(id, fd);
  refresh();
  redirect(`/clients/${id}?saved=1`);
}

/* ---------------- A client's files and links ---------------- */

// Everyone who may open the client may add one. Removing: whoever added it, and people with "All clients".
export async function addClientLink(fd) {
  const user = await requireUser();
  const client = await clientFor(user, int(fd, "client_id"));
  if (!client) redirect("/");
  const url = readLink(fd.get("url"));
  if (!url) redirect(`/clients/${client.id}?error=link#links`);
  const title = str(fd, "title", 80) || new URL(url).hostname.replace(/^www\./, "");
  await run("INSERT INTO client_links(client_id, title, url, created_by, created_at) VALUES(?,?,?,?,?)", client.id, title, url, user.id, Date.now());
  refresh();
  redirect(`/clients/${client.id}#links`);
}

export async function removeClientLink(fd) {
  const user = await requireUser();
  const link = await get("SELECT id, client_id, created_by FROM client_links WHERE id = ?", int(fd, "id"));
  const client = link && (await clientFor(user, link.client_id));
  if (!client) redirect("/");
  if (can(user, "clients") || link.created_by === user.id) await run("DELETE FROM client_links WHERE id = ?", link.id);
  refresh();
  redirect(`/clients/${client.id}#links`);
}
