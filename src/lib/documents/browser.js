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
    return puppeteer.launch({
      args: chromium.args,
      executablePath: await chromium.executablePath(),
      headless: true,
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

// Opens the page, runs `measure` (our own fitting code) inside it, then makes the output.
// size: { width, height } in CSS pixels for the page; landscape A4 is 1123 x 794.
export async function withPage(html, size, work) {
  const b = await browser();
  const context = await b.createBrowserContext();
  try {
    const page = await context.newPage();
    await page.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 1 });
    await page.setRequestInterception(true);
    page.on("request", (req) => (allowed(req.url()) ? req.continue() : req.abort("blockedbyclient")));
    // Templates are cleaned of scripts on upload; scripts stay off here as well.
    await page.setJavaScriptEnabled(false);
    await page.emulateMediaType("print"); // measure and preview exactly what the PDF prints
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 25000 });
    return await work(page);
  } finally {
    await context.close().catch(() => {});
  }
}
