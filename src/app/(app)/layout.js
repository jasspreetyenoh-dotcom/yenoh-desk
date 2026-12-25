import Link from "next/link";
import { requireUser, isManager, canDocuments, canPapers } from "@/lib/auth";
import { ensureRecurring } from "@/lib/recurring";
import SideNav from "@/components/SideNav";
import YDock from "@/components/YDock";
import Toasts from "@/components/Toasts";

const ROLE = { owner: "Owner", lead: "Lead", member: "Team member" };

export default async function AppLayout({ children }) {
  const user = await requireUser();
  await ensureRecurring(); // create any repeating tasks that are due today
  const manager = isManager(user);
  const owner = user.role === "owner";

  // The sidebar. A group's first page is the one that opens when you click the group's name.
  const groups = [
    ...(manager ? [{ label: "Dashboard", href: "/dashboard" }] : []),
    { label: "My Day", href: "/my-day" },
    ...(owner ? [] : [{ label: "My pay", href: "/my-pay" }]),
    ...(manager
      ? [
          { label: "Work", links: [["/tasks", "Tasks"], ["/recurring", "Repeating tasks"], ...(owner ? [["/services", "Services"]] : [])] },
          { label: "Sales", links: [["/leads", "Leads"], ["/inbox", "Inbox"], ...(owner ? [["/emails", "Auto emails"]] : [])] },
          { label: "Clients", links: [["/clients", "All clients"], ...(canPapers(user) ? [["/papers", "Proposals & invoices"]] : []), ["/samples", "Website samples"]] },
          { label: "Team", links: [["/team", "People"], ["/attendance", "Attendance"], ...(owner ? [["/pay", "Pay"]] : []), ...(owner ? [["/offers", "Offer letters"]] : []), ...(canDocuments(user) ? [["/documents", "Certificates"]] : [])] },
        ]
      : []),
  ];

  // Quick actions in the corner Y, picked for what this person can actually do.
  // Everything this person may want as a quick action. The corner Y shows 4 of them, picked
  // in the browser by what this person opens most (see YDock.js); this order is the default.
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
        <SideNav groups={groups} name={user.name} role={ROLE[user.role]} userId={user.id} />
      </aside>
      <main className="main">{children}</main>
      <YDock actions={quick} userId={user.id} />
      <Toasts />
    </div>
  );
}
