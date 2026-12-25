// Forgot password and Sign in with Google, on a throwaway database.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-login-"));
process.env.DESK_DATA_DIR = dir;
const { run, all, get } = await import("../src/lib/db.js");
const { hashPassword, verifyPassword, firstPassword, NOBODY } = await import("../src/lib/password.js");
const { makeReset, findReset, finishReset } = await import("../src/lib/reset.js");
const { readToken, startGoogle } = await import("../src/lib/google.js");
after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });

const person = async (name, active = 1) =>
  (await run("INSERT INTO users(name, email, pass_hash, active, created_at) VALUES(?,?,?,?,?)", name, `${name}@example.test`, hashPassword("old-password"), active, "2026-12-01")).id;
const id = {};
before(async () => { for (const k of ["asha", "ravi", "many", "once"]) id[k] = await person(k); id.left = await person("left", 0); });
const opens = async (name, pw) => verifyPassword(pw, (await get("SELECT pass_hash FROM users WHERE id = ?", id[name])).pass_hash);

test("a link changes only that person's password, logs them out, and works once", async () => {
  for (const k of ["asha", "ravi"]) await run("INSERT INTO sessions(token_hash, user_id, expires_at) VALUES(?,?,?)", `s-${k}`, id[k], Date.now() + 1e6);
  await run("INSERT INTO login_attempts(email, count, last) VALUES('asha@example.test', 5, ?)", Date.now());
  const first = await makeReset("asha@example.test"), second = await makeReset("asha@example.test"), other = await makeReset("ravi@example.test");
  assert.equal((await findReset(first.token)).id, id.asha);
  assert.equal((await findReset(first.token)).id, id.asha, "looking does not use it up");
  assert.equal((await finishReset(first.token, "new-password")).id, id.asha);
  assert.ok(await opens("asha", "new-password")); assert.ok(!(await opens("asha", "old-password"))); assert.ok(await opens("ravi", "old-password"));
  assert.deepEqual((await all("SELECT user_id FROM sessions")).map((s) => s.user_id), [id.ravi]);
  assert.equal(await get("SELECT * FROM login_attempts WHERE email = 'asha@example.test'"), null);
  for (const t of [first.token, second.token]) assert.equal(await finishReset(t, "third-password"), null, "used, and so is every other link of theirs");
  assert.ok(await opens("asha", "new-password")); assert.ok(await findReset(other.token));
});

test("the secret itself is not in the database", async () => {
  const { token } = await makeReset("ravi@example.test");
  assert.ok(!JSON.stringify(await all("SELECT * FROM password_resets")).includes(token));
});

test("old links, wrong links and people who left get nothing", async () => {
  const { token } = await makeReset("ravi@example.test");
  await run("UPDATE password_resets SET expires_at = ?", Date.now() - 1);
  assert.equal(await finishReset(token, "new-password"), null);
  for (const t of [null, undefined, "", "x", token + "x", "' OR 1=1 --", ["a"], "A".repeat(43)]) assert.equal(await finishReset(t, "new-password"), null);
  assert.equal(await makeReset("left@example.test"), null); assert.equal(await makeReset("stranger@example.test"), null);
  await run("INSERT INTO password_resets(token_hash, user_id, created_at, expires_at) VALUES('x', ?, ?, ?)", id.left, Date.now(), Date.now() + 1e6);
  assert.ok(await opens("ravi", "old-password")); assert.ok(await opens("left", "old-password"));
  const made = await makeReset("many@example.test"); await run("UPDATE users SET active = 0 WHERE id = ?", id.many);
  assert.equal(await finishReset(made.token, "new-password"), null, "left after asking"); await run("UPDATE users SET active = 1 WHERE id = ?", id.many);
  await run("DELETE FROM password_resets WHERE user_id = ?", id.many);
});

test("3 links an hour and 5 a day, for each person", async () => {
  const ask = async (n) => (await Promise.all(Array.from({ length: n }, () => makeReset("many@example.test")))).filter(Boolean).length;
  assert.equal(await ask(6), 3);
  await run("UPDATE password_resets SET created_at = created_at - 3700000 WHERE user_id = ?", id.many);
  assert.equal(await ask(6), 2);
  await run("UPDATE password_resets SET created_at = created_at - 90000000 WHERE user_id = ?", id.many);
  assert.equal(await ask(1), 1);
});

test("one link used twice at the same moment works once", async () => {
  const { token } = await makeReset("once@example.test");
  const done = await Promise.allSettled([finishReset(token, "password-a"), finishReset(token, "password-b")]);
  assert.equal(done.filter((d) => d.value).length, 1);
});

test("first passwords are random, long enough and easy to read", () => {
  const l = Array.from({ length: 500 }, firstPassword);
  for (const p of l) assert.match(p, /^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/);
  assert.equal(new Set(l).size, 500);
});

test("a reset link also ends the first password", async () => {
  await run("UPDATE users SET must_change = 1 WHERE id IN (?, ?)", id.once, id.ravi);
  await finishReset((await makeReset("once@example.test")).token, "my-own-password");
  assert.equal((await get("SELECT must_change FROM users WHERE id = ?", id.once)).must_change, 0);
  assert.equal((await get("SELECT must_change FROM users WHERE id = ?", id.ravi)).must_change, 1);
});

test("nobody's password", () => { for (const p of ["", "0", "old-password", NOBODY]) assert.equal(verifyPassword(p, NOBODY), false); });

const now = 1_800_000_000_000, want = { nonce: "n1", clientId: "desk", now };
const good = { iss: "https://accounts.google.com", aud: "desk", nonce: "n1", exp: now / 1000 + 60, email: "Asha@Gmail.com", email_verified: true };
const token = (t) => `h.${Buffer.from(JSON.stringify(t)).toString("base64url")}.s`;

test("Google: only a fresh answer meant for Desk is accepted", () => {
  assert.deepEqual(readToken(token(good), want), { email: "asha@gmail.com" });
  for (const bad of [{ iss: "https://evil.test" }, { iss: undefined }, { aud: "other-app" }, { aud: ["desk"] }, { nonce: "n2" }, { nonce: undefined }, { exp: now / 1000 - 1 }, { exp: undefined }])
    assert.deepEqual(readToken(token({ ...good, ...bad }), want), { error: "again" }, JSON.stringify(bad));
  for (const junk of [undefined, "", "a", "a.b.c", token(null), token("x")]) assert.deepEqual(readToken(junk, want), { error: "again" });
  assert.deepEqual(readToken(token({ ...good, nonce: undefined }), { ...want, nonce: undefined }), { error: "again" });
});

test("Google: only addresses Google vouches for", () => {
  assert.deepEqual(readToken(token({ ...good, email: "a@yenoh.in", hd: "yenoh.in" }), want), { email: "a@yenoh.in" });
  for (const bad of [{ email: "a@yenoh.in" }, { email_verified: false }, { email_verified: "true" }, { email: undefined }, { email: "a@gmail.com.evil.test" }, { email: "a@notgmail.com" }])
    assert.deepEqual(readToken(token({ ...good, ...bad }), want), { error: "address" }, JSON.stringify(bad));
});

test("Google: the secrets stay in the cookie", () => {
  process.env.GOOGLE_CLIENT_ID = "desk"; process.env.GOOGLE_CLIENT_SECRET = "hidden";
  const { url, cookie } = startGoogle("https://desk.example.test/cb"), [state, nonce, verifier] = cookie.split("."), q = new URL(url).searchParams;
  assert.equal(new URL(url).origin, "https://accounts.google.com"); assert.equal(q.get("state"), state); assert.equal(q.get("nonce"), nonce);
  assert.ok(!url.includes(verifier) && !url.includes("hidden")); assert.notEqual(startGoogle("https://desk.example.test/cb").cookie, cookie);
});
