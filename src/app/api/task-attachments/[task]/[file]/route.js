import { currentUser } from "@/lib/auth";
import { openAttachment, attachmentChunk } from "@/lib/taskAttachments";
import { ATTACHMENT_CHUNK, downloadName } from "@/lib/taskAttachmentRules";

export const maxDuration = 60;
export async function GET(_req, { params }) {
  const user = await currentUser(), { task, file } = await params;
  const item = await openAttachment(user, Number(task), file);
  if (!item) return new Response("File not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  // Stream one chunk at a time, never load a large file into a single hosted response buffer.
  let pos = 0, remaining = Number(item.size);
  const stream = new ReadableStream({
    async pull(controller) {
      if (!remaining) return controller.close();
      const chunk = await attachmentChunk(item.id, pos++);
      if (!chunk || chunk.byteLength !== Math.min(ATTACHMENT_CHUNK, remaining)) return controller.error(new Error("File incomplete"));
      remaining -= chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  return new Response(stream, { headers: {
    "Content-Type": "application/octet-stream", "Content-Disposition": downloadName(item.name),
    "Cache-Control": "private, no-store", "Content-Length": String(item.size), "X-Content-Type-Options": "nosniff",
  } });
}
