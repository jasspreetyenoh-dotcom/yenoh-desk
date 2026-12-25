// Digits for wa.me and tel links. A bare 10-digit number is an Indian mobile number.
export function phoneDigits(phone) {
  const raw = String(phone ?? "").trim();
  let d = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return d;
  if (d.startsWith("00")) return d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length === 10 ? "91" + d : d;
}
