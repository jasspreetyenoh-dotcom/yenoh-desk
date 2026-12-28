import { ATTACHMENT_CHUNK, filesIssue } from "./taskAttachmentRules.js";
const url = "/api/task-attachments";
async function checked(res) {
  const result = await res.json().catch(() => null);
  if (!res.ok || !result || result.error) throw new Error(result?.error || "File upload failed. Try again.");
  return result;
}
export async function uploadTaskFile(file, remember, progress) {
  const issue = filesIssue([file]);
  if (issue) throw new Error(issue);
  const pos = await checked(await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: file.name, size: file.size }) }));
  remember(pos.id);
  for (let offset = 0; offset < file.size; offset += ATTACHMENT_CHUNK) {
    const result = await checked(await fetch(`${url}?id=${encodeURIComponent(pos.id)}&offset=${offset}`, {
      method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file.slice(offset, offset + ATTACHMENT_CHUNK),
    }));
    progress(result.received / file.size);
  }
  return pos.id;
}
export async function discardTaskFiles(ids) {
  await Promise.allSettled(ids.map((id) => fetch(url, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })));
}
