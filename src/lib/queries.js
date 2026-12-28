import { all } from "./db.js";

// The steps of a job as one piece of text, for stepsOf() in jobRules.js.
export const STEPS = `(SELECT json_group_array(json_object('id', z.id, 'pos', z.pos, 'name', z.name, 'kind', z.kind, 'person', z.person_id,
      'who', w.name, 'active', w.active, 'day', z.day, 'minutes', z.minutes, 'started', z.started_at, 'done', z.done_at, 'by', z.done_by, 'proof', z.proof))
    FROM task_steps z LEFT JOIN users w ON w.id = z.person_id WHERE z.task_id = t.id)`;

// now_due: the day the step it is at should be ready. Without steps that is the due date.
export const TASK_SELECT = `
  SELECT t.*, c.name AS client, s.name AS service, u.name AS assignee,
    (SELECT COUNT(*) FROM task_comments m WHERE m.task_id = t.id) AS comments,
    ${STEPS} AS steps, k.name AS step, k.ready_at AS step_since, COALESCE(NULLIF(k.day, ''), t.due) AS now_due
  FROM tasks t
  JOIN clients c ON c.id = t.client_id
  JOIN services s ON s.id = t.service_id
  JOIN users u ON u.id = t.assignee_id
  LEFT JOIN task_steps k ON k.id = t.step_id`;

// Someone works on a job when it is with them now, or when one of its steps is theirs. For tasks with the name k or t.
export const worksOn = (task, who) => `(${task}.assignee_id = ${who} OR EXISTS(SELECT 1 FROM task_steps z WHERE z.task_id = ${task}.id AND z.person_id = ${who}))`;

// The day a job has to move on: the day of the step it is at, or the due date without steps. Late means this day is over.
export const dayNow = (task) => `COALESCE(NULLIF((SELECT day FROM task_steps y WHERE y.id = ${task}.step_id), ''), ${task}.due)`;

// Urgent work first, then by date. On the same date, High before Normal.
export const TASK_ORDER = "t.priority = 2 DESC, t.due, t.priority DESC, t.id";

// The same for the person who has to do it: by the day of the step, and what they have begun comes first.
export const STEP_ORDER = "t.priority = 2 DESC, t.status = 'doing' DESC, now_due, t.priority DESC, t.id";

export const parseList = (json) => {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

export const activeUsers = () => all("SELECT * FROM users WHERE active = 1 ORDER BY name");
export const activeClients = () => all("SELECT * FROM clients WHERE active = 1 ORDER BY name");
export const services = () => all("SELECT * FROM services ORDER BY sort, name");
