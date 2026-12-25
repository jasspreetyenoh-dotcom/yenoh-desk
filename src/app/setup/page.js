import { redirect } from "next/navigation";
import { connection } from "next/server";
import { get } from "@/lib/db";
import { setupOwner } from "@/app/actions";
import AuthPage from "@/components/AuthPage";
import { PasswordField } from "@/components/AuthForms";

export const metadata = { title: "Set up · Yenoh Desk" };

const ERRORS = {
  details: "Enter your name and a valid email.",
  password: "The password must be at least 8 characters.",
};

// Shown only once, when the desk has no accounts yet.
export default async function SetupPage({ searchParams }) {
  await connection(); // always check the live database, never a page saved at build time
  const { n } = await get("SELECT COUNT(*) n FROM users");
  if (n > 0) redirect("/login");
  const { error } = await searchParams;

  return (
    <AuthPage title="Create the owner account" sub="This is the first account. It can add the team and see everything.">
      {ERRORS[error] && <div className="msg err" role="alert">{ERRORS[error]}</div>}
      <form action={setupOwner}>
        <div className="fld">
          <label htmlFor="name">Your name</label>
          <input id="name" name="name" type="text" required maxLength={80} autoComplete="name" />
        </div>
        <div className="fld">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required autoComplete="username" />
        </div>
        <PasswordField label="Password (8 characters or more)" autoComplete="new-password" minLength={8} />
        <button className="btn auth-go">Create account</button>
      </form>
    </AuthPage>
  );
}
