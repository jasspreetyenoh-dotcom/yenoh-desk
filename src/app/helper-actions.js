"use server";

// The AI helper: "Do it" under a draft, and the owner's settings.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { run } from "@/lib/db";
import { requireOwner, requireUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { WHO, mayUseHelper } from "@/lib/helper";
import { MOST_TASKS } from "@/lib/helperRules";
import { cleanEmail } from "@/lib/emails";
import { clientsToPick } from "@/lib/clients";
import { readTask } from "@/lib/tasks";
import { saveClient, saveTasks } from "@/lib/newWork";

const line = (v, max) => String(v ?? "").trim().slice(0, max);
const num = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
const count = (n) => `${n} ${n === 1 ? "task" : "tasks"}`;

// Saves the draft as it is on the screen now, so with everything the person changed in it. It is checked from the
// start, exactly like the normal forms: that Claude wrote it, or that it was on the screen, counts for nothing.
// id is the message it came from. Each one can be saved once, so pressing twice does not make everything twice.
export async function saveDraft(id, draft) {
  const user = await requireUser();
  if (!(await mayUseHelper(user))) return { error: "The helper is not switched on for you." };
  const lines = Array.isArray(draft?.tasks) ? draft.tasks.slice(0, MOST_TASKS) : [];
  if (lines.length && !can(user, "ask")) return { error: "You cannot give out tasks." };
  const tasks = await Promise.all(
    lines.map((t) =>
      readTask({
        title: line(t?.title, 160), details: line(t?.details, 1000), serviceId: num(t?.service), personId: num(t?.person),
        due: line(t?.due, 10), priority: t?.priority, source: "Internal",
      })
    )
  );
  if (tasks.includes(null)) return { error: `Task ${tasks.indexOf(null) + 1} still needs a title, service, person or date.` };
  const once = async (tx) =>
    (await tx.run("UPDATE helper_use SET status = 'saved' WHERE id = ? AND user_id = ? AND status = 'answered'", num(id), user.id)).changes === 1;
  const again = { error: "This one is already done." };

  if (draft?.client) {
    if (!can(user, "clients")) return { error: "You cannot add clients." };
    const c = { name: line(draft.client.name, 120), contact: line(draft.client.contact, 200), email: line(draft.client.email, 254) };
    if (!c.name) return { error: "Enter the client's name." };
    if (c.email && !cleanEmail(c.email)) return { error: "That email address is not right." };
    const services = Array.isArray(draft.client.services) ? draft.client.services.map(num) : [];
    const made = await saveClient(user, { ...c, services, tasks }, once);
    if (made.same) return { error: `There is already a client called ${made.same.name}.` };
    if (made.stopped) return again;
    revalidatePath("/", "layout");
    return { done: `${c.name} is added${tasks.length ? `, with ${count(tasks.length)}` : ""}.`, link: `/clients/${made.id}` };
  }

  if (!tasks.length) return { error: "There is nothing to do in here." };
  const mine = await clientsToPick(user);
  const list = tasks.map((task, i) => ({ task, client: mine.find((c) => c.id === num(lines[i].client)) }));
  const missing = list.findIndex((x) => !x.client);
  if (missing >= 0) return { error: `Pick a client for task ${missing + 1}.` };
  if (!(await saveTasks(user, list, once))) return again;
  revalidatePath("/", "layout");
  const one = new Set(list.map((x) => x.client.id)).size === 1 ? list[0].client : null;
  return { done: `${count(list.length)} added${one ? ` for ${one.name}` : ""}.`, link: one && can(user, "clients") ? `/clients/${one.id}` : "/tasks" };
}

export async function saveHelperSettings(fd) {
  await requireOwner();
  const who = Object.hasOwn(WHO, String(fd.get("who"))) ? String(fd.get("who")) : "owner";
  const limit = Math.round(Number(fd.get("limit")));
  if (!(limit >= 10 && limit <= 10000)) redirect("/helper?error=1");
  await run(
    "INSERT INTO helper_settings(id, who, month_limit) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET who = excluded.who, month_limit = excluded.month_limit",
    who, limit
  );
  revalidatePath("/", "layout");
  redirect("/helper?saved=1");
}
