// Notifications: always saved for the in-app bell, and also emailed when email is set up.
//
// Email is optional. It switches on when RESEND_API_KEY and MAIL_FROM are set (see .env.example).
// Without them, Desk still works and the bell still fills up.
import { after } from "next/server";
import { all, get, run } from "./db";
import { today } from "./time";
import { isOn, logEmail, mailIsSetUp, post, roomForAlerts } from "./emails";
import { can } from "./roles";

export const APP_URL = () => (process.env.APP_URL || "https://desk.yenoh.in").replace(/\/$/, "");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const FOOT = "You can turn these emails off on the Account page in Desk.";
export async function sendEmail({ to, subject, text, link, button = "Open Yenoh Desk", foot = FOOT }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from || !to) return { ok: false, error: "Email is not set up" };
  const url = link ? APP_URL() + link : APP_URL();
  // Its own white background, or the dark text cannot be read in a mail app with a dark theme.
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#FFFFFF;color:#1E1E1E">
    <h2 style="margin:0 0 12px;font-size:20px">${esc(subject)}</h2>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.5;white-space:pre-line">${esc(text)}</p>
    <a href="${esc(url)}" style="display:inline-block;background:#F6C000;color:#1E1E1E;text-decoration:none;font-weight:bold;padding:10px 22px;border:2px solid #1E1E1E;border-radius:8px">${esc(button)}</a>
    <p style="margin:24px 0 0;font-size:12px;color:#777">${esc(foot)}</p>
  </div>`;
  // The header lets the Inbox recognise Desk's own alerts, so they never come back in as mail.
  return post({ from, to: [to], subject, text: `${text}\n\n${url}`, html, headers: { "X-Yenoh-Desk": "alert" } });
}

// notify(userIds, { kind, title, body, link })
//   Saves one notification per person for the bell, then emails the ones who have email on.
//   Emails are sent after the page has responded, so nobody waits for them.
//   Pass email: false for things that should only show in the bell.
export async function notify(userIds, { kind, title, body = "", link = "", email = true }) {
  const ids = [...new Set([].concat(userIds).filter(Boolean))];
  if (ids.length === 0) return;
  const day = today();
  for (const id of ids) {
    await run(
      "INSERT INTO notifications(user_id, kind, title, body, link, day, created_at) VALUES(?,?,?,?,?,?,?)",
      id, kind, title, body, link, day, Date.now()
    );
  }
  if (!email || !mailIsSetUp() || !(await isOn(kind))) return;
  const people = await all(
    `SELECT email FROM users WHERE active = 1 AND email_notify = 1 AND id IN (${ids.map(() => "?").join(",")})`,
    ...ids
  );
  after(async () => {
    for (const p of people) {
      // One person's problem must not stop the others.
      try {
        const mail = { kind, to: p.email, subject: title };
        if (!(await roomForAlerts())) {
          await logEmail({ ...mail, status: "limit" }); // the bell still has it
          continue;
        }
        const r = await sendEmail({ to: p.email, subject: title, text: body || title, link });
        await logEmail({ ...mail, status: r.ok ? "sent" : "failed", error: r.error, resendId: r.id });
      } catch (e) {
        console.error("Alert email problem:", e.message);
      }
    }
  });
}

// Everyone who may use a feature (see roles.js), for example "leads". They are the ones to tell about it.
export async function peopleWho(feature, exceptUserId = 0) {
  const rows = await all("SELECT id, role, access FROM users WHERE active = 1 AND id != ?", exceptUserId);
  return rows.filter((u) => can(u, feature)).map((u) => u.id);
}

export const ownerIds = async (exceptUserId = 0) =>
  (await all("SELECT id FROM users WHERE active = 1 AND role = 'owner' AND id != ?", exceptUserId)).map((r) => r.id);

export const unreadCount = async (userId) =>
  (await get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0", userId)).n;
