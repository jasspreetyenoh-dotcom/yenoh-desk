"use server";

// What the owner sets about people on the Team page: their role, and what they can open (see src/lib/roles.js).
// Adding someone, their details and their password are in actions.js.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { get, run } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { audit } from "@/lib/documents/service";
import { notify } from "@/lib/notify";
import { FEATURES, GIVEN, accessFor, can, roleName } from "@/lib/roles";

export async function setAccess(fd) {
  const owner = await requireOwner();
  const u = await get("SELECT id, name, role, access, active FROM users WHERE id = ?", Number(fd.get("id")) || 0);
  if (!u || u.role === "owner") redirect("/team");
  const role = String(fd.get("role") ?? "");
  if (!GIVEN.includes(role)) redirect(`/team/${u.id}`);
  const now = { role, access: accessFor(role, fd.getAll("can").map(String)) };
  await run("UPDATE users SET role = ?, access = ? WHERE id = ?", now.role, now.access, u.id);
  // Certificates keep their own record of who could make them.
  if (can(now, "certificates") !== can(u, "certificates")) {
    await audit("access", u.id, can(now, "certificates") ? "documents access given" : "documents access removed", owner.id, u.name);
  }
  const changed = Object.keys(FEATURES).some((f) => can(now, f) !== can(u, f));
  if (u.active && (role !== u.role || changed)) {
    await notify(u.id, {
      kind: "account",
      title: role !== u.role ? `Your role in Desk is now ${roleName(role)}` : "What you can open in Desk changed",
      body: `${owner.name} changed it. ${changed ? "The menu shows what you can open now." : "You can open the same things as before."}`,
      link: "/",
    });
  }
  revalidatePath("/", "layout");
  redirect(`/team/${u.id}?saved=1`);
}
