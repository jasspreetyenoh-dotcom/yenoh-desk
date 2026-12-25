// The lead finder: searches businesses on Google Maps and turns the good ones into leads.
//
// Google's rules shape how this works (Google Maps Platform terms 3.2.3, Places policies):
//  - Names, phones, addresses and websites from Google may be shown, but never saved.
//    Only the place ID may be kept, and used to ask Google again when someone opens the lead.
//  - So a new lead gets its name, phone and email from the business's OWN website (see site.js),
//    or from whoever speaks to them.
//  - Results stay in Google's order with nothing taken out, and "Google Maps" is shown next to them.
//
// Google charges after a free amount each month, so Desk stops by itself before that (see spend()).
import { all, get, run, transaction } from "./db";
import { phoneDigits, sameContact, linkMail } from "./leads";
import { readSite, siteKind } from "./site";
import { today, addDays } from "./time";

const API = () => (process.env.GOOGLE_PLACES_BASE || "https://places.googleapis.com").replace(/\/$/, "");
export const finderReady = () => Boolean(process.env.GOOGLE_PLACES_KEY);

// Google gives at least 1,000 free searches and 1,000 free look-ups a month for these details.
export const monthlyLimit = () => {
  const n = Number(process.env.FINDER_MONTHLY_LIMIT || 900);
  return Number.isInteger(n) && n >= 0 ? n : 900;
};
// Google counts its months in Pacific time.
const month = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);

// Counts one paid request before it is made. False when this month's limit is used up.
async function spend(kind) {
  const limit = monthlyLimit();
  if (limit === 0) return false;
  const r = await run(
    `INSERT INTO finder_usage(month, kind, count) VALUES(?,?,1)
     ON CONFLICT(month, kind) DO UPDATE SET count = count + 1 WHERE count < ?`,
    month(), kind, limit
  );
  return r.changes > 0;
}
// Google does not charge for a request it refuses, so that one is not counted.
const giveBack = (kind) => run("UPDATE finder_usage SET count = count - 1 WHERE month = ? AND kind = ? AND count > 0", month(), kind);

export const searchesLeft = async () =>
  Math.max(0, monthlyLimit() - ((await get("SELECT count FROM finder_usage WHERE month = ? AND kind = 'search'", month()))?.count ?? 0));

const FIELDS = [
  "id", "displayName", "formattedAddress", "googleMapsUri", "primaryTypeDisplayName", "businessStatus",
  "nationalPhoneNumber", "internationalPhoneNumber", "websiteUri", "rating", "userRatingCount",
];

async function google(kind, path, fields, body) {
  try {
    const res = await fetch(API() + path, {
      method: body ? "POST" : "GET",
      headers: {
        "X-Goog-Api-Key": process.env.GOOGLE_PLACES_KEY,
        "X-Goog-FieldMask": fields,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data) return { ok: true, data };
    console.error("Google Places:", res.status, data?.error?.status ?? "", String(data?.error?.message ?? "").slice(0, 300));
    const message = String(data?.error?.message ?? "");
    if (res.status >= 400 && res.status < 500) await giveBack(kind);
    if (res.status === 429) return { ok: false, error: "Google's limit is reached for now. Try again tomorrow." };
    if ([401, 403].includes(res.status) || /api key/i.test(message)) {
      return { ok: false, error: "Google refused the key. Check that the key is right, that Places API (New) is turned on, and that billing is set up." };
    }
    if (res.status === 404) return { ok: false, gone: true, error: "Google no longer has this business." };
    return { ok: false, error: "Google could not do this search. Try other words." };
  } catch (e) {
    console.error("Google Places:", e.message);
    return { ok: false, error: "Google did not answer. Try again in a minute." };
  }
}

const web = (v) => (/^https?:\/\//i.test(v ?? "") ? String(v).slice(0, 2000) : "");
const shape = (p) => ({
  id: String(p.id),
  name: p.displayName?.text ?? "(no name)",
  type: p.primaryTypeDisplayName?.text ?? "",
  address: p.formattedAddress ?? "",
  maps: web(p.googleMapsUri),
  phone: p.nationalPhoneNumber ?? p.internationalPhoneNumber ?? "",
  digits: phoneDigits(p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? ""),
  website: web(p.websiteUri),
  site: siteKind(web(p.websiteUri)),
  rating: Number(p.rating) || 0,
  ratings: Number(p.userRatingCount) || 0,
  closed: p.businessStatus === "CLOSED_PERMANENTLY" ? "Closed for good" : p.businessStatus === "CLOSED_TEMPORARILY" ? "Closed for now" : "",
});

const LIMIT_USED = "This month's free searches are used up. They start again next month.";

// One page of up to 20 businesses. Google gives 60 at most for one search.
export async function searchPlaces({ what, where, pageToken }) {
  if (!(await spend("search"))) return { error: LIMIT_USED };
  const r = await google("search", "/v1/places:searchText", [...FIELDS.map((f) => `places.${f}`), "nextPageToken"].join(","), {
    textQuery: `${what} in ${where}`,
    languageCode: "en",
    regionCode: "IN",
    pageSize: 20,
    ...(pageToken ? { pageToken } : {}),
  });
  if (!r.ok) return { error: r.error };
  const places = (r.data.places ?? []).filter((p) => p.id).map(shape);
  return { places: await markKnown(places), next: r.data.nextPageToken ?? "" };
}

// Shows which ones are leads already, or were marked "Not a fit" before.
async function markKnown(places) {
  if (places.length === 0) return places;
  const [seen, phones] = await Promise.all([
    all(`SELECT place_id, lead_id FROM finder_places WHERE place_id IN (${places.map(() => "?").join(",")})`, ...places.map((p) => p.id)),
    all("SELECT id, phone FROM leads WHERE phone != ''"),
  ]);
  const byPlace = new Map(seen.map((s) => [s.place_id, s]));
  const byPhone = new Map(phones.map((l) => [phoneDigits(l.phone), l.id]));
  return places.map((p) => {
    const s = byPlace.get(p.id);
    const leadId = s?.lead_id ?? (p.digits ? byPhone.get(p.digits) : null) ?? null;
    return { ...p, leadId, skipped: Boolean(s && !s.lead_id) };
  });
}

export const isPlaceId = (v) => /^[\w-]{10,400}$/.test(String(v ?? ""));

// Makes a lead. Everything saved here comes from the search words, or from the business's own website.
export async function addPlace({ placeId, what, where, website, user }) {
  const before = await get("SELECT lead_id FROM finder_places WHERE place_id = ?", placeId);
  if (before?.lead_id) return { leadId: before.lead_id, existing: true };

  const site = await readSite(website);
  const same = site && (site.phone || site.email) ? await sameContact({ id: 0, phone: site.phone, email: site.email }) : [];
  const search = `${what} in ${where}`;
  const got = site && ["name", "phone", "email"].filter((k) => site[k]);
  const now = Date.now();

  return transaction(async (tx) => {
    // Checked again inside, so two clicks cannot make two leads.
    const again = await tx.get("SELECT lead_id FROM finder_places WHERE place_id = ?", placeId);
    if (again?.lead_id) return { leadId: again.lead_id, existing: true };
    let id = same[0]?.id;
    if (!id) {
      const r = await tx.run(
        `INSERT INTO leads(name, phone, email, city, source, assigned_to, follow_up, created_by, created_at, updated_at)
         VALUES(?,?,?,?,'Lead finder',?,?,?,?,?)`,
        site?.name ?? search, site?.phone ?? "", site?.email ?? "", where, user.id, addDays(today(), 1), user.id, now, now
      );
      id = r.id;
      // No name of their own yet, so the search words and a number stand in until someone writes it.
      if (!site) await tx.run("UPDATE leads SET name = ? WHERE id = ?", `${search} #${id}`, id);
      const from = got ? `\nTheir ${got.join(", ").replace(/, ([^,]*)$/, " and $1")} came from their own website. Check before you use ${got.length > 1 ? "them" : "it"}.` : "";
      await tx.run(
        "INSERT INTO lead_events(lead_id, user_id, kind, body, at) VALUES(?,?,'created',?,?)",
        id, user.id, `Found with the lead finder: ${search}${from}`, now
      );
      await linkMail(tx, id, site?.email);
    }
    await tx.run(
      `INSERT INTO finder_places(place_id, lead_id, search, user_id, at) VALUES(?,?,?,?,?)
       ON CONFLICT(place_id) DO UPDATE SET lead_id = excluded.lead_id, search = excluded.search, user_id = excluded.user_id, at = excluded.at`,
      placeId, id, search, user.id, now
    );
    return { leadId: id, existing: Boolean(same[0]), read: got ?? [] };
  });
}

// "Not a fit": remembered, so nobody checks the same business twice. Can be undone.
export async function skipPlace(placeId, skip, search, userId) {
  if (skip) {
    await run(
      "INSERT INTO finder_places(place_id, search, user_id, at) VALUES(?,?,?,?) ON CONFLICT(place_id) DO NOTHING",
      placeId, search, userId, Date.now()
    );
  } else await run("DELETE FROM finder_places WHERE place_id = ? AND lead_id IS NULL", placeId);
}

export const leadPlace = (leadId) => get("SELECT place_id FROM finder_places WHERE lead_id = ? ORDER BY at LIMIT 1", leadId);

// Asks Google again for one business, to show on its lead. Nothing is saved.
export async function placeNow(placeId) {
  if (!(await spend("details"))) return { error: "This month's free look-ups are used up." };
  const r = await google("details", `/v1/places/${encodeURIComponent(placeId)}?languageCode=en&regionCode=IN`, FIELDS.join(","));
  return r.ok ? { place: shape(r.data) } : { error: r.error };
}
