"use server";

// What the person with the private link can do. No login: the link itself is the key (144 random bits).
import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { run } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { today } from "@/lib/time";
import { canAnswer } from "@/lib/papers/kinds";
import { logPaper, makeSignedCopy, paperByToken, saveAnswer, tellTeam } from "@/lib/papers/service";

const str = (fd, k, max) => String(fd.get(k) ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, max);

export async function answerPaper(fd) {
  const token = str(fd, "token", 40), p = await paperByToken(token);
  if (!p) redirect("/p/unknown");
  const back = (q = "") => redirect(`/p/${token}${q}`);
  if (!canAnswer(p, today())) back();
  const status = str(fd, "answer", 20);
  if (!["accepted", "changes", "declined"].includes(status)) back();
  const name = str(fd, "name", 80).replace(/\s+/g, " "), note = str(fd, "note", 1000);
  if (status === "accepted" && (name.length < 2 || fd.get("agree") !== "on")) back("?missing=name#answer");
  if (status === "changes" && !note) back("?missing=note#answer");
  const done = await saveAnswer(p, { status, name, note });
  if (done && status === "accepted") after(() => makeSignedCopy(p.id).catch((e) => console.error("Signed copy failed", e)));
  revalidatePath("/", "layout");
  back("?thanks=1");
}

// Called by the page once it is really open in a browser, so a WhatsApp link preview does not count.
export async function markOpened(token) {
  const p = await paperByToken(String(token));
  if (!p || p.opened_at || p.status !== "sent" || (await currentUser())) return;
  const r = await run("UPDATE papers SET opened_at = ? WHERE id = ? AND opened_at IS NULL", Date.now(), p.id);
  if (!r.changes) return;
  await logPaper({ run }, p.id, "Opened by them for the first time");
  await tellTeam(p, `${p.name} opened ${p.kind === "invoice" ? "invoice" : "the paper"} ${p.number}`, "They opened the link for the first time.");
}
