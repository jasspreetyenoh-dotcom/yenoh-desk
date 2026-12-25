// "Forgot password": a link by email that works once, for 30 minutes.
// Only a hash of the link's secret is stored, so a copy of the database cannot be used to log in.
import crypto from "node:crypto";
import { get, run, transaction } from "./db.js";
import { hashPassword, sha } from "./password.js";

export const RESET_MINUTES = 30;
const HOUR = 36e5;

const FIND = `SELECT u.id, u.name, u.email FROM password_resets r JOIN users u ON u.id = r.user_id
  WHERE r.token_hash = ? AND r.expires_at > ? AND u.active = 1`;
const looksRight = (token) => /^[\w-]{43}$/.test(String(token ?? ""));

// The person and the secret for their link. Null when nobody has this email, or when they already asked
// 3 times this hour or 5 times today, so nobody can fill someone's mailbox or use up the day's emails.
export async function makeReset(email) {
  const now = Date.now();
  await run("DELETE FROM password_resets WHERE created_at < ?", now - 24 * HOUR);
  const user = await get("SELECT id, name, email FROM users WHERE email = ? AND active = 1", email);
  if (!user) return null;
  const token = crypto.randomBytes(32).toString("base64url");
  const made = await run(
    `INSERT INTO password_resets(token_hash, user_id, created_at, expires_at) SELECT ?1, ?2, ?3, ?4
     WHERE (SELECT COUNT(*) FROM password_resets WHERE user_id = ?2 AND created_at > ?5) < 3
       AND (SELECT COUNT(*) FROM password_resets WHERE user_id = ?2) < 5`,
    sha(token), user.id, now, now + RESET_MINUTES * 6e4, now - HOUR
  );
  return made.changes ? { ...user, token } : null;
}

// Whose link this is, or null when it is old, used or wrong. Looking does not use it up: some mail programs
// open links by themselves to check them.
export const findReset = (token) => (looksRight(token) ? get(FIND, sha(token), Date.now()) : null);

// Sets the password, logs the person out everywhere and ends all their links. Null when the link is not good.
export async function finishReset(token, password) {
  if (!(await findReset(token))) return null;
  const hash = hashPassword(password);
  return transaction(async (tx) => {
    const user = await tx.get(FIND, sha(token), Date.now()); // again inside, so one link cannot be used twice at once
    if (!user) return null;
    await tx.batch([
      { sql: "UPDATE users SET pass_hash = ?, must_change = 0 WHERE id = ?", args: [hash, user.id] },
      { sql: "DELETE FROM password_resets WHERE user_id = ?", args: [user.id] },
      { sql: "DELETE FROM sessions WHERE user_id = ?", args: [user.id] },
      { sql: "DELETE FROM login_attempts WHERE email = ?", args: [user.email] },
    ]);
    return user;
  });
}
