import { redirect } from "next/navigation";
import { connection } from "next/server";
import { get } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { mailIsSetUp } from "@/lib/emails";
import { googleIsSetUp } from "@/lib/google";
import AuthPage from "@/components/AuthPage";
import { LoginForm } from "@/components/AuthForms";

export const metadata = { title: "Log in · Yenoh Desk" };

const GOOGLE = {
  stopped: "You stopped the Google login. Try again, or use your password.",
  again: "The Google login took too long or was interrupted. Please try again.",
  down: "Google did not answer. Try again in a minute, or use your password.",
  nobody: "That Google account has no Desk login. Choose the Google account with the email the owner added you with.",
  address: "Desk only accepts Gmail and company Google accounts. Please use your password.",
};

export default async function LoginPage({ searchParams }) {
  await connection(); // always check the live database, never a page saved at build time
  const { n } = await get("SELECT COUNT(*) n FROM users");
  if (n === 0) redirect("/setup");
  if (await currentUser()) redirect("/");
  const { ok, google } = await searchParams;
  const canReset = mailIsSetUp();

  return (
    <AuthPage title="Log in">
      {GOOGLE[google] && <div className="msg err" role="alert">{GOOGLE[google]}</div>}
      {googleIsSetUp() && (
        <>
          {/* a plain link, not <Link>: Next must not open it ahead of time */}
          <a className="auth-google" href="/api/auth/google">
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
            Sign in with Google
          </a>
          <p className="auth-or"><span>or</span></p>
        </>
      )}
      <LoginForm canReset={canReset} note={ok === "reset" ? "Password changed. Log in with the new one." : null} />
      <p className="auth-foot">{canReset ? "No login yet? Ask the owner to add you." : "No login yet, or forgot your password? Ask the owner."}</p>
    </AuthPage>
  );
}
