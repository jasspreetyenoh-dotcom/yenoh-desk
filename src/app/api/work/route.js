import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { readWork } from "@/lib/workReader";
import { MOST_MESSAGE } from "@/lib/workRules";

// A client's message, or a line someone typed. Answers with drafts of jobs; nothing is saved here (see lib/workReader.js).
export const maxDuration = 60; // Google's AI can take a while

const reply = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req) {
  const user = await currentUser();
  if (!user) return reply({ error: "Please log in again." }, 401);
  if (!can(user, "ask")) return reply({ error: "You cannot give out work." }, 403);
  // Only Desk's own pages: another website can send a plain form here, but never JSON.
  if (!/^application\/json\b/.test(req.headers.get("content-type") ?? "")) return reply({ error: "Not understood." }, 415);
  const body = await req.json().catch(() => null);
  const words = typeof body?.text === "string" ? body.text.trim() : "";
  if (!words) return reply({ error: "Paste or type something first." }, 400);
  if (words.length > MOST_MESSAGE * 2) return reply({ error: "That is too long. Paste only the part with the work in it." }, 400);
  return reply(await readWork(user, words, body.plain === true));
}
