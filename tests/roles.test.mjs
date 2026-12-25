// Who may open what. The table below is what the owner agreed to; change it only together with src/lib/roles.js.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { FEATURES, GIVEN, ROLES, accessFor, can, differences, guessRole, includedIn, roleName, seesDashboard } from "../src/lib/roles.js";
import { menuFor, quickFor } from "../src/lib/menu.js";
import { readLink } from "../src/lib/webLink.js";

const features = Object.keys(FEATURES);
const allowed = (u) => features.filter((f) => can(u, f));

test("each role can use exactly what the owner agreed to", () => {
  const table = {
    owner: features,
    lead: ["tasks", "ask", "clients", "myclients", "leads", "inbox", "samples", "team", "helper"],
    sales: ["ask", "clients", "myclients", "leads", "inbox", "samples", "helper"],
    developer: ["myclients", "samples", "helper"],
    designer: ["myclients", "helper"], editor: ["myclients", "helper"], social: ["myclients", "helper"], member: [],
  };
  assert.deepEqual(Object.keys(ROLES).sort(), Object.keys(table).sort());
  for (const [role, list] of Object.entries(table)) assert.deepEqual(allowed({ role, access: "" }).sort(), [...list].sort(), role);
  assert.ok(!GIVEN.includes("owner"));
});

test("nobody, a strange role, a strange feature and a broken setting get nothing", () => {
  for (const f of features) {
    assert.equal(can(null, f), false);
    assert.equal(can({ role: "boss", access: "" }, f), false);
    assert.equal(can({ role: "constructor" }, f), false);
    assert.equal(can({ role: "lead", access: "{broken" }, f), false);
    assert.equal(can({ role: "member", access: `{"${f}":"yes"}` }, f), false);
  }
  assert.equal(can({ role: "owner" }, "everything"), false);
  assert.equal(can({ role: "member", access: '{"toString":true}' }, "toString"), false);
});

test("the owner cannot be locked out by a setting", () => {
  assert.deepEqual(allowed({ role: "owner", access: '{"tasks":false}' }), features);
});

test("every mix of switches is kept exactly, for every role", () => {
  for (const role of GIVEN)
    for (let bits = 0; bits < 2 ** features.length; bits++) {
      const ticked = features.filter((_, i) => bits & (1 << i));
      const u = { role, access: accessFor(role, ticked) };
      const want = features.filter((f) => ticked.includes(f) || ticked.includes(includedIn(f)));
      assert.deepEqual(allowed(u), want, `${role} ${ticked}`);
      if (u.access === "") assert.deepEqual(allowed(u).sort(), [...ROLES[role].can].sort());
    }
  assert.equal(accessFor("sales", ROLES.sales.can), "");
  assert.equal(accessFor("member", ["owner", "everything"]), "");
  assert.deepEqual(differences({ role: "sales", access: accessFor("sales", ["ask", "clients", "leads", "samples", "helper", "papers"]) }), ["− Inbox", "+ Proposals and invoices"]);
});

const links = (u) => menuFor(u).flatMap((g) => (g.links ? g.links.map(([h]) => h) : [g.href]));

test("the owner and managers keep the menu they had before roles", () => {
  assert.deepEqual(menuFor({ role: "lead", access: "" }), [
    { label: "Dashboard", href: "/dashboard" }, { label: "My Day", href: "/my-day" }, { label: "My pay", href: "/my-pay" },
    { label: "Work", links: [["/tasks", "Tasks"], ["/recurring", "Repeating tasks"]] },
    { label: "Sales", links: [["/leads", "Leads"], ["/inbox", "Inbox"]] },
    { label: "Clients", links: [["/clients", "All clients"], ["/samples", "Website samples"]] },
    { label: "Team", links: [["/team", "People"], ["/attendance", "Attendance"]] },
  ]);
  assert.deepEqual(links({ role: "owner" }), [
    "/dashboard", "/my-day", "/tasks", "/recurring", "/services", "/helper", "/leads", "/inbox", "/emails", "/clients", "/papers", "/samples", "/team", "/attendance", "/pay", "/offers", "/documents",
  ]);
  assert.deepEqual(menuFor({ role: "member", access: "" }), [{ label: "My Day", href: "/my-day" }, { label: "My pay", href: "/my-pay" }]);
  assert.deepEqual(quickFor({ role: "lead", access: "" }).slice(0, 4).map((q) => q[1]), ["New task", "My Day", "Add client", "New lead"]);
  assert.deepEqual(quickFor({ role: "member", access: "" }).map((q) => q[1]), ["My Day", "Notifications", "Account"]);
});

test("the menu never shows an owner page to anyone else", () => {
  const ownerOnly = ["/services", "/helper", "/emails", "/pay", "/offers", "/team#add"];
  for (const role of GIVEN) {
    const u = { role, access: accessFor(role, features) }; // every switch on
    for (const href of [...links(u), ...quickFor(u).map((q) => q[0])]) assert.ok(!ownerOnly.includes(href), `${role} ${href}`);
  }
  assert.deepEqual(links({ role: "designer", access: "" }), ["/my-day", "/my-pay", "/clients"]);
  assert.equal(seesDashboard({ role: "developer", access: "" }), false);
  assert.equal(seesDashboard({ role: "sales", access: "" }), true);
});

test("a job title gives a sensible first role, and never Manager", () => {
  for (const [job, role] of [
    ["Video Editor", "editor"], ["Reels editor", "editor"], ["Graphic Designer", "designer"], ["Brand designer", "designer"], ["Web Developer", "developer"], ["Web Designer", "developer"],
    ["Social Media Manager", "social"], ["Meta Ads specialist", "social"], ["Digital Marketing Intern", "social"], ["Sales Executive", "sales"], ["Business Development Executive", "sales"],
    ["Manager", "member"], ["Operations Head", "member"], ["Admin", "member"], ["", "member"], [undefined, "member"],
  ]) assert.equal(guessRole(job), role, job);
  assert.equal(roleName("lead"), "Manager");
  assert.equal(roleName("nonsense"), "Team member");
});

test("only normal web addresses become a link", () => {
  assert.equal(readLink("https://drive.google.com/a?b=c"), "https://drive.google.com/a?b=c");
  assert.equal(readLink(" instagram.com/yenoh "), "https://instagram.com/yenoh");
  for (const bad of ["", "logo", "javascript:alert(1)", "JavaScript:alert(1)//x.com", "data:text/html,<b>x</b>", "ftp://x.com/a", "mailto:a@b.com", "https://user:pass@x.com", "two words.com", "file:///c:/x", "x".repeat(3000) + ".com", null])
    assert.equal(readLink(bad), "", String(bad).slice(0, 40));
});

/* ---------------- Nothing is left open ---------------- */

const src = path.resolve(import.meta.dirname, "../src");
const files = fs.readdirSync(src, { recursive: true }).map((f) => path.join(src, f)).filter((f) => f.endsWith(".js"));
const read = (f) => fs.readFileSync(f, "utf8");
const name = (f) => path.relative(src, f).replaceAll("\\", "/");

test("every feature name used in the code exists", () => {
  let n = 0;
  for (const f of files)
    for (const [, feature] of read(f).matchAll(/(?:requireCan\(|peopleWho\(|\bcan\([\w.]+, |\bmay\()"(\w+)"/g)) {
      assert.ok(Object.hasOwn(FEATURES, feature), `${name(f)}: ${feature}`);
      n++;
    }
  assert.ok(n > 60, `only ${n} found`);
});

test("every page inside Desk checks who is asking", () => {
  const pages = files.filter((f) => name(f).startsWith("app/(app)/") && f.endsWith("page.js"));
  assert.ok(pages.length > 30);
  for (const f of pages) assert.match(read(f), /await require(User|Can|Owner|Papers|Documents)\(|<PaperPage /, name(f));
});

test("every button action checks who is asking", () => {
  // These work without a login: logging in, a new password, the first owner, and a client answering a paper by its link.
  const open = ["setupOwner", "login", "logout", "askResetLink", "chooseNewPassword"];
  const helpers = /await (require(User|Can|Owner|Papers|Documents)|mine|ownTask|taskToChange|withLeads|recordAttendance|sessionUser|currentUser)\(/;
  let n = 0;
  for (const f of files.filter((f) => /^\s*"use server"/.test(read(f)) && !name(f).startsWith("app/p/"))) {
    const parts = read(f).split(/^export async function /m).slice(1);
    for (const p of parts) {
      const fn = p.match(/^\w+/)[0];
      n++;
      if (!open.includes(fn)) assert.match(p, helpers, `${name(f)}: ${fn}`);
    }
  }
  assert.ok(n > 60, `only ${n} found`);
});
