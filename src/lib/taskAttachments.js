import { randomUUID } from "node:crypto";
import { all, get, transaction } from "./db.js";
import { can } from "./roles.js";
import { canOpenTask } from "./taskRules.js";
import { TASK_SELECT } from "./queries.js";
import { ATTACHMENT_CHUNK, MAX_TASK_ATTACHMENTS, MAX_STAGED_BYTES, STAGED_LIFETIME, fileIssue, filesIssue, safeFilename, validAttachmentId } from "./taskAttachmentRules.js";

// Deleting chunks explicitly also works with SQLite connections that do not enable foreign keys.
export function deleteAttachmentRows(where, args = []) {
  return [
    { sql: `DELETE FROM task_attachment_chunks WHERE attachment_id IN (SELECT id FROM task_attachments WHERE ${where})`, args },
    { sql: `DELETE FROM task_attachments WHERE ${where}`, args },
  ];
}
export async function expireAttachments(now = Date.now()) {
  await transaction((tx) => tx.batch(deleteAttachmentRows("task_id IS NULL AND created_at < ?", [now - STAGED_LIFETIME])));
}
export async function stageAttachment(user, file, now = Date.now()) {
  if (!can(user, "ask")) return { error: "Not allowed." };
  const issue = fileIssue(file);
  if (issue) return { error: issue };
  const id = randomUUID();
  return transaction(async (tx) => {
    await tx.batch(deleteAttachmentRows("task_id IS NULL AND created_at < ?", [now - STAGED_LIFETIME]));
    const used = await tx.get("SELECT COALESCE(SUM(size),0) AS n, COUNT(*) AS count FROM task_attachments WHERE user_id = ? AND task_id IS NULL", user.id);
    if (Number(used.count) >= 50 || Number(used.n) + file.size > MAX_STAGED_BYTES) return { error: "Too many pending files. Remove unused uploads or try again later." };
    await tx.run("INSERT INTO task_attachments(id,user_id,name,size,created_at) VALUES(?,?,?,?,?)", id, user.id, safeFilename(file.name), file.size, now);
    return { id };
  });
}
// A strictly ordered upload: each request is small enough for the hosted function and database.
export async function writeAttachmentChunk(user, id, offset, data, now = Date.now()) {
  if (!can(user, "ask") || !validAttachmentId(id) || !Number.isSafeInteger(offset) || offset < 0 || offset % ATTACHMENT_CHUNK !== 0 || !data?.byteLength || data.byteLength > ATTACHMENT_CHUNK) return { error: "Invalid upload." };
  return transaction(async (tx) => {
    const file = await tx.get("SELECT size, received FROM task_attachments WHERE id = ? AND user_id = ? AND task_id IS NULL AND created_at >= ?", id, user.id, now - STAGED_LIFETIME);
    if (!file || offset !== Number(file.received) || data.byteLength !== Math.min(ATTACHMENT_CHUNK, Number(file.size) - offset)) return { error: "Upload expired or out of sequence. Select the file again." };
    await tx.batch([
      { sql: "INSERT INTO task_attachment_chunks(attachment_id,pos,data) VALUES(?,?,?)", args: [id, offset / ATTACHMENT_CHUNK, data] },
      { sql: "UPDATE task_attachments SET received = received + ? WHERE id = ?", args: [data.byteLength, id] },
    ]);
    return { received: offset + data.byteLength };
  });
}
export async function discardAttachment(user, id) {
  if (can(user, "ask") && validAttachmentId(id)) await transaction((tx) => tx.batch(deleteAttachmentRows("id = ? AND user_id = ? AND task_id IS NULL", [id, user.id])));
}

// Validate all staged files inside the very same write transaction that creates the jobs.
export async function validateStaged(tx, user, list, now = Date.now()) {
  const seen = new Set();
  for (const { attachments = [] } of list) {
    if (!Array.isArray(attachments) || attachments.length > MAX_TASK_ATTACHMENTS) return false;
    for (const id of attachments) {
      if (!validAttachmentId(id) || seen.has(id)) return false;
      seen.add(id);
    }
    if (!attachments.length) continue;
    const files = await tx.all(
      `SELECT id,name,size FROM task_attachments WHERE user_id = ? AND task_id IS NULL AND received = size AND created_at >= ? AND id IN (${attachments.map(() => "?").join(",")})`,
      user.id, now - STAGED_LIFETIME, ...attachments);
    if (files.length !== attachments.length || filesIssue(files)) return false;
  }
  return true;
}
export const attachmentStatements = (attachments = [], user) => attachments.map((id) => ({
  sql: "UPDATE task_attachments SET task_id = (SELECT MAX(id) FROM tasks), user_id = NULL WHERE id = ? AND user_id = ? AND task_id IS NULL AND received = size",
  args: [id, user.id],
}));
export const taskAttachments = (taskId) => all("SELECT id,name,size FROM task_attachments WHERE task_id = ? AND received = size ORDER BY created_at,id", taskId);
export async function openAttachment(user, taskId, id) {
  if (!user || !validAttachmentId(id) || !Number.isSafeInteger(taskId) || taskId < 1) return null;
  const task = await get(`${TASK_SELECT} WHERE t.id = ?`, taskId);
  if (!task || !canOpenTask(user, task)) return null;
  return get("SELECT id,name,size FROM task_attachments WHERE task_id = ? AND id = ? AND received = size", taskId, id);
}
export async function attachmentChunk(fileId, pos) {
  const row = await get("SELECT data FROM task_attachment_chunks WHERE attachment_id = ? AND pos = ?", fileId, pos);
  return row ? new Uint8Array(row.data) : null;
}
