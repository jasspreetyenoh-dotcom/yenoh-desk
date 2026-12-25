import Link from "next/link";
import { findReset } from "@/lib/reset";
import AuthPage from "@/components/AuthPage";
import { NewPasswordForm, OldLink } from "@/components/AuthForms";

// The address holds the secret, so it is never passed on to other sites.
export const metadata = { title: "New password · Yenoh Desk", referrer: "same-origin" };

export default async function ResetPage({ params }) {
  const { token } = await params;
  const user = await findReset(token);
  return (
    <AuthPage title="New password" sub={user ? `For ${user.email}. You will be logged out on all your devices.` : null}>
      {user ? <NewPasswordForm token={token} email={user.email} /> : <OldLink />}
      <p className="auth-foot"><Link href="/login">Back to log in</Link></p>
    </AuthPage>
  );
}
