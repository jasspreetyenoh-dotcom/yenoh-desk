import { today, diffDays, fmtDate } from "@/lib/time";
import { PRIORITIES } from "@/lib/taskRules";

export const STATUS = { todo: "To do", doing: "In progress", review: "To check", client: "With the client", done: "Done" };

// Page title with the yellow marker swipe from yenoh.in on the last word.
export function PageHead({ title, mark, sub, children }) {
  return (
    <div className="head">
      <div>
        <h1>
          {title} {mark && <span className="mark">{mark}</span>}
        </h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function DueChip({ task }) {
  if (task.status === "done") return <span className="chip green">Done</span>;
  const t = today(), d = diffDays(task.due, t), late = diffDays(t, task.now_due ?? task.due); // now_due: the day of the step it is at
  if (d < 0 || late > 0)
    return <><span className="chip red">Overdue {Math.max(late, -d)} {Math.max(late, -d) === 1 ? "day" : "days"}</span>{d > 0 && <span className="chip">Due {fmtDate(task.due)}</span>}</>;
  if (d === 0) return <span className="chip yellow">Due today</span>;
  if (d === 1) return <span className="chip soft">Due tomorrow</span>;
  return <span className="chip">Due {fmtDate(task.due)}</span>;
}

// Nothing for a normal task, so only the ones that matter stand out.
export function PriorityChip({ task }) {
  if (!task.priority || task.status === "done") return null;
  return <span className={`chip ${task.priority === 2 ? "red" : "yellow"}`}>{PRIORITIES[task.priority]}</span>;
}

// Text someone typed, with its web addresses as links. Only http and https, so nothing in it can run.
export function Typed({ text }) {
  return String(text).split(/(https?:\/\/[^\s<>"]+)/gi).map((part, i) => {
    if (i % 2 === 0) return part;
    const end = part.match(/[.,;:!?)\]]*$/)[0]; // the full stop after an address is not part of it
    const url = part.slice(0, part.length - end.length);
    return <span key={i}><a href={url} target="_blank" rel="noopener noreferrer" className="typed-link">{url}</a>{end}</span>;
  });
}

export function TodayChip({ att }) {
  if (att?.status === "leave") return <span className="chip yellow">On leave</span>;
  if (att?.out_time) return <span className="chip grey">Left at {att.out_time}</span>;
  if (att?.in_time) return <span className="chip green">In at {att.in_time}</span>;
  if (att?.status === "present") return <span className="chip green">Present</span>;
  return <span className="chip red">Not checked in</span>;
}

export function Hidden({ id }) {
  return <input type="hidden" name="id" value={id} />;
}

// WhatsApp opens with the words ready. Without a number it asks who it is for. The person sends it themselves.
export const WhatsApp = ({ phone, text, children, className = "btn-sm btn-white" }) => (
  <a className={className} href={`https://wa.me/${phone || ""}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">{children}</a>
);
