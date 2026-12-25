// The first phone number in a line like "Raj, 98765 43210", ready for wa.me and tel links. "" when there is none.
export function phoneIn(text) {
  for (const [found] of String(text ?? "").matchAll(/\+?\d[\d\s().-]{7,}\d/g)) {
    const d = phoneDigits(found);
    if (d.length >= 11 && d.length <= 15) return d;
  }
  return "";
}
// Digits for wa.me and tel links. A bare 10-digit number is an Indian mobile number.
export function phoneDigits(phone) {
  const raw = String(phone ?? "").trim();
  let d = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return d;
  if (d.startsWith("00")) return d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length === 10 ? "91" + d : d;
}
