// Website samples on pages.yenoh.in.
//
// The sample files live in the yenoh-pages GitHub repo and are published by Vercel.
// Desk decides who may open each one (on/off, PIN, expiry date) and records what clients
// did there: when they opened it, the notes they pinned, and whether they approved it.
//
// When Desk says a link may be opened, it gives the viewer a pass signed with PAGES_SECRET
// (the same secret is set on the pages project). The pages site checks that pass before it
// sends any of the sample's files.
import crypto from "node:crypto";
import { all, get, run } from "./db";
import { today } from "./time";

const DEV_SECRET = "dev-only-secret-change-me"; // same fallback as yenoh-pages/middleware.js
const PASS_HOURS = 2;

export const PAGES_URL = () =>
  (process.env.PAGES_URL || (process.env.VERCEL ? "https://pages.yenoh.in" : "http://localhost:4300")).replace(/\/$/, "");
export const sampleLink = (slug) => `${PAGES_URL()}/${slug}`;
export const YENOH_WHATSAPP = () => (process.env.YENOH_WHATSAPP || "917986704293").replace(/\D/g, "");

function secret() {
  if (process.env.PAGES_SECRET) return process.env.PAGES_SECRET;
  return process.env.VERCEL ? "" : DEV_SECRET;
}

// The last moment of a day in India time, so "expires 25 Dec" still works all of 25 Dec.
const endOfDay = (date) => Date.parse(`${date}T23:59:59+05:30`);

export function sampleState(s) {
  if (!s || s.archived) return "missing";
  if (!s.on_pages) return "missing";
  if (!s.active) return "off";
  if (s.expires_on && s.expires_on < today()) return "expired";
  if (s.pin_hash) return "pin";
  return "ok";
}

export function makePass(s) {
  const key = secret();
  if (!key) throw new Error("PAGES_SECRET is not set. Add it in the Vercel settings of both Desk and pages.");
  let until = Date.now() + PASS_HOURS * 3600e3;
  if (s.expires_on) until = Math.min(until, endOfDay(s.expires_on));
  const body = `${s.slug}.${Math.floor(until / 1000)}`;
  return body + "." + crypto.createHmac("sha256", key).update(body).digest("base64url");
}

/* ---------------- The list of samples on pages.yenoh.in ---------------- */

let cached = { at: 0, data: null };

// Reads samples.json from the pages site (it is only given out with the secret).
export async function fetchPagesList({ fresh = false } = {}) {
  if (!fresh && cached.data && Date.now() - cached.at < 60e3) return cached.data;
  const key = secret();
  if (!key) return { ok: false, error: "PAGES_SECRET is not set in Desk's Vercel settings.", samples: [] };
  try {
    const res = await fetch(`${PAGES_URL()}/samples.json`, {
      headers: { "x-pages-secret": key },
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      return { ok: false, error: `pages.yenoh.in answered ${res.status}. Check that PAGES_SECRET is the same in both Vercel projects.`, samples: [] };
    }
    const json = await res.json();
    const data = { ok: true, built: json.built, samples: Array.isArray(json.samples) ? json.samples : [] };
    cached = { at: Date.now(), data };
    return data;
  } catch (e) {
    return { ok: false, error: `Could not reach ${PAGES_URL()} (${e.name === "TimeoutError" ? "timed out" : e.message}).`, samples: [] };
  }
}

// Adds samples that are new on pages.yenoh.in, and notes the ones that were taken off it.
// Returns the pages list so the Samples page can show sizes and dates.
export async function syncSamples() {
  const list = await fetchPagesList({ fresh: true });
  if (!list.ok) return list;
  const known = new Map((await all("SELECT id, slug, on_pages FROM samples")).map((r) => [r.slug, r]));
  const there = new Set();
  for (const p of list.samples) {
    if (!/^[a-z0-9-]{1,80}$/.test(p.slug)) continue;
    there.add(p.slug);
    const row = known.get(p.slug);
    if (!row) {
      await run("INSERT OR IGNORE INTO samples(slug, title, created_at) VALUES(?,?,?)", p.slug, String(p.title || p.slug).slice(0, 120), Date.now());
    } else if (!row.on_pages) {
      await run("UPDATE samples SET on_pages = 1 WHERE id = ?", row.id);
    }
  }
  for (const row of known.values()) {
    if (row.on_pages && !there.has(row.slug)) await run("UPDATE samples SET on_pages = 0 WHERE id = ?", row.id);
  }
  return list;
}

// Finds a sample by its link name. A sample pushed to pages but not yet seen by Desk is
// added on its first visit, so a new link works the moment Vercel has published it.
export async function sampleBySlug(slug) {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  let s = await get("SELECT * FROM samples WHERE slug = ?", slug);
  if (s) return s;
  const list = await fetchPagesList();
  const p = list.samples.find((x) => x.slug === slug);
  if (!p) return null;
  await run("INSERT OR IGNORE INTO samples(slug, title, created_at) VALUES(?,?,?)", slug, String(p.title || slug).slice(0, 120), Date.now());
  return get("SELECT * FROM samples WHERE slug = ?", slug);
}

export const openComments = (sampleId) =>
  all(
    "SELECT id, page, x, y, view, name, body, at FROM sample_comments WHERE sample_id = ? AND resolved = 0 ORDER BY id",
    sampleId
  );

/* ---------------- Talking to the viewer on pages.yenoh.in ---------------- */

function allowedOrigin(origin) {
  if (!origin) return "";
  if (origin === new URL(PAGES_URL()).origin) return origin;
  if (!process.env.VERCEL && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return "";
}

export function corsHeaders(request) {
  const origin = allowedOrigin(request.headers.get("origin"));
  return {
    ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
  };
}

// Checks a pass the viewer sends back (for notes and approvals).
export function passIsValid(pass, slug) {
  const key = secret();
  const parts = String(pass || "").split(".");
  if (!key || parts.length !== 3 || parts[0] !== slug) return false;
  if (!(Number(parts[1]) * 1000 > Date.now())) return false;
  const good = Buffer.from(crypto.createHmac("sha256", key).update(`${parts[0]}.${parts[1]}`).digest("base64url"));
  const got = Buffer.from(parts[2]);
  return good.length === got.length && crypto.timingSafeEqual(good, got);
}

export const DEVICES = ["desktop", "tablet", "phone"];
