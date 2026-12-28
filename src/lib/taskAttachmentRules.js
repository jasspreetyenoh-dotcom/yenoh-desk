// Shared limits and file validation. Never render user files as active web content.
export const ATTACHMENT_CHUNK = 512 * 1024;
export const MAX_ATTACHMENT = 25 * 1024 * 1024;
export const MAX_TASK_ATTACHMENTS = 5;
export const MAX_TASK_BYTES = 50 * 1024 * 1024;
export const MAX_STAGED_BYTES = 150 * 1024 * 1024;
export const STAGED_LIFETIME = 24 * 60 * 60 * 1000;
export const FILE_EXTENSIONS = "pdf doc docx xls xlsx ppt pptx csv txt md rtf zip 7z rar jpg jpeg png webp gif heic svg psd ai eps mp4 mov mp3 wav srt".split(" ");
export const ATTACHMENT_ACCEPT = FILE_EXTENSIONS.map((x) => "." + x).join(",");
export const validAttachmentId = (id) => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
export const safeFilename = (name) => typeof name === "string" ? Array.from(name.toWellFormed().normalize("NFC").replace(/[\x00-\x1f\x7f/\\]/g, "_").trim()).slice(0, 180).join("") : "";
export function fileIssue(file) {
  const name = safeFilename(file?.name);
  if (!name || !FILE_EXTENSIONS.includes(name.split(".").at(-1).toLowerCase()) || !name.includes(".")) return "Choose a supported document, archive, image or media file.";
  if (!Number.isSafeInteger(file?.size) || file.size < 1 || file.size > MAX_ATTACHMENT) return "Each file must be between 1 byte and 25 MB.";
  return "";
}
export function filesIssue(files) {
  if (!Array.isArray(files) || files.length > MAX_TASK_ATTACHMENTS) return "You can attach up to 5 files per task.";
  if (files.some((f) => fileIssue(f))) return fileIssue(files.find((f) => fileIssue(f)));
  if (files.reduce((n, file) => n + file.size, 0) > MAX_TASK_BYTES) return "Attachments must total no more than 50 MB per task.";
  return "";
}
export const attachmentSize = (size) => size < 1024 ? `${size} B` : size < 1048576 ? `${Math.round(size / 1024)} KB` : `${(size / 1048576).toFixed(1)} MB`;
export const downloadName = (name) => "attachment; filename*=UTF-8''" + encodeURIComponent(safeFilename(name)).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
