import crypto from "node:crypto";

export const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString("hex") + ":" + crypto.scryptSync(pw, salt, 64).toString("hex");
}
export function verifyPassword(pw, stored) {
  const [s, h] = String(stored).split(":");
  if (!s || !h) return false;
  const a = Buffer.from(h, "hex");
  const b = crypto.scryptSync(pw, Buffer.from(s, "hex"), 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// A first password for a new person, without letters and numbers that look alike.
export const firstPassword = () =>
  Array.from({ length: 12 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[crypto.randomInt(31)]).join("").replace(/(.{4})(?=.)/g, "$1-");

// Checked when nobody has the email, so a wrong email takes as long as a wrong password and the wait gives
// nothing away. No password matches it.
export const NOBODY = "00".repeat(16) + ":" + "00".repeat(64);
