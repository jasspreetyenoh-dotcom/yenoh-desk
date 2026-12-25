// Reads a web address someone typed. "drive.google.com/abc" is fine too. Gives "" for anything that is not a normal
// web address: a "javascript:" link, for example, would run in the browser of whoever clicks it.
export function readLink(text) {
  const t = String(text ?? "").trim();
  if (!t || t.length > 2000 || /\s/.test(t)) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return url.hostname.includes(".") && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}
