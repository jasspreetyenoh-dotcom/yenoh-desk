import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { today, addDays } from "@/lib/time";
import { services } from "@/lib/queries";
import { leadPeople } from "@/lib/leads";
import { createLead } from "@/app/lead-actions";
import { PageHead } from "@/components/ui";
import { LeadFields } from "@/components/leads";

export const metadata = { title: "New lead · Yenoh Desk" };

export default async function NewLead({ searchParams }) {
  const user = await requireManager();
  const { error } = await searchParams;
  const [svc, people] = await Promise.all([services(), leadPeople()]);

  return (
    <>
      <PageHead title="New" mark="lead" sub="Add anyone who may need Yenoh. Website enquiries come in by themselves." />
      <div className="card" style={{ maxWidth: 720 }}>
        {error && <div className="msg err">Enter the name of the business or person.</div>}
        <form action={createLead}>
          <LeadFields services={svc} people={people} me={user.id} />
          <div className="fld">
            <label htmlFor="follow_up">First follow-up</label>
            <input id="follow_up" name="follow_up" type="date" defaultValue={addDays(today(), 1)} />
          </div>
          <div className="acts" style={{ marginTop: 6 }}>
            <button className="btn">Add lead</button>
            <Link href="/leads" className="linkbtn">Cancel</Link>
          </div>
        </form>
      </div>
    </>
  );
}
