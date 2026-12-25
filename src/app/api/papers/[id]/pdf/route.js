import { currentUser, canPaper } from "@/lib/auth";
import { getPaper, pdfResponse } from "@/lib/papers/service";

export const maxDuration = 60;

export async function GET(_request, { params }) {
  const user = await currentUser();
  const p = user && (await getPaper(Number((await params).id) || 0));
  return p && canPaper(user, p.kind) ? pdfResponse(p) : new Response("Not found", { status: 404 });
}
