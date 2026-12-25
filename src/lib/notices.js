// What each kind of notification is about: the menu group it belongs to, its icon and its colour.
// Used by the Notifications page and by the pop-up, so both always look the same.
// A new kind that is missing here still works: it shows a bell, under Team.
const KINDS = {
  assigned: ["Work", "task"],
  "task-change": ["Work", "edit"],
  review: ["Work", "eye"],
  comment: ["Work", "chat"],
  approved: ["Work", "check", "good"],
  sentback: ["Work", "back", "bad"],
  reminder: ["Work", "clock"],
  summary: ["Work", "clock"],
  "mail-returned": ["Work", "mail", "bad"],
  lead: ["Sales", "lead"],
  "lead-result": ["Sales", "flag"],
  "lead-reminder": ["Sales", "clock"],
  mail: ["Sales", "mail"],
  "mail-reminder": ["Sales", "clock"],
  client: ["Clients", "client"],
  sample: ["Clients", "screen"],
  paper: ["Clients", "doc"],
  "paper-reminder": ["Clients", "rupee"],
  verify: ["Team", "camera"],
  offer: ["Team", "doc"],
  document: ["Team", "doc"],
  account: ["Team", "person"],
  pay: ["Team", "rupee"],
  "pay-reminder": ["Team", "clock"],
};

// The pop-up appears by itself, maybe while the screen is shared. These show only their title there.
const PRIVATE = ["pay", "pay-reminder", "paper-reminder", "offer"];
export const popBody = (n) => (PRIVATE.includes(n.kind) ? "Open it to see the details." : n.body);

// The same groups, in the same order, as the menu.
export const NOTICE_GROUPS = ["Work", "Sales", "Clients", "Team"];

export function noticeLook(kind) {
  const [group, icon, tone = ""] = KINDS[kind] ?? ["Team", "bell"];
  return { group, icon, tone };
}

export const kindsIn = (group) => Object.keys(KINDS).filter((k) => KINDS[k][0] === group);
export const allKinds = Object.keys(KINDS);
