import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { get } from "@/lib/db";
import { KINDS } from "@/lib/payMath";
import { PageHead } from "@/components/ui";
import { PayTabs, PersonForm, PERSON_ERRORS } from "@/components/pay";

export const metadata = { title: "Set up pay · Yenoh Desk" };

export default async function NewPayPersonPage({ searchParams }) {
  await requireOwner();
  const { user, kind, error } = await searchParams;
  const account = Number(user) ? await get("SELECT id, name, emp_type, created_at FROM users WHERE id = ?", Number(user)) : null;
  const old = account && (await get("SELECT id FROM pay_people WHERE user_id = ?", account.id));
  if (old) redirect(`/pay/people/${old.id}`);
  return (
    <>
      <PageHead title={account ? "Set up pay:" : "Add a"} mark={account ? account.name : "freelancer"} sub={account ? account.emp_type : "Someone you pay who does not use Desk."} />
      <PayTabs on="people" />
      {PERSON_ERRORS[error] && <div className="msg err">{PERSON_ERRORS[error]}</div>}
      <div className="card" style={{ maxWidth: 720 }}>
        <PersonForm account={account} kind={Object.hasOwn(KINDS, kind ?? "") ? kind : account ? (account.emp_type === "Intern" ? "stipend" : "salary") : "work"} />
      </div>
      <Link href="/pay/people" className="linkbtn" style={{ display: "inline-block", marginTop: 14 }}>Back</Link>
    </>
  );
}
