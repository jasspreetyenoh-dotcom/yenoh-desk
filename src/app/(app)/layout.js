import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { menuFor, pagesFor, quickFor } from "@/lib/menu";
import { roleName } from "@/lib/roles";
import { ensureRecurring } from "@/lib/recurring";
import { mayUseHelper } from "@/lib/helper";
import { examplesFor } from "@/lib/helperRules";
import SideNav from "@/components/SideNav";
import YDock from "@/components/YDock";
import Toasts from "@/components/Toasts";

export default async function AppLayout({ children }) {
  const user = await requireUser();
  const [helper] = await Promise.all([mayUseHelper(user), ensureRecurring()]); // and create any repeating tasks that are due today

  return (
    <div className="shell">
      <aside className="side">
        <Link href="/" className="brand">
          <img src="/yenoh-logo.png" alt="Yenoh" />
          <span className="mark">Desk</span>
        </Link>
        <SideNav groups={menuFor(user)} name={user.name} role={roleName(user.role)} userId={user.id} />
      </aside>
      <main className="main">{children}</main>
      <YDock actions={quickFor(user)} userId={user.id} examples={helper ? examplesFor(user) : null} pages={helper ? pagesFor(user) : null} />
      <Toasts />
    </div>
  );
}
