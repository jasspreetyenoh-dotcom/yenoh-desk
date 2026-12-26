// The sidebar and the quick actions in the corner Y, made from what someone may use (see roles.js).
import { can, seesDashboard } from "./roles.js";

// A group's first page is the one that opens when you click the group's name. A group with only one page
// is shown as that page. New pages go in one of these groups, not beside them.
export function menuFor(u) {
  const owner = u.role === "owner", may = (f) => can(u, f);
  const group = (label, links) => {
    const has = links.filter(Boolean);
    return has.length === 0 ? null : has.length === 1 ? { label: has[0][1], href: has[0][0] } : { label, links: has };
  };
  return [
    seesDashboard(u) && { label: "Dashboard", href: "/dashboard" },
    { label: "My Day", href: "/my-day" },
    !owner && { label: "My pay", href: "/my-pay" },
    group("Work", [
      may("ask") && ["/tasks", may("tasks") ? "Tasks" : "Work I asked for"], may("tasks") && ["/recurring", "Repeating tasks"], owner && ["/services", "Services"], owner && ["/helper", "AI helper"],
    ]),
    group("Sales", [may("leads") && ["/leads", "Leads"], may("inbox") && ["/inbox", "Inbox"], owner && ["/emails", "Auto emails"]]),
    group("Clients", [
      may("myclients") && ["/clients", may("clients") ? "All clients" : "My clients"], may("papers") && ["/papers", "Proposals & invoices"], may("samples") && ["/samples", "Website samples"],
    ]),
    group("Team", [
      may("team") && ["/team", "People"], may("team") && ["/attendance", "Attendance"], owner && ["/pay", "Pay"], owner && ["/offers", "Offer letters"], may("certificates") && ["/documents", "Certificates"],
    ]),
  ].filter(Boolean);
}

// Every page someone can ask for by name in the corner Y ("open inbox"): the menu, its groups and the quick actions.
export const pagesFor = (u) => [
  ...menuFor(u).flatMap((g) => (g.links ? g.links : [[g.href, g.label]])), ["/", "Home"],
  ...menuFor(u).filter((g) => g.links).map((g) => [g.links[0][0], g.label]), ...quickFor(u).map(([href, label]) => [href, label]),
  ...(can(u, "ask") ? [["/tasks", "Work today"], ["/tasks?view=board", "Board"], ["/tasks?view=calendar", "Calendar"], ["/tasks/new", "New task"], ["/tasks/new", "New job"]] : []),
];

// Everything someone may want as a quick action. The corner Y shows 4 of them, picked in the browser by what
// this person opens most (see YDock.js). This order is the default.
export function quickFor(u) {
  const owner = u.role === "owner", may = (f) => can(u, f);
  return [
    may("ask") && ["/tasks/new", may("tasks") ? "New work" : "Ask for work", "task"],
    owner ? ["/team#add", "Add team member", "person"] : ["/my-day", "My Day", "day"],
    may("clients") ? ["/clients/new", "Add client", "client"] : may("myclients") && ["/clients", "My clients", "client"],
    may("leads") && ["/leads/new", "New lead", "lead"],
    may("inbox") && ["/inbox", "Inbox", "mail"],
    may("tasks") && ["/recurring#add", "Repeating task", "repeat"],
    may("certificates") && ["/documents/new", "New document", "doc"],
    may("samples") && ["/samples", "Website samples", "screen"],
    may("team") && ["/attendance", "Attendance", "attendance"],
    ["/notifications", "Notifications", "bell"],
    seesDashboard(u) && ["/dashboard", "Dashboard", "chart"],
    ["/account", "Account", "account"],
  ].filter(Boolean);
}
