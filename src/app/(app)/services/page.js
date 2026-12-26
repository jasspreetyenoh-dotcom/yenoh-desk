import { requireOwner } from "@/lib/auth";
import { services, parseList } from "@/lib/queries";
import { updateService, createService } from "@/app/config-actions";
import { planOf } from "@/lib/jobRules";
import { PageHead, Hidden } from "@/components/ui";
import PlanEdit from "@/components/PlanEdit";
import "@/components/work.css";

export const metadata = { title: "Services · Yenoh Desk" };

const ERRORS = {
  name: "Enter a name for the service.",
  duplicate: "A service with that name already exists.",
  plan: "Give every step a name. A job starts with a step that someone does, not with a check.",
};

export default async function ServicesPage({ searchParams }) {
  await requireOwner();
  const { error, saved, added, at } = await searchParams;
  const list = await services();

  return (
    <>
      <PageHead
        title="Services &"
        mark="steps"
        sub="What happens in every new job of a service: who does what, what the client must send, and what is checked before it goes on."
      />
      {added && <div className="msg ok">Service added.</div>}
      {ERRORS[error] && <div className="msg err">{ERRORS[error]}</div>}
      <p className="muted" style={{ marginBottom: 16 }}>Changes apply to new jobs. Jobs that already exist keep the steps and the checklist they started with.</p>

      <div className="stack" style={{ maxWidth: 760 }}>
        {list.map((s) => {
          const plan = planOf(s);
          return (
          <div className="card" key={s.id} id={`s${s.id}`}>
            <form action={updateService}>
              <Hidden id={s.id} />
              <div className="fld">
                <label htmlFor={`name-${s.id}`}>Service name</label>
                <input id={`name-${s.id}`} name="name" type="text" required maxLength={80} defaultValue={s.name} />
              </div>
              <details className="also" open={String(saved) === String(s.id) || String(at) === String(s.id)}>
                <summary className="fold">{plan.steps.map((x) => x.name).join(" → ")}</summary>
                <PlanEdit key={s.plan + s.name} id={s.id} name={s.name} plan={plan} own={Boolean(s.plan)} />
                <div className="fld">
                  <label htmlFor={`cl-${s.id}`}>Checklist before it is checked (one per line)</label>
                  <textarea id={`cl-${s.id}`} name="checklist" style={{ minHeight: 110 }} defaultValue={parseList(s.checklist).join("\n")} />
                </div>
              </details>
              <div className="acts" style={{ marginTop: 14 }}>
                <button className="btn-sm">Save</button>
                {String(saved) === String(s.id) && <span className="chip green">Saved</span>}
              </div>
            </form>
          </div>
          );
        })}

        <div className="card">
          <h2>Add a service</h2>
          <form action={createService}>
            <div className="fld">
              <label htmlFor="new-name">Service name</label>
              <input id="new-name" name="name" type="text" required maxLength={80} />
            </div>
            <div className="fld">
              <label htmlFor="new-cl">Checklist before it is checked (one per line)</label>
              <textarea id="new-cl" name="checklist" style={{ minHeight: 90 }} />
              <p className="hint">Desk gives it steps by its name. You can change them here after you add it.</p>
            </div>
            <button className="btn">Add service</button>
          </form>
        </div>
      </div>
    </>
  );
}
