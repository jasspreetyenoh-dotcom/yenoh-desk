"use server";

// What people write while they work: comments on a task, and notes about a client.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { all, get, run } from "@/lib/db";
import { requireCan, requireUser } from "@/lib/auth";
import { notify } from "@/lib/notify";
import { canOpenTask } from "@/lib/taskRules";
import { STEPS } from "@/lib/queries";

const text = (fd, key, max) => String(fd.get(key) ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
const int = (fd, key) => Number(fd.get(key)) || 0;
const refresh = () => revalidatePath("/", "layout");

/* ---------------- Comments on a task ---------------- */

export async function addComment(fd) {
  const user = await requireUser();
  const task = await get(`SELECT t.id, t.title, t.assignee_id, t.created_by, ${STEPS} AS steps FROM tasks t WHERE t.id = ?`, int(fd, "id"));
  if (!task || !canOpenTask(user, task)) redirect("/");
  const body = text(fd, "body", 2000);
  if (body) {
    await run("INSERT INTO task_comments(task_id, user_id, body, at) VALUES(?,?,?,?)", task.id, user.id, body, Date.now());
    // Whoever does it, whoever asked for it, and everyone who already wrote here, as long as they can still open it.
    const people = await all(
      `SELECT id, role, access FROM users WHERE active = 1 AND id != ?1
         AND (id IN (?2, ?3) OR id IN (SELECT user_id FROM task_comments WHERE task_id = ?4))`,
      user.id, task.assignee_id, task.created_by, task.id
    );
    await notify(people.filter((p) => canOpenTask(p, task)).map((p) => p.id), {
      kind: "comment", title: `${user.name} on: ${task.title}`, body: body.length > 200 ? body.slice(0, 200) + "…" : body, link: `/tasks/${task.id}`, email: false,
    });
  }
  refresh();
  redirect(`/tasks/${task.id}#comments`);
}

export async function removeComment(fd) {
  const user = await requireUser();
  const c = await get("SELECT id, task_id, user_id FROM task_comments WHERE id = ?", int(fd, "id"));
  if (!c) redirect("/");
  if (c.user_id === user.id || user.role === "owner") await run("DELETE FROM task_comments WHERE id = ?", c.id);
  refresh();
  redirect(`/tasks/${c.task_id}#comments`);
}

/* ---------------- Notes about a client (people with All clients) ---------------- */

export async function addClientNote(fd) {
  const user = await requireCan("clients");
  const client = await get("SELECT id FROM clients WHERE id = ?", int(fd, "client_id"));
  if (!client) redirect("/clients");
  const body = text(fd, "body", 2000);
  if (body) await run("INSERT INTO client_notes(client_id, user_id, body, at) VALUES(?,?,?,?)", client.id, user.id, body, Date.now());
  refresh();
  redirect(`/clients/${client.id}#notes`);
}

export async function removeClientNote(fd) {
  const user = await requireCan("clients");
  const n = await get("SELECT id, client_id, user_id FROM client_notes WHERE id = ?", int(fd, "id"));
  if (!n) redirect("/clients");
  if (n.user_id === user.id || user.role === "owner") await run("DELETE FROM client_notes WHERE id = ?", n.id);
  refresh();
  redirect(`/clients/${n.client_id}#notes`);
}
