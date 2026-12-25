import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { finderReady, searchesLeft } from "@/lib/finder";
import { PageHead } from "@/components/ui";
import LeadFinder from "@/components/LeadFinder";
import { GoogleTerms } from "@/components/GoogleMapsNote";

export const metadata = { title: "Find leads · Yenoh Desk" };
// Adding a lead visits the business's website, which can take a few seconds.
export const maxDuration = 30;

export default async function FindLeads() {
  await requireManager();
  const ready = finderReady();
  return (
    <>
      <PageHead title="Find" mark="leads" sub={<><Link href="/leads">← All leads</Link> · Search for businesses, then add the good ones to your leads.</>} />
      {ready ? (
        <>
          <LeadFinder left={await searchesLeft()} />
          <p className="muted" style={{ marginTop: 16 }}>
            Call, WhatsApp or visit them first. Do not email them from grow@yenoh.in until they have written to you: our email service does not allow it.
          </p>
          <GoogleTerms />
        </>
      ) : (
        <div className="msg">
          The lead finder is not switched on yet. The owner needs to add <code>GOOGLE_PLACES_KEY</code> in Desk's Vercel settings. The steps are in the
          README under "Lead finder".
        </div>
      )}
    </>
  );
}
