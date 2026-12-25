// Sign in with Google (OpenID Connect, the "server" way: Google's answer comes straight to Desk, never through
// the browser). It only opens an account the owner already made. It never makes a new one.
// Off until GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set (see README, "Logging in").
import crypto from "node:crypto";

export const googleIsSetUp = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

// GOOGLE_TEST_URL is only for trying the login on your own computer without Google.
const LOGIN_PAGE = () => (process.env.GOOGLE_TEST_URL ? `${process.env.GOOGLE_TEST_URL}/auth` : "https://accounts.google.com/o/oauth2/v2/auth");
const TOKENS = () => (process.env.GOOGLE_TEST_URL ? `${process.env.GOOGLE_TEST_URL}/token` : "https://oauth2.googleapis.com/token");
const secret = () => crypto.randomBytes(32).toString("base64url");

// Where to send the browser, and what to remember in a cookie until it comes back.
export function startGoogle(redirectUri) {
  const [state, nonce, verifier] = [secret(), secret(), secret()];
  const url = new URL(LOGIN_PAGE());
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email",
    state,
    nonce,
    code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { url: url.href, cookie: [state, nonce, verifier].join(".") };
}

// The email to log in with, or the reason why not.
export async function finishGoogle({ code, state, cookie, redirectUri }) {
  const [mine, nonce, verifier] = String(cookie ?? "").split(".");
  if (!verifier || !code || state !== mine) return { error: "again" };
  let idToken;
  try {
    const res = await fetch(TOKENS(), {
      method: "POST",
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    if (!res.ok) {
      console.error("Google login:", res.status, data?.error ?? "");
      return { error: data?.error === "invalid_grant" ? "again" : "down" };
    }
    idToken = data.id_token;
  } catch (e) {
    console.error("Google login:", e.message);
    return { error: "down" };
  }
  return readToken(idToken, { nonce, clientId: process.env.GOOGLE_CLIENT_ID });
}

// The token came straight from Google over https, so its signature does not need checking again (Google says so).
// Everything written in it does.
export function readToken(idToken, { nonce, clientId, now = Date.now() }) {
  let t;
  try {
    t = JSON.parse(Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8"));
  } catch {
    return { error: "again" };
  }
  const good =
    ["https://accounts.google.com", "accounts.google.com"].includes(t?.iss) &&
    t.aud === clientId && Boolean(nonce) && t.nonce === nonce && Number(t.exp) * 1000 > now;
  if (!good) return { error: "again" };
  const email = String(t.email ?? "").trim().toLowerCase();
  // Google only vouches for Gmail and for company accounts it hosts (hd). Any other address was checked once,
  // when that Google account was made, and may belong to somebody else by now.
  if (!email || t.email_verified !== true || !(email.endsWith("@gmail.com") || t.hd)) return { error: "address" };
  return { email };
}
