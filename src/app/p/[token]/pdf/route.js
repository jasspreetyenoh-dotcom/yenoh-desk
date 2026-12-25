import { paperByToken, pdfResponse } from "@/lib/papers/service";

export const maxDuration = 60; // the signed copy may still have to be made

export async function GET(_request, { params }) {
  const p = await paperByToken((await params).token);
  return p && p.status !== "cancelled" ? pdfResponse(p) : new Response("Not found", { status: 404 });
}
