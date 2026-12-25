import { all } from "@/lib/db";
import { when } from "@/lib/samples-ui";
import { addComment, removeComment } from "@/app/work-actions";
import { Hidden, Typed } from "@/components/ui";
import ConfirmButton from "@/components/ConfirmButton";

// Everything said about a task, the oldest first, like a chat. The page around it checks who may open the task.
export default async function TaskComments({ task, me }) {
  const list = await all(
    "SELECT m.id, m.body, m.at, m.user_id, u.name AS who FROM task_comments m LEFT JOIN users u ON u.id = m.user_id WHERE m.task_id = ? ORDER BY m.id", task.id
  );
  return (
    <div className="card" id="comments">
      <h2>Comments</h2>
      {list.map((c) => (
        <div className="note-item" key={c.id}>
          <div className="meta">
            <b>{c.who ?? "Someone who left"}</b><span>{when(c.at)}</span>
            {(c.user_id === me.id || me.role === "owner") && (
              <form action={removeComment}><Hidden id={c.id} /><ConfirmButton className="linkbtn" message="Delete this comment for good?">Delete</ConfirmButton></form>
            )}
          </div>
          <p><Typed text={c.body} /></p>
        </div>
      ))}
      <form action={addComment} key={list.at(-1)?.id ?? 0} className={list.length ? "also" : undefined}>
        <Hidden id={task.id} />
        <div className="fld">
          <label htmlFor="body" className="sr">Your comment</label>
          <textarea id="body" name="body" required maxLength={2000} placeholder="Ask something, or tell the others where it stands" />
        </div>
        <button className="btn-sm">Send</button>
      </form>
    </div>
  );
}
