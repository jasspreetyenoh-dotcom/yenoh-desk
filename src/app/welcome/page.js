import { redirect } from "next/navigation";
import { sessionUser } from "@/lib/auth";
import { logout } from "@/app/actions";
import AuthPage from "@/components/AuthPage";
import { NewPasswordForm } from "@/components/AuthForms";

export const metadata = { title: "Welcome · Yenoh Desk" };

// The first login with the password from the activation email. Nothing else in Desk opens before this is done.
export default async function WelcomePage() {
  const user = await sessionUser();
  if (!user) redirect("/login");
  if (!user.must_change) redirect("/");
  return (
    <AuthPage title={`Welcome, ${user.name}`} sub="Choose your own password. The one from the email stops working.">
      <NewPasswordForm email={user.email} />
      <form action={logout} className="auth-foot"><button className="linkbtn">Not you? Log out</button></form>
    </AuthPage>
  );
}
