import Link from "next/link";
import { all } from "@/lib/db";
import { requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { today, isDate } from "@/lib/time";
import { phoneIn } from "@/lib/phone";
import { mayUseHelper } from "@/lib/helper";
import { taskFormData } from "@/lib/tasks";
import { PageHead } from "@/components/ui";
import NewWork from "@/components/NewWork";
import "@/components/work.css";

export const metadata = { title: "New work · Yenoh Desk" };

export default async function NewWorkPage({ searchParams }) {
  const user = await requireCan("ask");
  const seesAll = can(user, "tasks"), t = today();
  // Other pages link here with a person, a client or a day already chosen.
  const { person, client, from, due } = await searchParams;
  const [data, ai, contacts] = await Promise.all([
    taskFormData(user), mayUseHelper(user), can(user, "clients") ? all("SELECT id, contact FROM clients WHERE active = 1 AND contact != ''") : [],
  ]);

  if (data.clients.length === 0) {
    return (
      <>
        <PageHead title="New" mark="work" />
        <div className="card">
          <p>{can(user, "clients") ? "Add a client first, then you can give out work for them." : "There is no client you can ask work for yet."}</p>
          {can(user, "clients") && <p style={{ marginTop: 14 }}><Link href="/clients/new" className="btn-sm">Add a client</Link></p>}
        </div>
      </>
    );
  }
  const known = (list, id) => (list.some((x) => x.id === Number(id)) ? Number(id) : 0);
  return (
    <>
      <PageHead title={seesAll ? "New" : "Ask for"} mark="work" sub={seesAll ? "One message in, all jobs out: with steps, people and days." : "Paste what the client wants. The team gets it with steps, people and days."} />
      <NewWork
        data={data} me={{ id: user.id, checks: seesAll }} today={t} gives={seesAll} ai={ai}
        client={known(data.clients, client)} person={known(data.people, person)} due={isDate(String(due ?? "")) && due >= t ? due : ""} from={from === "client" ? "client" : ""}
        phones={Object.fromEntries(contacts.map((c) => [c.id, phoneIn(c.contact)]).filter(([, p]) => p))}
      />
    </>
  );
}
