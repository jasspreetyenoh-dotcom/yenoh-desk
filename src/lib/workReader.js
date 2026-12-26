// Reads a message and gives back drafts of jobs. Nothing is saved here: that happens with "Give out" (job-actions.js).
import { can } from "./roles";
import { today } from "./time";
import { taskFormData } from "./tasks";
import { hider } from "./helperRules";
import { askGoogle, mayUseHelper } from "./helper";
import { WORK_REPLY, cleanMessage, readMessage, readWorkReply, workInstructions } from "./workRules";

// plain: without Google, because someone did not want to wait for it.
// Google's AI is only for the people who may use the helper (Work > AI helper). For the others, and when Google is busy,
// Desk reads the message itself. Gives { jobs, by, note }.
export async function readWork(user, words, plain) {
  const text = cleanMessage(words);
  if (!can(user, "ask") || !text) return { jobs: [], by: "desk" };
  const data = await taskFormData(user), day = today();
  const own = (note) => ({ jobs: readMessage(text, data, day), by: "desk", note });
  if (plain || !(await mayUseHelper(user))) return own();
  const lists = { clients: data.clients, services: data.services, people: data.people.map((p) => ({ id: p.id, name: p.name })) };
  const { hide, back } = hider(lists);
  const { text: answer, error, done } = await askGoogle(user, workInstructions(data.services, day), [{ role: "user", parts: [{ text: hide(text) }] }], WORK_REPLY);
  if (error) return own(`${error.replace(/ \(Google said:.*\)$/s, "").replace(/ Please try again in [^.]*\./, "")} Desk read it by itself this time, so look a bit closer.`);
  const jobs = readWorkReply(answer, lists, back);
  await done(jobs ? "answered" : "unclear");
  if (!jobs) return own("Google's AI could not work it out. Desk read it by itself this time, so look a bit closer.");
  return { jobs, by: "ai" };
}
