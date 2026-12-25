// Draws offer letters, proposals, agreements and invoices in Yenoh's own design (paper, ink and yellow), and makes
// the PDF and a picture of each page. The text is built as blocks; `paginate` runs inside the page and moves
// blocks to a next page when one is full, so long terms or many invoice lines never get cut off.
import QRCode from "qrcode";
import { withPage } from "../documents/browser";
import { LOGO_DATA_URL } from "../documents/logo-data";
import { rupees, upiLink } from "../payMath";
import { feeName, filled, linesOf, longDate, paperTitle, perWords, tokensFor, totalOf } from "./kinds";

const PAGE = { width: 794, height: 1122 };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const br = (s) => esc(s).replace(/\n/g, "<br>");
const stamp = (ms) =>
  new Date(Number(ms)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" });

const CSS = `
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #FAF9F7; }
body { width: 794px; font: 400 14px/20px Lato, "Noto Sans", "Noto Sans Gurmukhi", "Noto Sans Devanagari", Arial, sans-serif; color: #1E1E1E; overflow-wrap: anywhere; }
.sheet { position: relative; width: 794px; height: 1122px; padding: 50px 57px 34px; display: flex; flex-direction: column; overflow: hidden; break-after: page;
  background: #FAF9F7 linear-gradient(to right, rgba(30,30,30,.045) 1px, transparent 1px) 50px 0 / 51px 51px; }
.sheet::before { content: ""; position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(30,30,30,.045) 1px, transparent 1px) 0 6px / 51px 51px; }
.sheet > * { position: relative; }
.sheet:last-child { break-after: auto; }
.top { display: flex; justify-content: space-between; align-items: center; padding-bottom: 14px; border-bottom: 1px solid #DEDCD6; margin-bottom: 22px; flex: none; }
.top img { height: 42px; margin-left: -4px; }
.tag, .k { font-size: 10.5px; line-height: 14px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #5C5C5A; }
.tag { font-size: 11.5px; }
.body { flex: 1; min-height: 0; }
.foot { flex: none; display: flex; justify-content: space-between; border-top: 1px solid #DEDCD6; padding-top: 11px; font-size: 11px; line-height: 14px; font-weight: 700; color: #5C5C5A; }
.foot i { display: inline-block; width: 6px; height: 6px; background: #F6C000; margin-right: 9px; vertical-align: 1px; }
h1 { display: inline-block; font-size: 40px; line-height: 46px; font-weight: 900; text-transform: uppercase; padding-right: 16px;
  background: linear-gradient(#F6C000, #F6C000) 0 32px / 100% 11px no-repeat; }
h2 { font-size: 13.5px; line-height: 18px; font-weight: 700; text-transform: uppercase; margin-bottom: 6px; }
h2 b { margin-right: 8px; } h2.dot::before { content: ""; display: inline-block; width: 9px; height: 6px; background: #F6C000; margin-right: 7px; vertical-align: 2px; }
.soft { color: #5C5C5A; } .lead { font-size: 14.5px; line-height: 21px; color: #5C5C5A; }
.titlerow { display: flex; justify-content: space-between; align-items: flex-end; gap: 20px; margin: 2px 0 14px; }
.titlerow .tag { padding-bottom: 8px; text-align: right; flex: none; }
.name { font-size: 24px; line-height: 30px; font-weight: 700; }
.sec { padding-bottom: 17px; }
.card { background: #fff; border-left: 5px solid #F6C000; padding: 4px 19px; margin: 18px 0 22px; }
.pair { display: grid; grid-template-columns: 1fr 1fr; column-gap: 24px; }
.pair + .pair { border-top: 1px solid #E8E6E0; }
.pair > div { padding: 8px 0 9px; } .pair .v { font-size: 16px; line-height: 21px; font-weight: 700; }
.box { background: #fff; border: 1.5px solid #D2CFC6; border-radius: 3px; padding: 14px 17px; }
.pair.under { border-top: 0; } .under > div { border-bottom: 1px solid #77756F; padding: 3px 0 5px; min-height: 38px; } .under { margin-bottom: 13px; }
.dark { border: 1.5px solid #1E1E1E; }
ul { list-style: none; } li { position: relative; padding-left: 13px; margin-bottom: 5px; color: #454543; } li::before { content: "•"; position: absolute; left: 1px; }
.signs { display: grid; grid-template-columns: 1fr 1.1fr; gap: 56px; padding-top: 6px; }
.signs .line { height: 62px; border-bottom: 1px solid #3A3A38; display: flex; align-items: flex-end; } .signs img { max-height: 58px; max-width: 200px; object-fit: contain; object-position: 0 100%; }
.signs .who { font-size: 14.5px; font-weight: 700; margin-top: 5px; } .typed { font-size: 21px; line-height: 28px; font-weight: 700; padding-bottom: 5px; }
/* proposal */
.hero { display: grid; grid-template-columns: 1fr 231px; gap: 28px; margin-bottom: 30px; }
.hero h1 { text-transform: none; background: none; font-size: 45px; line-height: 51px; padding: 0; display: block; }
.bar { width: 280px; height: 8px; background: #F6C000; margin: 10px 0 24px; }
.big { background: #fff; border: 1.5px solid #D2CFC6; border-left: 8px solid #F6C000; border-radius: 2px; padding: 22px 24px 20px; align-self: start; }
.big .num { font-size: 112px; line-height: 112px; font-weight: 900; letter-spacing: -.03em; white-space: nowrap; } .big .num.long { font-size: 72px; line-height: 90px; }
.big hr { border: 0; border-top: 1px solid #D2CFC6; margin: 13px 0; }
.price { display: grid; grid-template-columns: 1fr 236px; background: #fff; border: 1.5px solid #1E1E1E; border-left: 9px solid #F6C000; border-radius: 3px; padding: 21px 17px; margin-bottom: 30px; }
.price .cost { border-left: 1px solid #D2CFC6; padding: 4px 0 6px 30px; } .cost .n { font-size: 37px; line-height: 44px; font-weight: 900; white-space: nowrap; }
.price .p { font-size: 18px; line-height: 25px; font-weight: 700; margin: 5px 0; }
.incl { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px 24px; margin: 8px 0 28px; } .incl > div { border-top: 1px solid #C9C6BD; padding-top: 10px; }
.incl b { text-transform: uppercase; font-size: 13px; } .incl i { font-style: normal; font-weight: 700; color: #9A9890; margin-right: 14px; font-size: 13px; }
.steps { background: #181818; color: #fff; border-radius: 3px; padding: 18px 20px; margin: 22px 0 18px; } .steps .r { display: flex; gap: 16px; align-items: center; justify-content: space-between; font-size: 17px; line-height: 24px; font-weight: 900; text-transform: uppercase; }
.steps .r u { text-decoration: none; color: #F6C000; } .steps p { font-size: 12.5px; margin-top: 7px; color: #E9E7E1; }
/* agreement, invoice */
.gold { background: #F6C000; border: 1.5px solid #1E1E1E; padding: 11px 16px; margin: 4px 0 20px; } .gold .p { font-size: 17px; line-height: 24px; font-weight: 700; }
.four { display: grid; grid-template-columns: 1fr 1fr; gap: 11px 19px; margin: 14px 0 15px; } .four .box { padding: 7px 10px 9px; min-height: 52px; font-size: 13px; line-height: 17px; }
.th, .tr { display: grid; grid-template-columns: 1fr 96px 150px; gap: 12px; padding: 10px 14px; } .th { background: #181818; color: #fff; font-weight: 700; font-size: 11.5px; letter-spacing: .03em; }
.tr { background: #fff; border: 1.5px solid #D2CFC6; border-top: 0; align-items: center; } .tr .t { font-size: 15.5px; font-weight: 700; } .r2 { text-align: right; } .tr .r2 { font-size: 16px; font-weight: 700; white-space: nowrap; }
.sums { width: 340px; margin: 14px 0 20px auto; } .sums > div { display: flex; justify-content: space-between; padding: 6px 6px; border-bottom: 1px solid #D2CFC6; color: #5C5C5A; } .sums .all { font-weight: 900; color: #1E1E1E; border-bottom: 1.5px solid #1E1E1E; }
.pay { display: grid; grid-template-columns: 1fr auto; gap: 24px; } .qr { width: 112px; text-align: center; font-size: 10.5px; line-height: 14px; color: #5C5C5A; } .qr img { width: 112px; height: 112px; display: block; border: 1.5px solid #1E1E1E; background: #fff; }
.accepted { border: 1.5px solid #1F6B3B; background: #EEF7F0; color: #1F6B3B; font-weight: 700; padding: 9px 14px; margin-top: 12px; }
.mark { position: absolute !important; left: 50%; top: 50%; transform: translate(-50%, -50%) rotate(-24deg); font-weight: 900; font-size: 74px; line-height: 1; letter-spacing: 4px; white-space: nowrap; color: rgba(30,30,30,.10); }
/* A little less air, used when that saves a second page. */
.tight .top { padding-bottom: 9px; margin-bottom: 14px; } .tight li { margin-bottom: 2px; } .tight .four { gap: 7px 19px; margin: 9px 0; } .tight .under { margin-bottom: 8px; }
.tight .gold { padding: 8px 16px; margin: 2px 0 12px; } .tight .signs .line { height: 52px; } .tight .signs img { max-height: 50px; } .tight .sums { margin: 9px 0 12px auto; } .tight .sums > div { padding: 4px 6px; }
.tight .hero, .tight .price { margin-bottom: 20px; } .tight .steps { margin: 14px 0 12px; }
.mark.test { color: rgba(179,38,30,.18); top: 68%; font-size: 54px; }
`;

const FONTS =
  "https://fonts.googleapis.com/css2?family=Lato:wght@400;700;900&family=Noto+Sans:wght@400;700;900&family=Noto+Sans+Gurmukhi:wght@400;700;900&family=Noto+Sans+Devanagari:wght@400;700;900&display=block";

const pairs = (rows, cls = "") => {
  const list = rows.filter(([, v]) => v);
  let out = "";
  for (let i = 0; i < list.length; i += 2)
    out += `<div class="pair ${cls}">${list.slice(i, i + 2).map(([k, v]) => `<div><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`).join("")}</div>`;
  return out;
};
const under = (rows) => rows.map((two) => `<div class="pair under" data-block>${two.map(([k, v]) => `<div><div class="k">${esc(k)}</div>${esc(v)}</div>`).join("")}</div>`).join("");

// The two signatures. The other side signs on the private link: their typed name and the time are printed here.
function signs(p, b, right) {
  const sign = b.signature ? `<img src="${b.signature}" alt="">` : "";
  const other = p.signed
    ? `<div class="line"><div class="typed">${esc(p.signed.name)}</div></div><div class="who">${esc(p.signed.name)}</div><div class="soft">Accepted online on ${esc(stamp(p.signed.at))}</div>`
    : `<div class="line"></div><div class="who">${esc(right.name)}</div><div class="soft">${esc(right.as)}</div><div class="soft">Date: __________________</div>`;
  return `<div class="signs" data-block><div><div class="line">${sign}</div><div class="who">${esc(b.signer)}</div><div class="soft">${esc(b.signer_title)}</div><div class="soft">Date: ${esc(longDate(p.data.date))}</div></div><div>${other}</div></div>`;
}

function offer(p, b) {
  const d = p.data, t = tokensFor("offer", d, b);
  const intern = d.emp_type === "Intern";
  const parts = [
    ["Place of work", d.c_place], [intern ? "Stipend" : "Remuneration", d.c_pay], ["Probation", d.c_probation], ["Responsibilities", d.c_duties],
    ["Working hours & leave", d.c_leave], ["Equipment & file handling", d.c_equipment], ["Confidentiality & ownership", d.c_secret], ["Notice & handover", d.c_notice],
  ].map(([title, words]) => [title, filled(words, t)]).filter(([, words]) => words);
  const sec = ([title, words], i) => `<div class="sec" data-block><h2><b>${String(i + 1).padStart(2, "0")} &nbsp;/</b>${esc(title)}</h2><p>${br(words)}</p></div>`;
  const first = parts.filter(([x]) => ["Place of work", "Stipend", "Remuneration", "Probation"].includes(x)).length;
  const where = d.work_mode === "WFH" ? "done from home" : `based at our ${b.city || "Amritsar"} office`;
  return {
    tag: "Employment / Confidential",
    blocks:
      `<div class="tag" data-block>Appointment / ${esc(d.role)}</div>
       <div class="titlerow" data-block><h1>Offer letter</h1><div class="tag">${esc(longDate(d.date))}</div></div>
       <div data-block><div class="name">${esc(d.name)}</div><div class="soft" style="margin-bottom:22px">${[d.email, d.phone].filter(Boolean).map(esc).join(" &nbsp;|&nbsp; ")}</div></div>
       <div data-block>Dear ${esc(d.name)},<br>This letter confirms your appointment as ${esc(d.role)} at YENOH, effective ${esc(longDate(d.joining_date))}. Your ${intern ? "internship is" : `employment is ${esc(d.emp_type.toLowerCase())} and`} ${esc(where)}. The terms of your appointment are set out below.</div>
       <div class="card" data-block>${pairs([
         [intern ? "Monthly stipend" : "Monthly salary", d.salary ? rupees(d.salary) : ""], ["Joining date", longDate(d.joining_date)], ["Working hours", d.hours], ["Working days", d.days],
         ["Weekly off", d.weekly_off], ["Paid leave", d.paid_leave], ["Probation", d.probation], ["Notice period", d.notice], [intern ? "Stipend payment" : "Salary payment", d.pay_day], ["Equipment", d.equipment],
       ])}</div>` +
      parts.slice(0, first).map(sec).join("") +
      `<div data-block data-new-page><div class="tag">Employment / Terms &amp; acceptance</div><h1 style="margin:2px 0 20px">Terms of employment</h1></div>` +
      parts.slice(first).map((x, i) => sec(x, i + first)).join("") +
      `<div data-block data-with-next style="border-top:1px solid #DEDCD6;padding-top:16px"><h2>Acceptance of appointment</h2><p>I, ${esc(d.name)}, acknowledge and accept the employment terms stated in this letter.</p></div>` +
      signs(p, b, { name: d.name, as: intern ? "Intern signature" : "Employee signature" }),
  };
}

function proposal(p) {
  const d = p.data;
  const incl = linesOf(d.included).map((l) => { const m = /^([^:]{1,40}):\s*(.*)$/.exec(l); return m ? [m[1], m[2]] : [l, ""]; });
  const steps = String(d.flow ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
  return {
    tag: `${d.service} / Proposal`,
    blocks:
      `<div class="hero" data-block ${d.big_number ? "" : 'style="grid-template-columns:1fr"'}><div><h2 class="dot" style="margin-bottom:26px">Prepared for ${esc(d.name)}</h2><h1>${br(d.headline)}</h1><div class="bar"></div><p class="lead">${br(d.intro)}</p></div>
       ${d.big_number ? `<div class="big"><div class="num ${d.big_number.length > 2 ? "long" : ""}">${esc(d.big_number)}</div><div class="k">${esc(d.big_label)}</div>${d.big_note ? `<hr><div>${esc(d.big_note)}</div>` : ""}</div>` : ""}</div>
       <div class="price" data-block><div style="padding-right:16px"><div class="k">${{ month: "Monthly package", project: "Package", year: "Yearly package" }[d.per] ?? "Package"}</div><div class="p">${esc(d.package)}</div><div class="soft">${esc(d.package_note)}</div></div>
         <div class="cost"><div class="n">${d.fee ? rupees(d.fee) : ""}</div><div class="k">${perWords(d.per)}</div></div></div>` +
      (incl.length ? `<div data-block data-with-next><h2 class="dot">Included in your plan</h2></div><div class="incl" data-block>${incl.map(([a, c], i) => `<div><i>${String(i + 1).padStart(2, "0")}</i><b>${esc(a)}</b>${c ? `<div class="soft" style="margin-top:7px">${esc(c)}</div>` : ""}</div>`).join("")}</div>` : "") +
      (d.note_title || d.note_text ? `<div class="box" data-block><h2>${esc(d.note_title)}</h2><p class="soft">${br(d.note_text)}</p></div>` : "") +
      (steps.length ? `<div class="steps" data-block><div class="r">${steps.map(esc).join("<u>→</u>")}</div>${d.flow_note ? `<p>${esc(d.flow_note)}</p>` : ""}</div>` : "") +
      `<div class="soft" data-block style="font-size:12.5px;line-height:18px">${br(d.foot)}${d.foot ? "<br>" : ""}Date: ${esc(longDate(d.date))}${d.valid_until ? `. Valid until ${esc(longDate(d.valid_until))}.` : ""}</div>` +
      (p.signed ? `<div class="accepted" data-block>Accepted online by ${esc(p.signed.name)} on ${esc(stamp(p.signed.at))}</div>` : ""),
  };
}

function agreement(p, b) {
  const d = p.data, t = tokensFor("agreement", d, b);
  const box = (k, v) => `<div class="box"><div class="k">${k}</div>${v}</div>`;
  // The last lines stay with the signatures, so nobody signs a page with nothing else on it.
  const list = (text, keep = 0) => linesOf(filled(text, t)).map((l, i, all) => `<li data-block ${i >= all.length - keep ? "data-with-next" : ""}>${esc(l)}</li>`).join("");
  return {
    tag: "Service agreement",
    blocks:
      `<div data-block style="margin-bottom:12px"><h1>${esc(d.service)}<br>Service agreement</h1></div>
       ${d.intro ? `<p class="lead" data-block>${br(d.intro)}</p>` : ""}
       <div class="four" data-block>${box("Service provider", `Yenoh | ${esc(b.signer)}<br>${esc(b.address)}`)}${box("Client", `${esc(d.name)}${d.person ? `<br>${esc(d.person)}` : ""}`)}${box("Client address", esc([d.address, d.country].filter(Boolean).join(", ")) || "–")}${box("Client email / phone", [d.email, d.phone].filter(Boolean).map(esc).join("<br>") || "–")}</div>` +
      under([[["Agreement date", longDate(d.date)], ["Service start date", [longDate(d.start_date) || "To be confirmed", d.end_date && `until ${longDate(d.end_date)}`].filter(Boolean).join(" ")]]]) +
      `<div data-block data-with-next><h2 class="dot">1. Selected package</h2></div>
       <div class="gold" data-block><div class="p">${esc(d.package)}</div><b>${feeName(d.per)}: ${d.fee ? rupees(d.fee) : ""}</b></div>
       <div data-block data-with-next><h2 class="dot">2. Services included</h2></div><ul>${list(d.included)}</ul>
       <div data-block data-with-next style="padding-top:12px"><h2 class="dot">3. Working and payment terms</h2></div><ul>${list(d.terms, 2)}</ul>
       <div data-block data-with-next style="height:14px"></div>` +
      signs(p, b, { name: d.person || d.name, as: `For ${d.name}` }),
  };
}

async function invoice(p, b) {
  const d = p.data, total = totalOf(d), advance = Number(d.advance) || 0, title = paperTitle("invoice", d);
  const qr = b.upi && total ? await QRCode.toDataURL(upiLink({ upi: b.upi, name: b.account_name || b.signer, amount: advance || total, note: `Yenoh ${p.number || ""}` }), { margin: 1, width: 336, errorCorrectionLevel: "M" }) : "";
  const bill = [["Client / business name", d.name], ["Country", d.country], ["Billing address", d.address], ["Email", d.email], ["Contact person", d.person], ["Phone", d.phone]].filter(([, v]) => v);
  return {
    tag: "Billing document",
    blocks:
      `<div data-block style="margin-bottom:12px"><h1>${esc(title)}</h1></div>
       ${d.intro ? `<p class="lead" data-block style="margin-bottom:12px">${br(d.intro)}</p>` : ""}` +
      under([[[`${title} no.`, p.number || "Given when sent"], ["Issue date", longDate(d.date)]], [["Service period", d.period || "–"], ["Pay by", longDate(d.due)]]]) +
      `<div class="box dark" data-block style="margin:8px 0 20px"><h2>Bill to</h2><div class="pair">${bill.map(([k, v]) => `<div style="padding:5px 0;border-bottom:1px solid #E0DDD5"><div class="k">${esc(k)}</div>${esc(v)}</div>`).join("")}</div></div>
       <div class="th" data-block data-with-next><div>DESCRIPTION</div><div>QUANTITY</div><div class="r2">AMOUNT (INR)</div></div>` +
      (d.items ?? []).map((i) => `<div class="tr" data-block><div><div class="t">${esc(i.title)}</div>${i.detail ? `<div class="soft">${esc(i.detail)}</div>` : ""}</div><div>${esc(i.qty)}</div><div class="r2">${rupees(Number(i.amount) || 0)}</div></div>`).join("") +
      `<div class="sums" data-block>${d.tax_note ? `<div><span>Tax</span><span>${esc(d.tax_note)}</span></div>` : ""}<div class="all"><span>TOTAL PAYABLE</span><span>${rupees(total)}</span></div>${advance ? `<div><span>Advance requested</span><span>${rupees(advance)}</span></div><div><span>Remaining balance</span><span>${rupees(total - advance)}</span></div>` : ""}</div>
       <div data-block data-with-next><h2 class="dot">Payment details</h2><div class="pay"><div>${pairsUnder([["Account name", b.account_name], ["Bank", b.bank], ["Account number", b.account], ["IFSC", b.ifsc], ["UPI ID", b.upi], ["Payment reference", p.number ? `${p.number}` : ""]])}</div>${qr ? `<div class="qr"><img src="${qr}" alt="">Scan with any UPI app<br>${rupees(advance || total)}</div>` : ""}</div></div>
       <div class="signs" data-block><div><div class="line">${b.signature ? `<img src="${b.signature}" alt="">` : ""}</div><div class="soft" style="margin-top:5px">${esc(b.signer)} - Authorized signatory</div></div></div>
       <div class="soft" data-block style="font-size:12px;line-height:17px;margin-top:10px">Issued by Yenoh, ${esc(b.address)}.${d.style === "proforma" ? " This pro forma invoice is a payment request, not a final tax invoice." : ""}${d.foot ? `<br>${br(d.foot)}` : ""}</div>`,
  };
}
function pairsUnder(rows) {
  const list = rows.filter(([, v]) => v);
  let out = "";
  for (let i = 0; i < list.length; i += 2) out += `<div class="pair under" style="margin-bottom:7px">${list.slice(i, i + 2).map(([k, v]) => `<div><div class="k">${esc(k)}</div>${esc(v)}</div>`).join("")}</div>`;
  return out;
}

const BUILD = { offer, proposal, agreement, invoice };

// p: { kind, data, number, isTest, draft, signed: { name, at } or nothing }
export async function paperHtml(p, business) {
  const { tag, blocks } = await BUILD[p.kind](p, business);
  const marks = `${p.draft ? '<div class="mark">DRAFT – NOT SENT</div>' : ""}${p.isTest ? '<div class="mark test">TEST – NOT REAL</div>' : ""}`;
  const contact = ["YENOH", business.phone, business.website].filter(Boolean).map(esc).join(" &nbsp;/&nbsp; ");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(`${paperTitle(p.kind, p.data)} ${p.number || ""} – ${p.data.name ?? ""}`)}</title>
<link rel="stylesheet" href="${esc(FONTS)}"><style>${CSS}</style></head><body><section class="sheet"><div class="top"><img src="${LOGO_DATA_URL}" alt="Yenoh"><div class="tag">${esc(tag)}${p.number ? `<br><span style="float:right">${esc(p.number)}</span>` : ""}</div></div>
<div class="body">${blocks}</div><div class="foot"><div><i></i>${contact}</div><div>${esc(business.cities)} &nbsp;•&nbsp; <span class="no"></span></div></div>${marks}</section></body></html>`;
}

// Runs inside the page. Puts blocks on as many pages as they need, and reports anything that cannot fit.
function paginate() {
  const first = document.querySelector(".sheet"), blank = first.cloneNode(true);
  blank.querySelector(".body").replaceChildren();
  const body = first.querySelector(".body"), blocks = [...body.querySelectorAll("[data-block]")];
  const bottom = () => blocks.at(-1).getBoundingClientRect().bottom - body.getBoundingClientRect().bottom;
  if (!blocks.some((b) => b.hasAttribute("data-new-page")) && bottom() > 1) {
    document.body.classList.add("tight");
    if (bottom() > 1) document.body.classList.remove("tight"); // it needs a second page anyway
  }
  body.replaceChildren();
  const problems = [];
  let sheet = first, room = body;
  const next = () => { sheet = blank.cloneNode(true); document.body.append(sheet); room = sheet.querySelector(".body"); };
  const put = (b) => {
    // Bullets go in a list of their own again.
    if (b.tagName === "LI") { let ul = room.lastElementChild; if (ul?.tagName !== "UL") { ul = document.createElement("ul"); room.append(ul); } ul.append(b); } else room.append(b);
  };
  const full = () => { const r = room.getBoundingClientRect(), l = room.lastElementChild?.getBoundingClientRect(); return l && l.bottom > r.bottom + 1; };
  let held = [];
  for (const b of blocks) {
    if (b.hasAttribute("data-new-page") && room.childElementCount) next();
    put(b);
    if (full()) {
      const move = [...held, b];
      const onlyThese = room.querySelectorAll("[data-block]").length === move.length;
      if (!onlyThese) {
        const old = room;
        next();
        move.forEach(put);
        old.querySelectorAll("ul:empty").forEach((x) => x.remove());
      }
      if (full()) problems.push(`"${b.textContent.trim().slice(0, 40)}…" is too long for one page.`);
    }
    // A heading stays with what comes after it.
    held = b.hasAttribute("data-with-next") ? [...held, b] : [];
  }
  const sheets = [...document.querySelectorAll(".sheet")];
  sheets.forEach((s, i) => { s.querySelector(".no").textContent = `${i + 1} / ${sheets.length}`; });
  const wide = [...document.querySelectorAll(".num, .cost .n, .tr .r2, h1")].filter((e) => e.scrollWidth > e.clientWidth + 2 && e.clientWidth);
  if (wide.length) problems.push(`"${wide[0].textContent.trim().slice(0, 40)}" is too wide. Make it shorter.`);
  if (sheets.length > 12) problems.push("It is longer than 12 pages.");
  return { problems, pages: sheets.length };
}

/** Returns { problems, pages, images: [jpeg], pdf }. */
export async function drawPaper(p, business, { pdf = false } = {}) {
  return withPage(await paperHtml(p, business), PAGE, async (page) => {
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode().catch(() => {}))); });
    const out = await page.evaluate(paginate);
    if (out.problems.length && pdf) return out;
    await page.evaluate(() => document.fonts.ready);
    if (pdf) out.pdf = Buffer.from(await page.pdf({ printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } }));
    await page.setViewport({ width: PAGE.width, height: PAGE.height, deviceScaleFactor: 1.6 });
    out.images = [];
    for (let i = 0; i < Math.min(out.pages, 12); i++)
      out.images.push(Buffer.from(await page.screenshot({ type: "jpeg", quality: 82, captureBeyondViewport: true, clip: { x: 0, y: i * PAGE.height, width: PAGE.width, height: PAGE.height } })));
    return out;
  });
}
