"use server";

import { redirect } from "next/navigation";
import { createSession, hashPassword, sessionUser, verifyPassword } from "@/lib/auth";
import { get, transaction } from "@/lib/db";
import { after } from "next/server";
import { cleanEmail, logEmail, mailIsSetUp } from "@/lib/emails";
import { notify, sendEmail } from "@/lib/notify";
import { finishReset, makeReset, RESET_MINUTES } from "@/lib/reset";

// Says the same, and takes the same time, whether or not somebody has this email.
// Otherwise a stranger could find out who works here.
export async function askResetLink(_, fd) {
  const email = cleanEmail(fd.get("email"));
  if (!email) return { error: "Enter your email address." };
  if (!mailIsSetUp()) return { error: "Desk cannot send email yet. Ask the owner for a new password." };
  after(async () => {
    try {
      const reset = await makeReset(email);
      if (!reset) return;
      const mail = { to: reset.email, subject: "Choose a new Desk password" };
      const r = await sendEmail({
        ...mail,
        text: `Hi ${reset.name},\n\nSomeone asked for a new password for your Yenoh Desk login. Use this link in the next ${RESET_MINUTES} minutes. It works once.\n\nIf this was not you, ignore this email. Your password stays the same.`,
        link: `/reset/${reset.token}`,
        button: "Choose a new password",
        foot: "You got this because your email was typed on the Desk login page.",
      });
      await logEmail({ ...mail, kind: "password-reset", status: r.ok ? "sent" : "failed", error: r.error, resendId: r.id });
    } catch (e) {
      console.error("Password email problem:", e.message);
    }
  });
  return { sent: email };
}

// The first login: the password from the activation email is replaced by the person's own.
export async function chooseFirstPassword(_, fd) {
  const user = await sessionUser();
  if (!user) redirect("/login");
  if (!user.must_change) redirect("/");
  const password = String(fd.get("password") ?? "");
  if (password.length < 8) return { error: "Use 8 characters or more." };
  const { pass_hash } = await get("SELECT pass_hash FROM users WHERE id = ?", user.id);
  if (verifyPassword(password, pass_hash)) return { error: "That is the password from the email. Choose a different one." };
  const hash = hashPassword(password);
  await transaction((tx) =>
    tx.batch([
      { sql: "UPDATE users SET pass_hash = ?, must_change = 0 WHERE id = ?", args: [hash, user.id] },
      { sql: "DELETE FROM sessions WHERE user_id = ?", args: [user.id] },
      { sql: "DELETE FROM password_resets WHERE user_id = ?", args: [user.id] },
    ])
  );
  await createSession(user.id);
  redirect("/");
}

export async function chooseNewPassword(_, fd) {
  const token = String(fd.get("token") ?? "");
  const password = String(fd.get("password") ?? "");
  if (password.length < 8) return { error: "Use 8 characters or more." };
  const user = await finishReset(token, password);
  if (!user) return { old: true };
  await notify(user.id, { kind: "account", title: "Your Desk password was changed", body: "It was changed with a link sent to your email. If this was not you, tell the owner now.", link: "/account" });
  redirect("/login?ok=reset");
}
