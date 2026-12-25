"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { login } from "@/app/actions";
import { askResetLink, chooseFirstPassword, chooseNewPassword } from "@/app/login-actions";

// Sends the form and keeps the answer. Every answer also stops the loading bar (NavProgress.js).
function useAnswer(send) {
  const [state, action] = useActionState(send, {});
  useEffect(() => {
    window.dispatchEvent(new Event("desk:answered"));
  }, [state]);
  return [state, action];
}

const Problem = ({ children }) => (children ? <div className="msg err" role="alert">{children}</div> : null);

function Send({ children, wait }) {
  const { pending } = useFormStatus();
  return <button className="btn auth-go" disabled={pending}>{pending ? wait : children}</button>;
}

function Email({ value }) {
  return (
    <div className="fld">
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" required maxLength={120} autoComplete="username" defaultValue={value} />
    </div>
  );
}

export function PasswordField({ label, autoComplete, minLength }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="fld">
      <label htmlFor="password">{label}</label>
      <div className="auth-pass">
        <input
          id="password" name="password" type={shown ? "text" : "password"} required minLength={minLength}
          autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        />
        <button type="button" aria-pressed={shown} aria-label="Show password" onClick={() => setShown(!shown)}>{shown ? "Hide" : "Show"}</button>
      </div>
    </div>
  );
}

export function LoginForm({ canReset, note }) {
  const [state, action] = useAnswer(login);
  return (
    <form action={action}>
      {note && !state.error && <div className="msg ok" role="status">{note}</div>}
      <Problem>{state.error}</Problem>
      <Email value={state.email} />
      <PasswordField label="Password" autoComplete="current-password" />
      <Send wait="Logging in…">Log in</Send>
      {/* last, so Tab goes from the email to the password to the button */}
      {canReset && <p className="auth-forgot"><Link href="/forgot">Forgot password?</Link></p>}
    </form>
  );
}

export function ForgotForm() {
  const [state, action] = useAnswer(askResetLink);
  if (state.sent) {
    return (
      <div className="msg ok" role="status">
        <p>If <b>{state.sent}</b> has a Desk login, a link is on its way.</p>
        <p>It works once, for 30 minutes. If you do not see it in a few minutes, look in Spam, or ask the owner to set a new password for you.</p>
      </div>
    );
  }
  return (
    <form action={action}>
      <Problem>{state.error}</Problem>
      <Email />
      <Send wait="Sending…">Email me a link</Send>
    </form>
  );
}

// With the token from a "Forgot password" link, or without one at the first login.
export function NewPasswordForm({ token, email }) {
  const [state, action] = useAnswer(token ? chooseNewPassword : chooseFirstPassword);
  if (state.old) return <OldLink />;
  return (
    <form action={action}>
      <Problem>{state.error}</Problem>
      {token && <input type="hidden" name="token" value={token} />}
      {/* so the browser saves the new password under the right email */}
      <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
      <PasswordField label="New password (8 characters or more)" autoComplete="new-password" minLength={8} />
      <Send wait="Saving…">{token ? "Save new password" : "Save and open Desk"}</Send>
    </form>
  );
}

export const OldLink = () => (
  <>
    <Problem>This link is too old or was already used.</Problem>
    <Link href="/forgot" className="btn auth-go">Get a new link</Link>
  </>
);
