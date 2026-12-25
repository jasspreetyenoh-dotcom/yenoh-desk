import { currentUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { KINDS, taxYearName } from "@/lib/payMath";

// Every payment marked as paid in one tax year (April to March), as a file for Excel. Owner only.
export async function GET(request) {
  const user = await currentUser();
  if (user?.role !== "owner") return new Response("Not allowed", { status: user ? 403 : 401 });
  const year = Number(new URL(request.url).searchParams.get("year"));
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return new Response("Which year?", { status: 400 });
  const rows = await all(
    `SELECT p.*, x.user_id FROM payments p JOIN pay_people x ON x.id = p.person_id
     WHERE p.status = 'paid' AND p.total > 0 AND p.paid_on BETWEEN ? AND ? ORDER BY p.paid_on, p.id`,
    `${year}-04-01`, `${year + 1}-03-31`
  );
  // Excel runs a cell that starts with = + - @ as a formula, so text like that gets a quote in front.
  const cell = (v) => {
    const s = typeof v === "number" ? String(v) : String(v ?? "").replace(/^([=+\-@\t\r])/, "'$1");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    ["Slip number", "Paid on", "Name", "Paid as", "Has a Desk login", "For month", "Before cuts", "Unpaid leave days", "Leave cut", "Added", "Added for", "Taken off", "Taken off for", "Tax cut", "Total paid", "Paid by", "Payment number", "UPI ID"],
    ...rows.map((p) => [p.id, p.paid_on, p.name, KINDS[p.kind].split(",")[0], p.user_id ? "Yes" : "No", p.month, p.base, p.leave_days, p.leave_cut, p.bonus, p.bonus_note, p.cut, p.cut_note, p.tax, p.total, p.method, p.ref && `No. ${p.ref}`, p.upi]),
  ];
  return new Response("\uFEFF" + lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="yenoh-pay-${taxYearName(year)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
