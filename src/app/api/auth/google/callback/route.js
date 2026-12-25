import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSession } from "@/lib/auth";
import { get, run } from "@/lib/db";
import { finishGoogle, googleIsSetUp } from "@/lib/google";
import { APP_URL } from "@/lib/notify";

// Google sends people back here after they choose their account.
export async function GET(request) {
  if (!googleIsSetUp()) redirect("/login");
  const q = request.nextUrl.searchParams;
  const store = await cookies();
  const cookie = store.get("yenoh_desk_google")?.value;
  store.delete({ name: "yenoh_desk_google", path: "/api/auth/google" });
  if (q.get("error")) redirect("/login?google=stopped");
  const { email, error } = await finishGoogle({
    code: q.get("code"), state: q.get("state"), cookie, redirectUri: APP_URL() + "/api/auth/google/callback",
  });
  if (error) redirect(`/login?google=${error}`);
  const user = await get("SELECT id FROM users WHERE email = ? AND active = 1", email);
  if (!user) redirect("/login?google=nobody");
  await run("DELETE FROM login_attempts WHERE email = ?", email);
  await createSession(user.id);
  redirect("/");
}
