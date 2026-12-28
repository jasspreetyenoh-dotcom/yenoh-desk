import { currentUser } from "@/lib/auth";
import { can } from "@/lib/roles";
import { stageAttachment, writeAttachmentChunk, discardAttachment } from "@/lib/taskAttachments";
import { ATTACHMENT_CHUNK } from "@/lib/taskAttachmentRules";

const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const allowed = (req, type) => req.headers.get("content-type")?.split(";")[0] === type && req.headers.get("sec-fetch-site") !== "cross-site";
export async function POST(req) {
  const user = await currentUser();
  if (!can(user, "ask")) return reply({ error: "Please sign in with permission to assign tasks." }, 403);
  if (!allowed(req, "application/json")) return reply({ error: "Invalid request." }, 415);
  const file = await req.json().catch(() => null);
  if (!file) return reply({ error: "Invalid file." }, 400);
  const result = await stageAttachment(user, file);
  return reply(result, result.error ? 400 : 200);
}
export async function PUT(req) {
  const user = await currentUser();
  if (!can(user, "ask")) return reply({ error: "Not allowed." }, 403);
  if (!allowed(req, "application/octet-stream")) return reply({ error: "Invalid request." }, 415);
  const length = Number(req.headers.get("content-length"));
  if (length > ATTACHMENT_CHUNK) return reply({ error: "Chunk too large." }, 413);
  const url = new URL(req.url);
  const data = await req.arrayBuffer();
  const result = await writeAttachmentChunk(user, url.searchParams.get("id"), Number(url.searchParams.get("offset")), data);
  return reply(result, result.error ? 400 : 200);
}
export async function DELETE(req) {
  const user = await currentUser();
  if (!can(user, "ask")) return reply({ error: "Not allowed." }, 403);
  if (!allowed(req, "application/json")) return reply({ error: "Invalid request." }, 415);
  const body = await req.json().catch(() => null);
  await discardAttachment(user, body?.id);
  return reply({ ok: true });
}
