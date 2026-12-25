import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { askHelper, mayUseHelper } from "@/lib/helper";
import { MOST_TEXT } from "@/lib/helperRules";

// What someone typed in the corner Y. Answers with a draft; nothing is saved here (see lib/helper.js).
// Its own address instead of a button action, because Claude can take a few seconds and other buttons must keep working.
export const maxDuration = 60;

const reply = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req) {
  const user = await currentUser();
  if (!user) return reply({ error: "Please log in again." }, 401);
  if (!(await mayUseHelper(user))) return reply({ error: "The helper is not switched on for you." }, 403);
  // Only Desk's own pages: another website can send a plain form here, but never JSON.
  if (!/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return reply({ error: "Not understood." }, 415);
  const body = await req.json().catch(() => null);
  const words = typeof body?.text === "string" ? body.text.trim() : "";
  if (!words) return reply({ error: "Type what you want first." }, 400);
  if (words.length > MOST_TEXT) return reply({ error: `That is too long. Keep it under ${MOST_TEXT} letters.` }, 400);
  return reply(await askHelper(user, words, body.before));
}
