import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { googleIsSetUp, startGoogle } from "@/lib/google";
import { APP_URL } from "@/lib/notify";

// "Sign in with Google" on the login page starts here.
export async function GET() {
  if (!googleIsSetUp()) redirect("/login");
  const { url, cookie } = startGoogle(APP_URL() + "/api/auth/google/callback");
  (await cookies()).set("yenoh_desk_google", cookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/google",
    maxAge: 600,
  });
  redirect(url);
}
