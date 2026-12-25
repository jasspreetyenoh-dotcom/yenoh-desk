"use server";

import { redirect } from "next/navigation";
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

export async function chooseNewPassword(_, fd) {
  const token = String(fd.get("token") ?? "");
  const password = String(fd.get("password") ?? "");
  if (password.length < 8) return { error: "Use 8 characters or more." };
  const user = await finishReset(token, password);
  if (!user) return { old: true };
  await notify(user.id, { kind: "account", title: "Your Desk password was changed", body: "It was changed with a link sent to your email. If this was not you, tell the owner now.", link: "/account" });
  redirect("/login?ok=reset");
}
