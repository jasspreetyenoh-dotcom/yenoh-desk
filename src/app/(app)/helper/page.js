import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { WHO, helperReady, helperSettings, helperUse } from "@/lib/helper";
import { saveHelperSettings } from "@/app/helper-actions";
import { PageHead } from "@/components/ui";

export const metadata = { title: "AI helper · Yenoh Desk" };

const money = (r) => (r < 1 ? "Less than ₹1" : `About ₹${Math.ceil(r).toLocaleString("en-IN")}`);

export default async function HelperPage({ searchParams }) {
  await requireOwner();
  const [q, set, use] = await Promise.all([searchParams, helperSettings(), helperUse()]);
  const ready = helperReady();
  return (
    <>
      <PageHead title="AI" mark="helper" sub="Click the Y in the corner and type what you want. Desk shows what it understood, and does it when you press Do it." />
      {q.saved && <div className="msg ok">Saved.</div>}
      {q.error && <div className="msg err">The limit can be ₹10 to ₹10,000 a month.</div>}
      <div className="cols2">
        <div className="stack">
          {(!ready || q.key) && (
            <div className="card">
              <h2>{ready ? "Put in a new key" : "Not switched on yet: it needs your key"}</h2>
              <ol style={{ paddingLeft: 20, display: "grid", gap: 8, marginBottom: 12 }}>
                <li>Make an account on <a href="https://platform.claude.com" target="_blank" rel="noopener noreferrer" className="linkbtn">platform.claude.com</a> and add a small credit under Billing. It is separate from the Claude app.</li>
                <li>
                  Open <a href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noopener noreferrer" className="linkbtn">API keys</a>{" "}and click Create key (if it first offers other ways, click Somewhere else). Name it &quot;desk&quot;, then choose:
                  Expires <b>Never</b>, or the helper stops on that day. Linked account <b>you</b>. Scope <b>one workspace</b> (Default), not Organization. Copy the key: it is shown only once.
                </li>
                <li>In Vercel, open Desk&apos;s project, then Settings, Environment Variables. Add the name <b>ANTHROPIC_API_KEY</b> and paste the key as its value.</li>
                <li>Redeploy Desk. The helper is then in the corner Y{ready ? "." : ", first only for you."}</li>
              </ol>
              <p className="muted">The key is like a password for your money. Do not send it to anyone, also not in a chat.</p>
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
            <div className="fld" style={{ maxWidth: 220 }}>
              <label htmlFor="limit">Most to spend in a month (₹)</label>
              <input id="limit" name="limit" type="text" inputMode="numeric" pattern="[0-9]{2,5}" title="A whole number, for example 200" required defaultValue={set.month_limit} />
            </div>
            <button className="btn">Save</button>
            {ready && !q.key && <p className="muted" style={{ marginTop: 14 }}>Need to change the key? <Link href="/helper?key=1" className="linkbtn">Show the steps</Link></p>}
          </form>
        </div>
        <div className="stack">
          <div className="card">
            <h2>This month</h2>
            <p style={{ marginBottom: 12 }}>{use.n === 0 ? "Not used yet." : <><b>{money(use.rupees)}</b> of ₹{set.month_limit.toLocaleString("en-IN")}, for {use.n} {use.n === 1 ? "message" : "messages"}.</>}</p>
            {use.people.length > 0 && (
              <div className="tablewrap">
                <table>
                  <thead><tr><th>Who</th><th>Messages</th><th>Saved</th></tr></thead>
                  <tbody>{use.people.map((p, i) => <tr key={i}><td>{p.name ?? "Someone who is gone"}</td><td>{p.n}</td><td>{p.saved}</td></tr>)}</tbody>
                </table>
              </div>
            )}
            <p className="muted" style={{ marginTop: 12 }}>Desk counts a little too much on purpose, so it stops before your limit. Your real bill is in your Anthropic account.</p>
          </div>
          <div className="card">
            <h2>What it can and cannot do</h2>
            <p style={{ marginBottom: 10 }}>It adds clients, gives out tasks, and shows tasks and who has how much work. Everyone gets only what they can do and see themselves.</p>
            <p style={{ marginBottom: 10 }}>It never deletes or changes what is in Desk, never sends emails to clients, and never touches money.</p>
            <p className="muted">What goes to Anthropic: the words someone types, and the names of clients, services and people. Phone numbers and emails are taken out first. They delete it within 30 days, and do not train on it. Only what their system flags as misuse, or what the law asks for, is kept longer. Desk itself does not keep what was typed.</p>
          </div>
        </div>
      </div>
    </>
  );
}
