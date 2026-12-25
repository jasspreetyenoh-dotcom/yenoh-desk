// Who may use what in Desk. This is the only place that decides it: pages, buttons, files, the menu and
// notifications all ask can(). No imports, so the browser and the tests can use it too.
//
// A role is a set of features. The owner can switch single features on or off for one person; only those
// differences are kept (users.access), so everyone else follows their role.
// Pay, offer letters, adding people, services and settings are not features: they are always owner only.

// name, and what it lets someone do
export const FEATURES = {
  tasks: ["All tasks", "Give, change, check and approve everyone's work, and set repeating tasks"],
  ask: ["Ask the team for work", "Give someone a task and follow it, without seeing all other tasks"],
  clients: ["All clients", "Add and change clients, with their phone numbers and emails"],
  myclients: ["The clients they work for", "Services, files and links. No phone number, email or money"],
  leads: ["Leads", "Leads and the lead finder"],
  inbox: ["Inbox", "Read and answer the mail to grow@yenoh.in"],
  samples: ["Website samples", "Sample links, feedback from clients and approvals"],
  team: ["Team and attendance", "Who is working today, check-ins and their photos"],
  papers: ["Proposals and invoices", "Make proposals, agreements and invoices with your signature, and see what clients owe"],
  certificates: ["Certificates and letters", "Make, issue, download and revoke them"],
  helper: ["AI helper", "Type what they want in the corner Y. It never does or shows more than they can do themselves"],
};

// The first one includes the second.
const INCLUDES = { tasks: "ask", clients: "myclients" };
export const includedIn = (feature) => Object.keys(INCLUDES).find((big) => INCLUDES[big] === feature);

// "lead" is what managers were called before there were roles. It stays, so nobody's access changed.
export const ROLES = {
  owner: { name: "Owner", about: "Everything, with full control.", can: Object.keys(FEATURES) },
  lead: {
    name: "Manager", about: "Runs the daily work: gives, checks and approves all tasks, and looks after clients, leads and the team.",
    can: ["tasks", "ask", "clients", "myclients", "leads", "inbox", "samples", "team", "helper"],
  },
  sales: { name: "Sales", about: "Finds and wins clients, answers mail, and asks the team for work.", can: ["ask", "clients", "myclients", "leads", "inbox", "samples", "helper"] },
  developer: { name: "Developer", about: "Own tasks, website samples, and the clients they work for.", can: ["myclients", "samples", "helper"] },
  designer: { name: "Designer", about: "Own tasks, and the clients they work for with their brand files.", can: ["myclients", "helper"] },
  editor: { name: "Video editor", about: "Own tasks, and the clients they work for with their files.", can: ["myclients", "helper"] },
  social: { name: "Social media & ads", about: "Own tasks, and the clients they work for with their pages and links.", can: ["myclients", "helper"] },
  member: { name: "Team member", about: "Only My Day: their own tasks and attendance. Good for interns.", can: [] },
};
// The roles the owner can give. There is one owner.
export const GIVEN = Object.keys(ROLES).filter((r) => r !== "owner");
export const roleName = (role) => (ROLES[role] ?? ROLES.member).name;

const standard = (role, feature) => (Object.hasOwn(ROLES, role) ? ROLES[role] : ROLES.member).can.includes(feature);

// Works with any row that has role and access.
export function can(u, feature) {
  if (!u || !Object.hasOwn(FEATURES, feature)) return false;
  if (u.role === "owner") return true;
  let own;
  try {
    own = JSON.parse(u.access || "{}");
  } catch {
    return false; // cannot be read: better too little than too much
  }
  const has = (f) => (Object.hasOwn(own, f) ? own[f] === true : standard(u.role, f));
  const big = includedIn(feature);
  return has(feature) || (!!big && has(big));
}

// What to keep for someone: only where they differ from their role.
export function accessFor(role, ticked) {
  const want = new Set(ticked);
  for (const [big, small] of Object.entries(INCLUDES)) if (want.has(big)) want.add(small);
  const own = Object.fromEntries(Object.keys(FEATURES).filter((f) => want.has(f) !== standard(role, f)).map((f) => [f, want.has(f)]));
  return Object.keys(own).length ? JSON.stringify(own) : "";
}

// Where someone differs from their role, in words: "+ Leads", "− Inbox".
export const differences = (u) =>
  u.role === "owner" ? [] : Object.keys(FEATURES).filter((f) => can(u, f) !== standard(u.role, f)).map((f) => `${can(u, f) ? "+" : "−"} ${FEATURES[f][0]}`);

// The dashboard is for whoever has something waiting there. Everyone else starts at My Day.
export const seesDashboard = (u) => ["tasks", "leads", "inbox", "team"].some((f) => can(u, f));

// A first guess from someone's job, for example "Video Editor" in their offer letter. The owner sees it and can change it.
// Never Manager: that one gives a lot of access, so the owner picks it.
export function guessRole(job = "") {
  const fits = [["sales", /sales|business dev/i], ["social", /social|\bads?\b|marketing/i], ["editor", /video|editor|reels?\b/i], ["developer", /develop|web|software|programmer/i], ["designer", /design|graphic|brand/i]];
  return fits.find(([, words]) => words.test(job))?.[0] ?? "member";
}
