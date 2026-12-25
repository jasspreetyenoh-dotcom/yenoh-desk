import crypto from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { get, run } from "./db";
import { sha } from "./password";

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
    `SELECT u.id, u.name, u.email, u.role, u.job_title, u.emp_type, u.work_mode, u.doc_access, u.paper_access, u.created_at, u.must_change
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

export const isManager = (u) => u.role === "owner" || u.role === "lead";

export async function requireUser() {
  const u = await sessionUser();
  if (!u) redirect("/login");
  if (u.must_change) redirect("/welcome");
  return u;
}
export async function requireManager() {
  const u = await requireUser();
  if (!isManager(u)) redirect("/my-day");
  return u;
}
// Certificates and letters: the owner, and any lead the owner has given "Documents" access.
export const canDocuments = (u) => !!u && (u.role === "owner" || (u.role === "lead" && Number(u.doc_access) === 1));

export async function requireDocuments() {
  const u = await requireUser();
  if (!canDocuments(u)) redirect("/");
  return u;
}
// Proposals, agreements and invoices: the owner, and any lead the owner has given access. Offer letters hold
// someone's salary, so those are only for the owner.
export const canPapers = (u) => !!u && (u.role === "owner" || (u.role === "lead" && Number(u.paper_access) === 1));
export const canPaper = (u, kind) => (kind === "offer" ? u?.role === "owner" : canPapers(u));

export async function requirePapers() {
  const u = await requireUser();
  if (!canPapers(u)) redirect("/");
  return u;
}
export async function requireOwner() {
  const u = await requireUser();
  if (u.role !== "owner") redirect("/");
  return u;
}
