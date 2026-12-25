import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { WHO, helperReady, helperSettings, helperUse } from "@/lib/helper";
import { MOST_MONTH } from "@/lib/helperRules";
import { saveHelperSettings } from "@/app/helper-actions";
import { PageHead } from "@/components/ui";

export const metadata = { title: "AI helper · Yenoh Desk" };

export default async function HelperPage({ searchParams }) {
  await requireOwner();
  const [q, set, use] = await Promise.all([searchParams, helperSettings(), helperUse()]);
  const ready = helperReady();
  return (
    <>
      <PageHead title="AI" mark="helper" sub="Click the Y in the corner and type what you want. Desk shows what it understood, and does it when you press Do it." />
      {q.saved && <div className="msg ok">Saved.</div>}
      <div className="cols2">
        <div className="stack">
          {(!ready || q.key) && (
            <div className="card">
              <h2>{ready ? "Put in a new key" : "Not switched on yet: it needs your key"}</h2>
              <ol style={{ paddingLeft: 20, display: "grid", gap: 8, marginBottom: 12 }}>
                <li>Open <a href="https://aistudio.google.com/api-keys" target="_blank" rel="noopener noreferrer" className="linkbtn">Google AI Studio, API keys</a>{" "}and log in with your Google account. The first time, Google asks you to accept its terms.</li>
                <li>Click Create API key and make a <b>new project</b> for it, named &quot;desk&quot;. Do not pick a project that has billing, like the one for Google Maps: there Google charges for every message.</li>
                <li>Look at Plan (or Billing tier) next to the new key. If it says <b>Paid</b>, do not use that key.</li>
                <li>Copy the key. In Vercel, open Desk&apos;s project, then Settings, Environment Variables. Add the name <b>GEMINI_API_KEY</b> and paste the key as its value.</li>
                <li>Redeploy Desk. The helper is then in the corner Y{ready ? "." : ", first only for you."}</li>
              </ol>
              <p className="muted">The key is like a password. Do not send it to anyone, also not in a chat.</p>
            </div>
          )}
          <form action={saveHelperSettings} className="card">
            <h2>Who can use it</h2>
            <div className="checks" style={{ gridTemplateColumns: "1fr" }}>
              {Object.entries(WHO).map(([k, label]) => (
                <label key={k}><input type="radio" name="who" value={k} defaultChecked={set.who === k} /> <span>{label}</span></label>
              ))}
            </div>
            <p className="muted" style={{ marginBottom: 14 }}>Try it yourself first. For the team, each person&apos;s page has a switch &quot;AI helper&quot;. Team members with only My Day do not have it, unless you switch it on for them.</p>
            <button className="btn">Save</button>
            {ready && !q.key && <p className="muted" style={{ marginTop: 14 }}>Need to change the key? <Link href="/helper?key=1" className="linkbtn">Show the steps</Link></p>}
          </form>
        </div>
        <div className="stack">
          <div className="card">
            <h2>This month</h2>
            <p style={{ marginBottom: 12 }}>{use.n === 0 ? "Not used yet." : <><b>{use.n.toLocaleString("en-IN")}</b> {use.n === 1 ? "message" : "messages"}.</>}</p>
            {use.people.length > 0 && (
              <div className="tablewrap">
                <table>
                  <thead><tr><th>Who</th><th>Messages</th><th>Saved</th></tr></thead>
                  <tbody>{use.people.map((p, i) => <tr key={i}><td>{p.name ?? "Someone who is gone"}</td><td>{p.n}</td><td>{p.saved}</td></tr>)}</tbody>
                </table>
              </div>
            )}
            <p className="muted" style={{ marginTop: 12 }}>Google&apos;s free plan costs nothing. Google stops the helper when the free messages of a day are used up, and Desk stops it at {MOST_MONTH.toLocaleString("en-IN")} messages a month.</p>
          </div>
          <div className="card">
            <h2>What it can and cannot do</h2>
            <p style={{ marginBottom: 10 }}>It adds clients, gives out tasks, and shows tasks and who has how much work. Everyone gets only what they can do and see themselves.</p>
            <p style={{ marginBottom: 10 }}>It never deletes or changes what is in Desk, never sends emails to clients, and never touches money.</p>
            <p className="muted">What goes to Google: the words someone types, and the names of your services. Phone numbers, emails and the names of your clients and team are taken out first, and Desk puts them back after. A new client&apos;s name does go along, and so can a name that is only half typed, spelled very differently, or in Hindi or Punjabi letters. On the free plan Google may use all this to improve its products, and people at Google may read it. Desk itself does not keep what was typed.</p>
          </div>
        </div>
      </div>
    </>
  );
}
