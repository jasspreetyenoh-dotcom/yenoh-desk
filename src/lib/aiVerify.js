// Runs the AI face check for one check-in or check-out and decides what happens next.
//  - Sure it is them  -> the day is marked "Verified by AI". Nobody has to do anything.
//  - Not sure         -> the day stays unchecked and the owner and people who check attendance are told to look.
// A person's decision always wins: once someone clicks Verified or Not them, the AI leaves it alone.
import { get, run } from "./db";
import { aiEnabled, compareFaces } from "./faceCheck";
import { notify, peopleWho } from "./notify";
import { fmtDate } from "./time";

const isMatch = (v) => v.startsWith("match");

const REASON = {
  unsure: (s) => `It looks similar to the reference photo, but the AI is not sure (${Math.round(s)}%).`,
  nomatch: (s) => `It does not look like the reference photo (${Math.round(s)}% similar).`,
  noface: () => "The AI could not find a clear face in the photo.",
  error: () => "The AI check could not run.",
};

export async function runAiCheck(userId, date, kind) {
  if (!aiEnabled()) return;
  const col = kind === "in" ? "in" : "out"; // fixed words only, never user input
  const row = await get(`SELECT ${col}_photo_id AS pid FROM attendance WHERE user_id = ? AND date = ?`, userId, date);
  if (!row?.pid) return;

  const [ref, photo] = await Promise.all([
    get("SELECT image FROM reference_photos WHERE user_id = ?", userId),
    get("SELECT image FROM attendance_photos WHERE id = ?", row.pid),
  ]);
  if (!photo) return;

  let value = "noref"; // no reference photo yet: a person has to set one first
  let result = "noref";
  let score = null;
  if (ref) {
    ({ result, score } = await compareFaces(Buffer.from(ref.image), Buffer.from(photo.image)));
    value = score == null ? result : `${result}:${score.toFixed(1)}`;
  }
  await run(`UPDATE attendance SET ${col}_ai = ? WHERE user_id = ? AND date = ?`, value, userId, date);

  const a = await get("SELECT in_ai, out_ai, verdict, verdict_by FROM attendance WHERE user_id = ? AND date = ?", userId, date);
  if (a.verdict_by) return; // a person already decided

  if (isMatch(a.in_ai) && (a.out_ai === "" || isMatch(a.out_ai))) {
    await run(
      "UPDATE attendance SET verdict = 'ok', verdict_by = NULL, verdict_at = ?, verdict_note = ? WHERE user_id = ? AND date = ?",
      Date.now(), "Verified by AI", userId, date
    );
    return;
  }

  // Not sure: if an earlier selfie had been auto-verified, take that back so a person looks at the whole day.
  if (a.verdict === "ok") {
    await run("UPDATE attendance SET verdict = '', verdict_at = NULL, verdict_note = '' WHERE user_id = ? AND date = ?", userId, date);
  }
  if (result !== "noref" && REASON[result]) {
    const who = await get("SELECT name FROM users WHERE id = ?", userId);
    await notify(await peopleWho("team", userId), {
      kind: "verify",
      title: `Please check ${who?.name ?? "a team member"}'s ${kind === "in" ? "check-in" : "check-out"} photo (${fmtDate(date)})`,
      body: REASON[result](score ?? 0),
      link: `/attendance?day=${date}#photos`,
    });
  }
}
