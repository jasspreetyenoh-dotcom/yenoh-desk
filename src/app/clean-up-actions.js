"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { backupOf, cleanUp, planCleanUp, readPicked } from "@/lib/cleanup";
import { nowTime, today } from "@/lib/time";

export async function checkCleanUp(picked) {
  const owner = await requireOwner();
  return planCleanUp(readPicked(picked), owner.id);
}

export async function backupCleanUp(picked) {
  const owner = await requireOwner();
  return { ...(await backupOf(readPicked(picked), owner.id)), name: `yenoh-desk-backup-${today()}-${nowTime().replace(":", "")}.json` };
}

export async function runCleanUp(picked, key) {
  const owner = await requireOwner();
  const r = await cleanUp(readPicked(picked), String(key ?? ""), owner.id);
  if (r.ok) revalidatePath("/", "layout");
  return r;
}
