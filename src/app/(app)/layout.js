import Link from "next/link";
import { requireUser, isManager, canDocuments } from "@/lib/auth";
import { logout } from "@/app/actions";
import { ensureRecurring } from "@/lib/recurring";
import NavLinks from "@/components/NavLinks";
import YDock from "@/components/YDock";

const ROLE = { owner: "Owner", lead: "Lead", member: "Team member" };

export default async function AppLayout({ children }) {
  const user = await requireUser();
  await ensureRecurring(); // create any repeating tasks that are due today
  const links = [
    ...(isManager(user)
      ? [["/dashboard", "Dashboard"], ["/tasks", "Tasks"], ["/recurring", "Repeating"], ["/team", "Team"], ["/attendance", "Attendance"], ["/leads", "Leads"], ["/inbox", "Inbox"], ["/clients", "Clients"], ["/samples", "Samples"]]
      : []),
    ...(user.role === "owner" ? [["/services", "Services"], ["/emails", "Auto emails"]] : []),
    ...(canDocuments(user) ? [["/documents", "Documents"]] : []),
    ["/my-day", "My Day"],
    ["/notifications", "Notifications"],
    ["/account", "Account"],
  ];

  // Quick actions in the corner Y, picked for what this person can actually do.
  // Everything this person may want as a quick action. The corner Y shows 4 of them, picked
  // in the browser by what this person opens most (see YDock.js); this order is the default.
  const manager = isManager(user);
  const owner = user.role === "owner";
  const quick = [
    ...(manager ? [["/tasks/new", "New task", "task"]] : [["/my-day", "My Day", "day"]]),
    ...(owner ? [["/team#add", "Add team member", "person"]] : manager ? [["/my-day", "My Day", "day"]] : []),
    ...(manager ? [["/clients#add", "Add client", "client"], ["/leads/new", "New lead", "lead"], ["/inbox", "Inbox", "mail"], ["/recurring#add", "Repeating task", "repeat"]] : []),
    ...(canDocuments(user) ? [["/documents/new", "New document", "doc"]] : []),
    ...(manager ? [["/attendance", "Attendance", "attendance"]] : []),
    ["/notifications", "Notifications", "bell"],
    ...(manager ? [["/dashboard", "Dashboard", "chart"]] : []),
    ["/account", "Account", "account"],
  ];

  return (
    <div className="shell">
      <aside className="side">
        <Link href="/" className="brand">
          <img src="/yenoh-logo.png" alt="Yenoh" />
          <span className="mark">Desk</span>
        </Link>
        <NavLinks links={links} />
        <div className="who">
          <div>
            <b>{user.name}</b>
            <span className="muted">{ROLE[user.role]}</span>
          </div>
          <form action={logout}>
            <button className="linkbtn">Log out</button>
          </form>
        </div>
      </aside>
      <main className="main">{children}</main>
      <YDock actions={quick} userId={user.id} />
    </div>
  );
}
