// "Make jobs from this": Desk's own reader, and what goes to and comes back from Google's.
import test from "node:test";
import assert from "node:assert/strict";
import { cleanMessage, dayIn, readMessage, readWorkReply, workInstructions, WORK_REPLY } from "../src/lib/workRules.js";
import { readyPlan } from "../src/lib/jobRules.js";
import { hider } from "../src/lib/helperRules.js";

const services = ["Social Media – Content", "Social Media – PR Management", "Video Production & Reels", "Website Design & Development", "Meta Ads", "Google Ads & SEO", "Graphic Design", "Brand Identity", "Web Apps & Software"]
  .map((name, i) => ({ id: i + 1, name, plan: readyPlan(name) }));
const clients = [{ id: 1, name: "Iron Gym" }, { id: 2, name: "Sharma Sweets" }, { id: 3, name: "Little Stars School" }];
const T = "2026-12-26"; // a Saturday
const read = (m) => readMessage(cleanMessage(m), { clients, services }, T);
const short = (m) => read(m).map((j) => [j.title, j.client, j.service, j.due]);

test("a real message, half Hindi, becomes three jobs", () => {
  const jobs = read("Hi, New Year offer ka ek reel chahiye 1 jan tak, 50% off on yearly plan\nAur 2 posts bhi same offer ke\nWebsite pe class timing galat hai, morning 5 se 11 kar do\nIron Gym");
  assert.deepEqual(jobs.map((j) => [j.title, j.client, j.service, j.due, j.small]), [
    ["New Year offer reel, 50% off on yearly plan", 1, 3, "2027-01-01", false],
    ["2 posts same offer", 1, 1, "2027-01-01", false],
    ["Website pe class timing galat, morning 5 se 11", 1, 4, "2027-01-01", true],
  ]);
  assert.deepEqual(jobs[0].got, ["Offer text"]);
  assert.match(jobs[0].quote, /New Year offer ka ek reel chahiye 1 jan tak/);
});

test("short lines someone types", () => {
  assert.deepEqual(short("2 posts for Sharma Sweets by Friday"), [["2 posts", 2, 1, "2027-01-01"]]);
  assert.deepEqual(short("5 posts, a reel and a landing page for Iron Gym next week").map((x) => x.slice(1)), [[1, 1, "2027-01-02"], [1, 3, "2027-01-02"], [1, 4, "2027-01-02"]]);
  assert.deepEqual(read("Little stars school admission open reel and 3 posts, urgent").map((j) => [j.priority, j.due]), [[2, ""], [2, ""]]);
  assert.deepEqual(short("Call the printer tomorrow"), [["Call the printer", 0, 0, "2026-12-27"]]);
  assert.deepEqual(read("hi good morning"), []);
  assert.deepEqual(read("   "), []);
});

test("a message copied from WhatsApp: the times and names go, a wish stays with its job", () => {
  const copied = "[26/12/26, 10:21 am] Raj: Hi bro\n[26/12/26, 10:22 am] Raj: We need a poster for Republic day offer, 20% off\n[26/12/26, 10:23 am] Raj: logo should be big. By 20 january please";
  assert.equal(cleanMessage(copied), "Hi bro\nWe need a poster for Republic day offer, 20% off\nlogo should be big. By 20 january please");
  assert.equal(cleanMessage("26/12/2026, 10:21 - Raj Sharma: Hello\n26/12/2026, 10:22 - Raj Sharma: 2 posts"), "Hello\n2 posts");
  assert.equal(cleanMessage("Timing: 5 to 11"), "Timing: 5 to 11");
  const jobs = read(copied);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].due, "2027-01-20");
  assert.match(jobs[0].quote, /logo should be big/);
});

test("days in words", () => {
  const day = (t) => dayIn(t, T);
  assert.deepEqual(["kal tak", "parso", "aaj", "in 3 days", "teen din me", "by monday", "saturday", "somvaar tak", "5 jan", "Jan 5th", "on 05/01", "5/1/27", "month end", "15 august"].map(day),
    ["2026-12-27", "2026-12-28", T, "2026-12-29", "2026-12-29", "2026-12-28", "2027-01-02", "2026-12-28", "2027-01-05", "2027-01-05", "2027-01-05", "2027-01-05", "2026-12-31", ""]);
  assert.deepEqual(["50% off", "morning 5 se 11", "10:30 am", "2 posts", "31 feb", "sunny day", "monthly plan", "Call 98765 43210"].map(day), Array(8).fill(""));
  assert.equal(dayIn("next week friday", "2026-12-28"), "2027-01-08");
  assert.equal(dayIn("friday", "2026-12-28"), "2027-01-01");
});

test("a long or strange message does not hang or break it", () => {
  const t = Date.now();
  for (const m of ["reel ".repeat(600), "a".repeat(3000), "1 ".repeat(1500), "kal ".repeat(700), "[".repeat(2000), "\n".repeat(2000), "and 2 ".repeat(500), "💥".repeat(900)]) {
    const jobs = read(m);
    assert.ok(jobs.length <= 10);
    for (const j of jobs) assert.ok(j.title.length <= 100);
  }
  assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
});

test("Google gets no names or numbers, and is told what each service needs", () => {
  const told = workInstructions(services, T);
  for (const c of clients) assert.ok(!told.includes(c.name));
  assert.match(told, /3: Video Production & Reels \(needs: Offer text; Music choice; Place and time to shoot\)/);
  const { hide, back } = hider({ clients, people: [{ id: 4, name: "Asha" }] });
  const out = hide("Reel for Sharma Sweets, call 98765 43210, Asha can do it");
  assert.ok(!/Sharma|98765|Asha/.test(out), out);
  assert.match(back(out), /Sharma Sweets, call 98765 43210, Asha/);
});

test("Google's answer is checked: wrong numbers, dates and extra things fall out", () => {
  const job = { title: "new year reel for [CLIENT2]", details: "50% off", client: 2, service: 3, person: 4, due: "2027-01-01", priority: 2, small: false, got: ["offer text", "My password"], quote: "reel chahiye [PHONE1]" };
  const lists = { clients, services, people: [{ id: 4, name: "Asha" }] }, back = (t) => t.replace("[CLIENT2]", "Sharma Sweets").replace("[PHONE1]", "98765 43210");
  const [j] = readWorkReply(JSON.stringify({ jobs: [job] }), lists, back);
  assert.deepEqual(j, { title: "New year reel for Sharma Sweets", details: "50% off", client: 2, service: 3, person: 4, due: "2027-01-01", priority: 2, small: false, got: ["Offer text"], quote: "reel chahiye 98765 43210" });
  const [bad] = readWorkReply(JSON.stringify({ jobs: [{ ...job, client: 99, service: "3", person: -1, due: "2026-02-31", priority: 9, small: "yes", got: "all", quote: 5 }] }), lists);
  assert.deepEqual([bad.client, bad.service, bad.person, bad.due, bad.priority, bad.small, bad.got, bad.quote], [0, 0, 0, "", 0, false, [], "5"]);
  assert.equal(readWorkReply("{", lists), null);
  assert.equal(readWorkReply('{"jobs":"x"}', lists), null);
  assert.deepEqual(readWorkReply('{"jobs":[{"title":""},null,5]}', lists), []);
  assert.equal(readWorkReply(JSON.stringify({ jobs: Array(30).fill(job) }), lists).length, 10);
  assert.deepEqual(WORK_REPLY.required, ["jobs"]);
});
