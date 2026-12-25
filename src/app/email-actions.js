"use server";

// The Auto emails page (owner), and the Send buttons for samples and documents.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { get, run } from "@/lib/db";
import { requireOwner, requireCan, requireDocuments } from "@/lib/auth";
import { can } from "@/lib/roles";
import { TEAM, OUTSIDE, sendOutside } from "@/lib/emails";
import { sampleState } from "@/lib/samples";
import { DOC_TYPES } from "@/lib/documents/types";
import { audit, verifyUrlFor } from "@/lib/documents/service";
import { notify, ownerIds } from "@/lib/notify";
import { today } from "@/lib/time";

const int = (fd, k) => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const text = (fd, k, max) => String(fd.get(k) ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
const sendRef = (fd) => {
  const r = String(fd.get("ref") ?? "");
  return /^[0-9a-f-]{36}$/.test(r) ? `send:${r}` : null;
};

export async function saveSwitches(fd) {
  await requireOwner();
  for (const kind of [...Object.keys(TEAM), ...Object.keys(OUTSIDE)]) {
    await run(
      "INSERT INTO email_switches(kind, is_on) VALUES(?,?) ON CONFLICT(kind) DO UPDATE SET is_on = excluded.is_on",
      kind, fd.get(`on:${kind}`) === "on" ? 1 : 0
    );
  }
  revalidatePath("/emails");
  redirect("/emails?saved=1");
}

// Sends the owner a copy of one of the outside emails, so they see what people get.
export async function sendTest(fd) {
  const owner = await requireOwner();
  const kind = String(fd.get("kind") ?? "");
  if (!Object.hasOwn(OUTSIDE, kind)) redirect("/emails");
  const m = OUTSIDE[kind];
  const example = { title: "Example website", day: today() };
  const r = await sendOutside({ kind, to: owner.email, subject: `[Test] ${m.subject(example)}`, text: m.text(example), userId: owner.id, test: true });
  revalidatePath("/emails");
  redirect(r.ok ? "/emails?tested=1" : `/emails?problem=${r.why}`);
}

export async function emailSample(fd) {
  const user = await requireCan("samples");
  const s = await get("SELECT * FROM samples WHERE id = ?", int(fd, "id"));
  if (!s) redirect("/samples");
  if (!can(user, "clients")) redirect(`/samples/${s.id}`); // the client's address is on that form
  const back = (q) => {
    revalidatePath("/samples", "layout");
    redirect(`/samples/${s.id}?${q}#email`);
  };
  if (s.archived || !["ok", "pin"].includes(sampleState(s))) back("problem=closed");
  const body = text(fd, "body", 5000);
  if (!body) back("problem=empty");
  const r = await sendOutside({
    kind: "sample-link", to: fd.get("to"), subject: text(fd, "subject", 200).replace(/\s+/g, " ") || "Your website sample from Yenoh",
    text: body, ref: sendRef(fd), about: `sample:${s.id}`, userId: user.id,
  });
  back(r.ok || r.why === "repeat" ? "emailed=1" : `problem=${r.why}`);
}

export async function emailDocument(fd) {
  const user = await requireDocuments();
  const d = await get("SELECT id, doc_type, status, is_demo, doc_number, verify_token, pdf, pdf_name FROM documents WHERE id = ?", int(fd, "id"));
  if (!d) redirect("/documents");
  const back = (q) => {
    revalidatePath("/documents", "layout");
    redirect(`/documents/${d.id}?${q}#email`);
  };
  if (d.status !== "issued" || !d.pdf || d.is_demo) back("problem=closed");
  const title = DOC_TYPES[d.doc_type].title;
  const r = await sendOutside({
    kind: "document-copy", to: fd.get("to"), subject: `Your ${title} from Yenoh`,
    text: `Hi,\n\nYour ${title} from Yenoh is attached (number ${d.doc_number}).\n\nAnyone can check that it is real here:\n${verifyUrlFor(d.verify_token)}\n\nIf something in it is wrong, just reply to this email.\n\nYenoh\nyenoh.in`,
    attachments: [{ filename: d.pdf_name || "document.pdf", content: Buffer.from(d.pdf).toString("base64") }],
    ref: sendRef(fd), about: `document:${d.id}`, userId: user.id,
  });
  if (r.ok) {
    const to = String(fd.get("to")).trim().toLowerCase();
    await audit("document", d.id, "emailed", user.id, to);
    await notify(await ownerIds(user.id), { kind: "document", title: `${d.doc_number} was emailed`, body: `${user.name} sent it to ${to}.`, link: `/documents/${d.id}` });
  }
  back(r.ok || r.why === "repeat" ? "emailed=1" : `problem=${r.why}`);
}
