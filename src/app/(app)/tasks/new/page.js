import Link from "next/link";
import { requireCan } from "@/lib/auth";
import { can } from "@/lib/roles";
import { today, addDays, isDate } from "@/lib/time";
import { taskFormData } from "@/lib/tasks";
import { createTask } from "@/app/actions";
import { PageHead } from "@/components/ui";
import { PriorityPick, TaskWho } from "@/components/TaskPick";
import "@/components/work.css";

export const metadata = { title: "New task · Yenoh Desk" };

export default async function NewTask({ searchParams }) {
  const user = await requireCan("ask");
  const seesAll = can(user, "tasks");
  // Other pages link here with a person, a client or a day already chosen.
  const { error, person, client, from, due } = await searchParams;
  const data = await taskFormData(user);

  if (data.clients.length === 0) {
    return (
      <>
        <PageHead title="New" mark="task" />
        <div className="card">
          <p>{can(user, "clients") ? "Add a client first, then you can create tasks for them." : "There is no client you can make a task for yet."}</p>
          {can(user, "clients") && <p style={{ marginTop: 14 }}><Link href="/clients/new" className="btn-sm">Add a client</Link></p>}
        </div>
      </>
    );
  }

  return (
    <>
      <PageHead title={seesAll ? "New" : "Ask for"} mark={seesAll ? "task" : "work"} sub={seesAll ? "Log the request as soon as it comes in, so it is never forgotten." : "Pick who should do it. They get a message, and you hear when it is ready."} />
      <div className="card" style={{ maxWidth: 640 }}>
        {error && <div className="msg err">Fill in the title, client, service, person and due date.</div>}
        <form action={createTask}>
          {from === "client" && <input type="hidden" name="from" value="client" />}
          <div className="fld">
            <label htmlFor="title">What needs to be done?</label>
            <input id="title" name="title" type="text" required maxLength={160} placeholder="e.g. Reply to comments on the new reel" />
          </div>
          <div className="fld">
            <label htmlFor="details">Details (optional)</label>
            <textarea id="details" name="details" maxLength={1000} placeholder="Paste the client's message or add instructions" />
          </div>
          <div className="grid2">
            <TaskWho data={data} client={Number(client)} person={Number(person)} />
            <div className="fld">
              <label htmlFor="due">Due date</label>
              <input id="due" name="due" type="date" required defaultValue={isDate(String(due ?? "")) ? due : addDays(today(), 1)} />
            </div>
            <div className="fld">
              <label htmlFor="priority">Priority</label>
              <PriorityPick id="priority" name="priority" />
            </div>
            <div className="fld">
              <label htmlFor="source">Came from</label>
              <select id="source" name="source">
                <option>WhatsApp</option>
                <option>Call</option>
                <option>Email</option>
                <option>Internal</option>
              </select>
            </div>
          </div>
          <div className="acts" style={{ marginTop: 6 }}>
            <button className="btn">{seesAll ? "Create task" : "Send it to them"}</button>
            <Link href={from === "client" && Number(client) ? `/clients/${Number(client)}` : "/tasks"} className="linkbtn">Cancel</Link>
          </div>
        </form>
      </div>
    </>
  );
}
