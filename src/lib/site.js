// Reads a business's own website and takes the name, phone and email it shows there.
//
// The address comes from outside, so it is treated as unsafe: only normal web ports, only public
// internet addresses (checked again at the moment of connecting, and after every redirect),
// a small size limit and a short time limit. Nothing on the page is ever run.
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import * as cheerio from "cheerio";
import { phoneDigits } from "./phone";

const MAX_BYTES = 1.5e6;
const TIME_LIMIT = 9000; // for the whole visit

// Only for testing on a computer with a pretend website. Never works in the live build.
const localAllowed = () => process.env.NODE_ENV !== "production" && process.env.FINDER_ALLOW_LOCAL === "1";

const blocked = new net.BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]]) blocked.addSubnet(ip, bits, "ipv6");
const publicV6 = new net.BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(ip) {
  if (net.isIPv4(ip)) return !blocked.check(ip, "ipv4");
  return net.isIPv6(ip) && publicV6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");
}

function safeLookup(host, options, done) {
  dns.lookup(host, { ...options, all: true }, (err, list) => {
    if (err) return done(err);
    const good = localAllowed() ? list : list.filter((a) => isPublicAddress(a.address));
    if (good.length === 0) return done(new Error("Not a public address"));
    return options.all ? done(null, good) : done(null, good[0].address, good[0].family);
  });
}

function checkUrl(value, base) {
  const url = new URL(value, base);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Not a web address");
  if (localAllowed()) return url;
  if (url.port && !["80", "443"].includes(url.port)) throw new Error("Unusual port");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicAddress(host)) throw new Error("Not a public address");
  return url;
}

function request(url, signal) {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).request(
      url,
      {
        agent: false,
        lookup: safeLookup,
        signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; ContactReader/1.0)",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en",
          "Accept-Encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        const chunks = [];
        let size = 0;
        const finish = () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
        if (res.statusCode >= 300 && res.statusCode < 400) {
          finish();
          res.destroy();
          return;
        }
        res.on("data", (c) => {
          size += c.length;
          if (size > MAX_BYTES) {
            res.destroy();
            reject(new Error("Page is too big"));
          } else chunks.push(c);
        });
        res.on("end", finish);
        res.on("error", reject);
      }
    );
    req.on("error", reject);
    req.end();
  });
}

function toText({ headers, body }) {
  const limit = { maxOutputLength: MAX_BYTES * 3 };
  const how = String(headers["content-encoding"] ?? "").toLowerCase();
  const raw =
    how === "gzip" || how === "x-gzip" ? zlib.gunzipSync(body, limit)
    : how === "br" ? zlib.brotliDecompressSync(body, limit)
    : how === "deflate" ? zlib.inflateSync(body, limit)
    : body;
  const named = /charset=["']?([\w-]+)/i;
  const charset = (String(headers["content-type"] ?? "").match(named) ?? raw.subarray(0, 2048).toString("latin1").match(named))?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(raw);
  } catch {
    return raw.toString("utf8");
  }
}

async function getPage(address, signal) {
  let url = checkUrl(address);
  for (let hop = 0; hop < 5; hop++) {
    const res = await request(url, signal);
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      url = checkUrl(res.headers.location, url);
      if (siteKind(url.href) !== "own") throw new Error("Leads to a social page");
      continue;
    }
    if (res.status !== 200 || !/html/i.test(res.headers["content-type"] ?? "")) throw new Error(`No page (${res.status})`);
    return { url, html: toText(res) };
  }
  throw new Error("Too many redirects");
}

/* ---------------- What kind of website is it? ---------------- */

// Pages on these are not the business's own website, so a business that only has one of them
// still needs a website, and there is nothing of theirs to read there.
const SHARED = [
  "facebook.com", "fb.com", "fb.me", "instagram.com", "threads.net", "twitter.com", "x.com", "linkedin.com", "youtube.com", "youtu.be",
  "whatsapp.com", "wa.me", "t.me", "linktr.ee", "bit.ly", "google.com", "goo.gl", "g.page", "business.site", "justdial.com", "jsdl.in",
  "indiamart.com", "sulekha.com", "tradeindia.com", "practo.com", "zomato.com", "swiggy.com", "magicpin.in", "booking.com", "makemytrip.com",
  "goibibo.com", "oyorooms.com", "agoda.com", "tripadvisor.com", "tripadvisor.in", "airbnb.com", "airbnb.co.in", "amazon.in", "flipkart.com",
];

export function siteKind(value) {
  if (!value) return "none";
  try {
    const host = new URL(value).hostname.toLowerCase().replace(/^www\./, "");
    return SHARED.some((d) => host === d || host.endsWith("." + d)) ? "social" : "own";
  } catch {
    return "none";
  }
}

/* ---------------- Finding the name, phone and email ---------------- */

const line = (v, max) => String(typeof v === "string" ? v : "").replace(/[\u0000-\u001F\u200B-\u200F\u202A-\u202E]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

function goodPhone(value) {
  const text = line(value, 60).replace(/^tel:/i, "").replace(/[^\d+()\s-]/g, "").trim();
  const digits = phoneDigits(text);
  if (digits.length < 10 || digits.length > 13 || /(\d)\1{7}/.test(digits) || digits.includes("123456789")) return "";
  return text.slice(0, 40);
}

const EMAIL = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9][a-z0-9.-]{0,190}\.[a-z]{2,24}/gi;
function goodEmail(value) {
  const email = line(value, 254).toLowerCase();
  if (email.match(EMAIL)?.[0] !== email) return "";
  if (/\.(png|jpe?g|gif|webp|svg|avif|css|js)$/.test(email) || /^(no-?reply|do-?not-?reply|mailer-daemon)@/.test(email)) return "";
  if (/@(example|domain|yourdomain|yoursite|mysite|company|email|test)\.|sentry|wixpress|godaddy/.test(email)) return "";
  return email;
}

// Businesses often describe themselves in a hidden block (JSON-LD) made for search engines.
function* described($) {
  for (const el of $('script[type="application/ld+json"]').slice(0, 20).toArray()) {
    let data;
    try {
      data = JSON.parse($(el).text());
    } catch {
      continue;
    }
    const queue = [data];
    for (let n = 0; queue.length && n < 300; n++) {
      const node = queue.shift();
      if (Array.isArray(node)) queue.push(...node.slice(0, 100));
      else if (node && typeof node === "object") {
        if (Array.isArray(node["@graph"])) queue.push(...node["@graph"].slice(0, 100));
        const type = [].concat(node["@type"] ?? []).join(" ");
        const about = node.telephone || node.address || /Organization|Business|Corporation/i.test(type);
        if (about && !/WebSite|WebPage|Person|Article|Product|Review|Event|JobPosting/i.test(type)) yield node;
      }
    }
  }
}
const firstOf = (v) => (Array.isArray(v) ? v[0] : v);

export function readContacts(html, address) {
  const $ = cheerio.load(html);
  const host = new URL(address).hostname.toLowerCase().replace(/^www\./, "");
  const names = [];
  const phones = [];
  const emails = [];
  for (const node of described($)) {
    names.push(line(firstOf(node.name), 160));
    const points = [node, ...[].concat(node.contactPoint ?? []).slice(0, 5)].filter((p) => p && typeof p === "object");
    for (const p of points) {
      phones.push(goodPhone(firstOf(p.telephone)));
      emails.push(goodEmail(String(firstOf(p.email) ?? "").replace(/^mailto:/i, "")));
    }
  }
  names.push(line($('meta[property="og:site_name"]').attr("content"), 160), line($('meta[name="application-name"]').attr("content"), 160));

  let contactPage = "";
  $("a[href]").slice(0, 2000).each((_, a) => {
    const href = $(a).attr("href").trim();
    let decoded = href;
    try {
      decoded = decodeURIComponent(href);
    } catch {}
    if (/^tel:/i.test(href)) phones.push(goodPhone(decoded));
    else if (/^mailto:/i.test(href)) emails.push(goodEmail(decoded.slice(7).split("?")[0]));
    else if (/(wa\.me\/|whatsapp\.com\/send)/i.test(href)) phones.push(goodPhone("+" + (decoded.match(/(?:wa\.me\/|phone=)\+?(\d{10,13})/i)?.[1] ?? "")));
    else if (!contactPage && /contact|reach-?us|get-?in-?touch/i.test(href + " " + $(a).text().slice(0, 60))) {
      try {
        const u = new URL(href, address);
        if (/^https?:$/.test(u.protocol) && u.hostname.toLowerCase().replace(/^www\./, "") === host) contactPage = u.href.split("#")[0];
      } catch {}
    }
  });
  $("script,style,noscript,template").remove();
  $("body *").after(" "); // or words from neighbouring parts stick together: "Callinfo@..."
  emails.push(...($("body").text().slice(0, 300000).match(EMAIL) ?? []).slice(0, 30).map(goodEmail));

  // A short page title is usually just the name. A long one is an advert, so the web address is clearer.
  const title = line($("title").first().text(), 200);
  if (title && title.length <= 40 && !/[|–—:]| - |^home$|welcome|untitled|index/i.test(title)) names.push(title);

  const found = emails.filter(Boolean);
  return {
    name: names.find((n) => n.length > 1 && !/^(home|website|my site|wordpress)$/i.test(n)) ?? "",
    phone: phones.find(Boolean) ?? "",
    email: found.find((e) => e.endsWith("@" + host)) ?? found[0] ?? "",
    contactPage,
  };
}

// Visits the home page, and the contact page if something is still missing.
// Returns null when the website cannot be read.
export async function readSite(address) {
  if (siteKind(address) !== "own") return null;
  const signal = AbortSignal.timeout(TIME_LIMIT);
  let first;
  let got;
  try {
    first = await getPage(address, signal);
    got = readContacts(first.html, first.url.href);
  } catch (e) {
    console.error("Website not read:", e.message);
    return null;
  }
  if ((!got.email || !got.phone) && got.contactPage && got.contactPage !== first.url.href) {
    try {
      const page = await getPage(got.contactPage, signal);
      const more = readContacts(page.html, page.url.href);
      got.email ||= more.email;
      got.phone ||= more.phone;
      got.name ||= more.name;
    } catch {
      // The home page is enough.
    }
  }
  return { name: got.name || first.url.hostname.replace(/^www\./, ""), phone: got.phone, email: got.email };
}
