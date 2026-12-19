// The headless browser that turns a filled-in template into a PDF or a preview picture.
// Online (Vercel) it uses the Chromium build from @sparticuz/chromium; on a computer it uses the
// installed Chrome or Edge (or CHROME_PATH). Every page it opens may load nothing from the internet
// except fonts from the font services, so a template cannot reach other sites or the server itself.
import fs from "node:fs";
import puppeteer from "puppeteer-core";
import { FONT_HOSTS } from "./sanitize";

const LOCAL_BROWSERS = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

async function launch() {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const chromium = (await import("@sparticuz/chromium")).default;
    // Settings from @sparticuz/chromium's own instructions: its Chromium is the small "headless shell".
    // Its "--single-process" flag is left out: in that mode Chromium crashes when it opens a separate
    // window (browser context) per document, which showed as "Target.createTarget: Target closed".
    const args = chromium.args.filter((a) => a !== "--single-process");
    return puppeteer.launch({
      args: puppeteer.defaultArgs({ args, headless: "shell" }),
      executablePath: await chromium.executablePath(),
      headless: "shell",
    });
  }
  const executablePath = process.env.CHROME_PATH || LOCAL_BROWSERS.find((p) => fs.existsSync(p));
  if (!executablePath) {
    throw new Error("No Chrome or Edge found for making PDFs. Install Chrome or set CHROME_PATH.");
  }
  return puppeteer.launch({
    executablePath,
    headless: true,
    args: ["--no-first-run", "--no-default-browser-check", "--disable-extensions", "--font-render-hinting=none"],
  });
}

// A plain explanation of why a template could not be drawn, plus the technical detail,
// so the owner (and whoever fixes it) can see the real cause instead of a generic message.
export function renderErrorText(e) {
  const msg = String(e?.message || e || "Unknown error").replace(/\s+/g, " ").slice(0, 400);
  let why = "The template could not be drawn.";
  if (e?.name === "TimeoutError" || /timeout/i.test(msg)) why = "Drawing the template took too long (more than 25 seconds).";
  else if (/No Chrome or Edge|executablePath|Failed to launch|spawn|ENOENT|brotli|input directory/i.test(msg)) why = "The PDF browser could not start on this server.";
  else if (/Target closed|Protocol error|Session closed|disconnected/i.test(msg)) why = "The PDF browser stopped while drawing. It may have run out of memory.";
  return { why, detail: `${e?.name && e.name !== "Error" ? e.name + ": " : ""}${msg}` };
}

// One browser per server, started on first use and restarted if it closes.
async function browser() {
  const existing = await globalThis.__yenohDocBrowser;
  if (existing?.connected) return existing;
  globalThis.__yenohDocBrowser = launch();
  try {
    return await globalThis.__yenohDocBrowser;
  } catch (e) {
    globalThis.__yenohDocBrowser = null;
    throw e;
  }
}

const allowed = (url) => {
  if (url.startsWith("data:") || url === "about:blank") return true;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && FONT_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
};

// A fresh page in its own window, so documents never share anything.
async function openContext() {
  try {
    const b = await browser();
    const context = await b.createBrowserContext();
    return { context, page: await context.newPage() };
  } catch (e) {
    // The kept browser may have died (for example after a pause on the server), or the separate
    // window crashed it: start a fresh browser once.
    if (!/Target closed|Protocol error|Session closed|disconnected|Connection closed/i.test(String(e?.message))) throw e;
    const old = await Promise.resolve(globalThis.__yenohDocBrowser).catch(() => null);
    globalThis.__yenohDocBrowser = null;
    await old?.close().catch(() => {});
    // This time a plain tab in the main window, in case the separate window is what crashes.
    const b = await browser();
    const page = await b.newPage();
    return { context: page, page };
  }
}

// Opens the page, runs `measure` (our own fitting code) inside it, then makes the output.
// size: { width, height } in CSS pixels for the page; landscape A4 is 1123 x 794.
export async function withPage(html, size, work) {
  const { context, page } = await openContext();
  try {
    await page.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 1 });
    await page.setRequestInterception(true);
    page.on("request", (req) => (allowed(req.url()) ? req.continue() : req.abort("blockedbyclient")));
    // Templates are cleaned of scripts on upload; scripts stay off here as well.
    await page.setJavaScriptEnabled(false);
    await page.emulateMediaType("print"); // measure and preview exactly what the PDF prints
    // "load" fires once the page and its images are in. Waiting for "network idle" instead never
    // finished when drawing inside a page render (the preview), so it timed out after 25 seconds.
    // Web fonts are waited for separately (document.fonts.ready) before measuring.
    await page.setContent(html, { waitUntil: "load", timeout: 25000 });
    return await work(page);
  } finally {
    await context.close().catch(() => {});
  }
}
