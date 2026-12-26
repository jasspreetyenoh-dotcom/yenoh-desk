"use client";

import { useEffect, useRef, useState } from "react";
import { moveTo } from "@/app/job-actions";
import "./jobs.css";

// What a move means, asked before anything changes: the person sees which steps count as ready now.
const MEANS = {
  start: (t) => `Start “${t}” again from the first step? What was ready has to be done again.`,
  make: (t, from) => (from === "start" ? `Has the work on “${t}” begun?` : `Put “${t}” back to being made? The last person gets it again.`),
  check: (t, from) => (from === "start" || from === "make" ? `Is “${t}” ready to be checked? The steps before that count as ready.` : `Should “${t}” be checked again?`),
  client: (t, from) => (from === "done" ? `Does the client have to look at “${t}” again?` : `Is “${t}” with the client now? The steps before that count as ready and checked.`),
  done: (t) => `Is “${t}” done? All steps that are left count as ready.`,
};

// columns: [{ key, label, items: [{ id, title, can: [keys], card }] }]. The cards come ready from the server.
// With a mouse you can pull a card to another column. On a phone you open the job, which has the same buttons.
export default function Board({ columns, canMove }) {
  const box = useRef(null), dialog = useRef(null), pull = useRef(null), justPulled = useRef(false);
  const [over, setOver] = useState(null); // while pulling: { id, can, from, to }
  const [ask, setAsk] = useState(null); // { id, title, from, to }
  const [waiting, setWaiting] = useState(0);
  const [error, setError] = useState("");

  const end = () => {
    pull.current?.ghost?.remove();
    pull.current = null;
    setOver(null);
  };
  useEffect(() => {
    const move = (e) => {
      const p = pull.current;
      if (!p) return;
      if (!p.ghost) {
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 7) return;
        const r = p.el.getBoundingClientRect();
        p.dx = p.x - r.left;
        p.dy = p.y - r.top;
        p.ghost = p.el.cloneNode(true);
        p.ghost.classList.add("ghost");
        p.ghost.style.width = `${r.width}px`;
        p.ghost.setAttribute("aria-hidden", "true");
        document.body.append(p.ghost);
        window.getSelection()?.removeAllRanges();
      }
      p.ghost.style.transform = `translate(${e.clientX - p.dx}px, ${e.clientY - p.dy}px) rotate(1.5deg)`;
      const under = [...box.current.querySelectorAll("[data-col]")].filter((c) => {
        const r = c.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX <= r.right;
      });
      const at = under.length > 1 ? under.find((c) => e.clientY <= c.getBoundingClientRect().bottom) : under[0];
      p.to = at && at.dataset.col !== p.from && p.item.can.includes(at.dataset.col) ? at.dataset.col : null;
      setOver((o) => (o && o.to === p.to ? o : { id: p.item.id, can: p.item.can, from: p.from, to: p.to }));
    };
    const up = () => {
      const p = pull.current;
      if (!p) return;
      if (p.ghost) {
        justPulled.current = true; // the click that follows is not meant to open the job
        setTimeout(() => (justPulled.current = false), 0);
        if (p.to) setAsk({ id: p.item.id, title: p.item.title, from: p.from, to: p.to });
      }
      end();
    };
    const key = (e) => e.key === "Escape" && pull.current && end();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", key);
      pull.current?.ghost?.remove();
    };
  }, []);
  useEffect(() => {
    if (ask) dialog.current.showModal();
  }, [ask]);

  const yes = async () => {
    const { id, to } = ask;
    dialog.current.close();
    setWaiting(id);
    setError("");
    try {
      const r = await moveTo(id, to);
      if (r?.error) setError(r.error);
    } catch {
      setError("That did not arrive. Check your internet and try again.");
    }
    setWaiting(0);
  };

  return (
    <>
      {error && <div className="msg err" role="alert">{error}</div>}
      <div className="board-in">
        <div
          className="board five" ref={box}
          onClickCapture={(e) => { if (justPulled.current) { e.preventDefault(); e.stopPropagation(); } }}
          onDragStart={(e) => canMove && e.preventDefault()}
        >
          {columns.map((c) => (
            <div className={"col" + (over?.to === c.key ? " over" : over && c.key !== over.from && !over.can.includes(c.key) ? " no" : "")} key={c.key} id={c.key} data-col={c.key}>
              <h3><span>{c.label}</span><span>{c.items.length}</span></h3>
              {c.items.length === 0 && <div className="empty">Nothing</div>}
              {c.items.map((item) => (
                <div
                  key={item.id} className={"tk" + (canMove ? " pull" : "") + (over?.id === item.id ? " pulled" : "") + (waiting === item.id ? " wait" : "")}
                  onPointerDown={(e) => {
                    if (!canMove || waiting || e.pointerType === "touch" || e.button !== 0) return;
                    pull.current = { el: e.currentTarget, item, from: c.key, x: e.clientX, y: e.clientY };
                  }}
                >
                  {item.card}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <dialog ref={dialog} className="ask" aria-label="Move this job" onClose={() => setAsk(null)} onClick={(e) => e.target === dialog.current && dialog.current.close()}>
        {ask && (
          <div className="ask-in">
            <p>{MEANS[ask.to](ask.title, ask.from)}</p>
            <div className="ask-do">
              <button type="button" className="btn-sm btn-white" onClick={() => dialog.current.close()}>No</button>
              <button type="button" className="btn-sm" onClick={yes}>Yes</button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
