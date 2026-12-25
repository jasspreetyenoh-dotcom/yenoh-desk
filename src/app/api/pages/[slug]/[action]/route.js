// Public API used by the viewer on pages.yenoh.in. No Desk login: anyone with a sample link
// calls it, so it only ever returns what that link's visitor is allowed to see.
//
//   POST /api/pages/<slug>/open     -> may this link open? (records the visit)
//   POST /api/pages/<slug>/unlock   -> check the PIN
//   POST /api/pages/<slug>/comment  -> save a feedback note (needs the pass from open/unlock)
//   POST /api/pages/<slug>/approve  -> the client approves the design (needs the pass)
import { NextResponse, after } from "next/server";
import { get, run } from "@/lib/db";
import { verifyPassword } from "@/lib/auth";
import { notify, peopleWho } from "@/lib/notify";
import { autoEmail } from "@/lib/emails";
import { today } from "@/lib/time";
import {
  sampleBySlug, sampleState, makePass, openComments, corsHeaders, passIsValid, YENOH_WHATSAPP, DEVICES,
} from "@/lib/samples";

const FAIL_WINDOW = 15 * 60 * 1000;
const MAX_FAILS = 10;
const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);

export function OPTIONS(request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request, { params }) {
  const headers = corsHeaders(request);
  const reply = (data, status = 200) => NextResponse.json(data, { status, headers });
  const { slug, action } = await params;

  let body = {};
  try {
    body = await request.json();
  } catch {}
  const visitor = clean(body.visitor, 64);
  const device = DEVICES.includes(body.device) ? body.device : "";

  const s = await sampleBySlug(String(slug));
  const state = sampleState(s);
  const info = { title: s?.title || "", whatsapp: YENOH_WHATSAPP() };
  if (state === "missing") return reply({ state, whatsapp: info.whatsapp }, 404);
  if (state === "off" || state === "expired") return reply({ state, ...info });

  // What the viewer needs once the sample may be shown.
  const opened = async () => {
    await recordVisit(s, visitor, device, request);
    return reply({
      state: "ok",
      ...info,
      token: makePass(s),
      comments: await openComments(s.id),
      approved: s.approved_at ? { name: s.approved_name, at: s.approved_at } : null,
    });
  };

  if (action === "open") {
    if (state === "pin") return reply({ state, ...info });
    return opened();
  }

  if (action === "unlock") {
    if (state !== "pin") return opened();
    const f = await get("SELECT count, last FROM sample_unlock_fails WHERE sample_id = ?", s.id);
    const fails = f && Date.now() - f.last < FAIL_WINDOW ? Number(f.count) : 0;
    if (fails >= MAX_FAILS) return reply({ state: "pin", ...info, error: "too-many" }, 429);
    if (!verifyPassword(clean(body.pin, 20), s.pin_hash)) {
      await run(
        `INSERT INTO sample_unlock_fails(sample_id, count, last) VALUES(?,?,?)
         ON CONFLICT(sample_id) DO UPDATE SET count = excluded.count, last = excluded.last`,
        s.id, fails + 1, Date.now()
      );
      return reply({ state: "pin", ...info, error: "wrong" }, 401);
    }
    await run("DELETE FROM sample_unlock_fails WHERE sample_id = ?", s.id);
    return opened();
  }

  // Notes and approvals need the pass the viewer got from open/unlock.
  if (!passIsValid(body.token, s.slug)) return reply({ state: "expired-pass", error: "Please reload the page and try again." }, 401);

  if (action === "comment") {
    const name = clean(body.name, 80);
    const text = clean(body.body, 2000);
    if (!name || !text) return reply({ error: "Please write your name and a note." }, 400);
    const page = clean(body.page, 300).startsWith("/") ? clean(body.page, 300) : "/";
    const spot = Number.isFinite(body.x) && Number.isFinite(body.y);
    const x = spot ? Math.min(100, Math.max(0, Number(body.x))) : null;
    const y = spot ? Math.min(200000, Math.max(0, Math.round(Number(body.y)))) : null;
    const today = await get("SELECT COUNT(*) AS n FROM sample_comments WHERE sample_id = ? AND at > ?", s.id, Date.now() - 864e5);
    if (Number(today.n) >= 300) return reply({ error: "Too many notes today. Please message Yenoh on WhatsApp." }, 429);
    await run(
      "INSERT INTO sample_comments(sample_id, page, x, y, view, name, body, visitor, at) VALUES(?,?,?,?,?,?,?,?,?)",
      s.id, page, x, y, DEVICES.includes(body.view) ? body.view : "", name, text, visitor, Date.now()
    );
    await notify(await peopleWho("samples"), {
      kind: "sample",
      title: `New feedback on ${s.title || s.slug}`,
      body: `${name}: ${text.length > 160 ? text.slice(0, 157) + "…" : text}`,
      link: `/samples/${s.id}`,
    });
    return reply({ ok: true, comments: await openComments(s.id) });
  }

  if (action === "approve") {
    const name = clean(body.name, 80);
    if (!name) return reply({ error: "Please write your name." }, 400);
    if (!s.approved_at) {
      const at = Date.now();
      await run(
        "UPDATE samples SET approved_at = ?, approved_name = ?, approved_note = ? WHERE id = ? AND approved_at IS NULL",
        at, name, clean(body.note, 1000), s.id
      );
      await notify(await peopleWho("samples"), {
        kind: "sample",
        title: `${s.title || s.slug} was approved`,
        body: `${name} approved the website sample.${body.note ? `\n"${clean(body.note, 300)}"` : ""}`,
        link: `/samples/${s.id}`,
      });
      // A receipt for the client, if the owner switched it on: to the client's address, or where the sample was last emailed.
      const to =
        (s.client_id && (await get("SELECT email FROM clients WHERE id = ?", s.client_id))?.email) ||
        (await get("SELECT to_email FROM email_log WHERE about = ? AND kind = 'sample-link' AND status = 'sent' ORDER BY id DESC LIMIT 1", `sample:${s.id}`))?.to_email;
      if (to) after(() => autoEmail("client-approved", { to, ref: `approved:${s.id}:${at}`, about: `sample:${s.id}`, title: s.title || s.slug, day: today() }));
    }
    const now = await get("SELECT approved_at, approved_name FROM samples WHERE id = ?", s.id);
    return reply({ ok: true, approved: { name: now.approved_name, at: now.approved_at } });
  }

  return reply({ error: "Unknown action" }, 404);
}

// One row per visit. Everyone who works with samples is told the first time a sample is ever opened.
async function recordVisit(s, visitor, device, request) {
  const country = clean(request.headers.get("x-vercel-ip-country"), 2);
  // A refresh within 10 minutes by the same browser is the same visit.
  if (visitor) {
    const recent = await get(
      "SELECT id FROM sample_views WHERE sample_id = ? AND visitor = ? AND at > ? LIMIT 1",
      s.id, visitor, Date.now() - 10 * 60e3
    );
    if (recent) return;
  }
  const first = !(await get("SELECT id FROM sample_views WHERE sample_id = ? LIMIT 1", s.id));
  await run("INSERT INTO sample_views(sample_id, visitor, device, country, at) VALUES(?,?,?,?,?)", s.id, visitor, device, country, Date.now());
  if (first) {
    await notify(await peopleWho("samples"), {
      kind: "sample",
      title: `${s.title || s.slug} was opened`,
      body: `Someone opened the website sample for the first time${device ? ` on a ${device}` : ""}.`,
      link: `/samples/${s.id}`,
    });
  }
}
