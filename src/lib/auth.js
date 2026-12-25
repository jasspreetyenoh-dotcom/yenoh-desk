import crypto from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { get, run } from "./db";
import { sha } from "./password";
import { can } from "./roles";

export { hashPassword, verifyPassword, firstPassword, NOBODY } from "./password";

const COOKIE = "yenoh_desk_session";
const DAYS = 30;

export async function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const expires = Date.now() + DAYS * 864e5;
  await run("DELETE FROM sessions WHERE expires_at < ?", Date.now());
  await run("INSERT INTO sessions(token_hash, user_id, expires_at) VALUES(?,?,?)", sha(token), userId, expires);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(expires),
  });
}
export async function destroySession() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) await run("DELETE FROM sessions WHERE token_hash = ?", sha(token));
  store.delete(COOKIE);
}

// Whoever is logged in, also someone who still has to choose their own password. Only the login and welcome pages
// use this. Everything else uses currentUser or the require... functions below.
export const sessionUser = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  return get(
    `SELECT u.id, u.name, u.email, u.role, u.job_title, u.emp_type, u.work_mode, u.access, u.created_at, u.must_change
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
    sha(token),
    Date.now()
  );
});

export async function currentUser() {
  const u = await sessionUser();
  return u && !u.must_change ? u : null;
}

export async function requireUser() {
  const u = await sessionUser();
  if (!u) redirect("/login");
  if (u.must_change) redirect("/welcome");
  return u;
}
// Only for people who may use this feature (see roles.js). Everyone else goes to their own first page.
export async function requireCan(feature) {
  const u = await requireUser();
  if (!can(u, feature)) redirect("/");
  return u;
}
export async function requireOwner() {
  const u = await requireUser();
  if (u.role !== "owner") redirect("/");
  return u;
}

export const canDocuments = (u) => can(u, "certificates");
export const requireDocuments = () => requireCan("certificates");
// Proposals, agreements and invoices. An offer letter holds someone's salary, so that kind is only for the owner.
export const canPapers = (u) => can(u, "papers");
export const canPaper = (u, kind) => (kind === "offer" ? u?.role === "owner" : canPapers(u));
export const requirePapers = () => requireCan("papers");
