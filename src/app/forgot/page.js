import Link from "next/link";
import { connection } from "next/server";
import AuthPage from "@/components/AuthPage";
import { ForgotForm } from "@/components/AuthForms";

export const metadata = { title: "Forgot password · Yenoh Desk" };

export default async function ForgotPage() {
  await connection(); // the greeting follows the clock
  return (
    <AuthPage title="Forgot password" sub="Type your Desk email. We send you a link to choose a new password.">
      <ForgotForm />
      <p className="auth-foot"><Link href="/login">Back to log in</Link></p>
    </AuthPage>
  );
}
