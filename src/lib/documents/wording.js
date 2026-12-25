// Wording with {{field}} filled in. [[ ... ]] parts are dropped when a field inside them is empty.
// Used by certificates and by offer letters, proposals, agreements and invoices.
export function fillWording(wording, values) {
  const text = String(wording ?? "").replace(/\[\[([\s\S]*?)\]\]/g, (_, part) => {
    const names = [...part.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]);
    return names.some((n) => !String(values[n] ?? "").trim()) ? "" : part;
  });
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, n) => (n === "body" ? "" : String(values[n] ?? "")));
}
