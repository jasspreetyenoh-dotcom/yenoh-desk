"use server";

// Changes people make to website samples (see src/lib/samples.js).
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { get, run } from "@/lib/db";
import { requireCan, hashPassword } from "@/lib/auth";
import { isDate } from "@/lib/time";
import { syncSamples } from "@/lib/samples";

const str = (fd, k, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const int = (fd, k) => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const back = (id, q = "") => {
  revalidatePath("/samples", "layout");
  redirect(`/samples/${id}${q}`);
};

export async function refreshSamples() {
  await requireCan("samples");
  const r = await syncSamples();
  revalidatePath("/samples");
  redirect(r.ok ? "/samples?synced=1" : "/samples?syncerror=1");
}

export async function updateSample(fd) {
  await requireCan("samples");
  const id = int(fd, "id");
  const s = id && (await get("SELECT * FROM samples WHERE id = ?", id));
  if (!s) redirect("/samples");

  const title = str(fd, "title", 120) || s.slug;
  const clientId = int(fd, "client_id");
  const client = clientId ? await get("SELECT id FROM clients WHERE id = ?", clientId) : null;
  const expires = str(fd, "expires_on", 10);
  if (expires && !isDate(expires)) back(id, "?error=date");

  let pinHash = s.pin_hash;
  const pin = str(fd, "pin", 40);
  if (fd.get("remove_pin") === "on") pinHash = "";
  else if (pin) {
    if (pin.length < 4 || pin.length > 20) back(id, "?error=pin");
    pinHash = hashPassword(pin);
  }

  await run(
    "UPDATE samples SET title = ?, client_id = ?, active = ?, expires_on = ?, pin_hash = ?, note = ? WHERE id = ?",
    title, client ? client.id : null, fd.get("active") === "on" ? 1 : 0, expires, pinHash, str(fd, "note", 1000), id
  );
  if (pinHash !== s.pin_hash) await run("DELETE FROM sample_unlock_fails WHERE sample_id = ?", id);
  back(id, "?saved=1");
}

export async function setCommentDone(fd) {
  const user = await requireCan("samples");
  const id = int(fd, "id");
  const c = id && (await get("SELECT sample_id FROM sample_comments WHERE id = ?", id));
  if (!c) redirect("/samples");
  const done = fd.get("done") === "1";
  await run(
    "UPDATE sample_comments SET resolved = ?, resolved_by = ?, resolved_at = ? WHERE id = ?",
    done ? 1 : 0, done ? user.id : null, done ? Date.now() : null, id
  );
  back(c.sample_id);
}

export async function clearApproval(fd) {
  await requireCan("samples");
  const id = int(fd, "id");
  await run("UPDATE samples SET approved_at = NULL, approved_name = '', approved_note = '' WHERE id = ?", id);
  back(id, "?saved=1");
}

export async function setArchived(fd) {
  await requireCan("samples");
  const id = int(fd, "id");
  const archived = fd.get("archived") === "1";
  await run("UPDATE samples SET archived = ? WHERE id = ?", archived ? 1 : 0, id);
  if (archived) {
    revalidatePath("/samples", "layout");
    redirect("/samples?archived=1");
  }
  back(id, "?saved=1");
}
