// Single place that talks to the database. Everything else calls all/get/run (or transaction).
//
// Online (Vercel):  set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN  -> a hosted Turso database.
// On your computer: set nothing                                  -> the local file data/desk.db.
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member', job_title TEXT NOT NULL DEFAULT '',
  emp_type TEXT NOT NULL DEFAULT 'Full-time', work_mode TEXT NOT NULL DEFAULT 'Onsite',
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS services(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, checklist TEXT NOT NULL DEFAULT '[]', sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS clients(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS client_services(
  client_id INTEGER NOT NULL REFERENCES clients(id), service_id INTEGER NOT NULL REFERENCES services(id),
  PRIMARY KEY(client_id, service_id));
CREATE TABLE IF NOT EXISTS client_links(
  id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), title TEXT NOT NULL, url TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tasks(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
  client_id INTEGER NOT NULL REFERENCES clients(id), service_id INTEGER NOT NULL REFERENCES services(id),
  assignee_id INTEGER NOT NULL REFERENCES users(id), created_by INTEGER NOT NULL REFERENCES users(id),
  due TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'todo', source TEXT NOT NULL DEFAULT 'WhatsApp',
  note TEXT NOT NULL DEFAULT '', proof TEXT NOT NULL DEFAULT '', checklist TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL, done_at TEXT);
CREATE TABLE IF NOT EXISTS task_attachments(
  id TEXT PRIMARY KEY NOT NULL, task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, size INTEGER NOT NULL,
  received INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS task_attachments_task ON task_attachments(task_id);
CREATE INDEX IF NOT EXISTS task_attachments_staged ON task_attachments(user_id, created_at) WHERE task_id IS NULL;
CREATE TABLE IF NOT EXISTS task_attachment_chunks(
  attachment_id TEXT NOT NULL REFERENCES task_attachments(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(attachment_id, pos));
CREATE TABLE IF NOT EXISTS task_comments(
  id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES tasks(id), user_id INTEGER REFERENCES users(id),
  body TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS task_comments_task ON task_comments(task_id, id);
CREATE TABLE IF NOT EXISTS task_steps(
  id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES tasks(id), pos INTEGER NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'work', person_id INTEGER REFERENCES users(id), day TEXT NOT NULL DEFAULT '',
  minutes INTEGER NOT NULL DEFAULT 0, ready_at INTEGER, started_at INTEGER, done_at INTEGER,
  done_by INTEGER REFERENCES users(id), proof TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS task_steps_task ON task_steps(task_id, pos);
CREATE INDEX IF NOT EXISTS task_steps_person ON task_steps(person_id, done_at);
CREATE TABLE IF NOT EXISTS task_log(
  id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES tasks(id), user_id INTEGER REFERENCES users(id),
  what TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS task_log_task ON task_log(task_id, id);
CREATE TABLE IF NOT EXISTS client_notes(
  id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), user_id INTEGER REFERENCES users(id),
  body TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS client_notes_client ON client_notes(client_id, id);
CREATE TABLE IF NOT EXISTS attendance(
  user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'present',
  in_time TEXT NOT NULL DEFAULT '', out_time TEXT NOT NULL DEFAULT '', PRIMARY KEY(user_id, date));
CREATE TABLE IF NOT EXISTS recurring(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
  client_id INTEGER NOT NULL REFERENCES clients(id), service_id INTEGER NOT NULL REFERENCES services(id),
  assignee_id INTEGER NOT NULL REFERENCES users(id), created_by INTEGER NOT NULL REFERENCES users(id),
  freq TEXT NOT NULL DEFAULT 'daily', weekday INTEGER NOT NULL DEFAULT 1, month_day INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1, last_run TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS login_attempts(
  email TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '',
  day TEXT NOT NULL, created_at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, read, id);
CREATE TABLE IF NOT EXISTS attendance_photos(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL,
  kind TEXT NOT NULL, image BLOB NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attendance_photos_age ON attendance_photos(created_at);
CREATE TABLE IF NOT EXISTS reference_photos(
  user_id INTEGER PRIMARY KEY REFERENCES users(id), image BLOB NOT NULL,
  set_by INTEGER NOT NULL, set_at INTEGER NOT NULL);
`;

// Certificates and letters (see src/lib/documents). Kept separate so it can be checked on its own.
// A template has numbered versions. A version is editable while it is a draft and frozen once
// activated; every issued document points at the exact version it used and keeps its own PDF.
const DOCUMENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS doc_templates(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, doc_type TEXT NOT NULL,
  active_version_id INTEGER, archived INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS doc_template_versions(
  id INTEGER PRIMARY KEY, template_id INTEGER NOT NULL REFERENCES doc_templates(id), version INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft', html TEXT NOT NULL DEFAULT '', mapping TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL,
  activated_by INTEGER, activated_at INTEGER, UNIQUE(template_id, version));
CREATE TABLE IF NOT EXISTS doc_assets(
  id INTEGER PRIMARY KEY, version_id INTEGER NOT NULL REFERENCES doc_template_versions(id),
  name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL,
  UNIQUE(version_id, name));
CREATE TABLE IF NOT EXISTS doc_type_wording(
  doc_type TEXT PRIMARY KEY, wording TEXT NOT NULL, updated_by INTEGER, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS documents(
  id INTEGER PRIMARY KEY, doc_type TEXT NOT NULL, template_id INTEGER NOT NULL REFERENCES doc_templates(id),
  version_id INTEGER NOT NULL REFERENCES doc_template_versions(id),
  status TEXT NOT NULL DEFAULT 'draft', recipient_name TEXT NOT NULL, fields TEXT NOT NULL DEFAULT '{}',
  is_demo INTEGER NOT NULL DEFAULT 0,
  doc_number TEXT UNIQUE, doc_year INTEGER, doc_seq INTEGER, verify_token TEXT UNIQUE,
  pdf BLOB, pdf_sha256 TEXT, pdf_name TEXT,
  created_by INTEGER NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL,
  updated_by INTEGER, updated_at INTEGER,
  issued_by INTEGER, issued_at INTEGER,
  revoked_by INTEGER, revoked_at INTEGER, revoke_reason TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS documents_list ON documents(status, id);
CREATE TABLE IF NOT EXISTS doc_audit(
  id INTEGER PRIMARY KEY, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, action TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id), at INTEGER NOT NULL, detail TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS doc_audit_entity ON doc_audit(entity, entity_id, id);
`;

// Website samples shown on pages.yenoh.in (see src/lib/samples.js). The files live in the
// yenoh-pages GitHub repo; Desk keeps who may open each one, and what clients did there.
const SAMPLE_SCHEMA = `
CREATE TABLE IF NOT EXISTS samples(
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '',
  client_id INTEGER REFERENCES clients(id), active INTEGER NOT NULL DEFAULT 1,
  pin_hash TEXT NOT NULL DEFAULT '', expires_on TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  on_pages INTEGER NOT NULL DEFAULT 1, archived INTEGER NOT NULL DEFAULT 0,
  approved_at INTEGER, approved_name TEXT NOT NULL DEFAULT '', approved_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sample_views(
  id INTEGER PRIMARY KEY, sample_id INTEGER NOT NULL REFERENCES samples(id), visitor TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sample_views_list ON sample_views(sample_id, at);
CREATE TABLE IF NOT EXISTS sample_comments(
  id INTEGER PRIMARY KEY, sample_id INTEGER NOT NULL REFERENCES samples(id), page TEXT NOT NULL DEFAULT '/',
  x REAL, y REAL, view TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, body TEXT NOT NULL, visitor TEXT NOT NULL DEFAULT '',
  resolved INTEGER NOT NULL DEFAULT 0, resolved_by INTEGER, resolved_at INTEGER, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sample_comments_list ON sample_comments(sample_id, id);
CREATE TABLE IF NOT EXISTS sample_unlock_fails(
  sample_id INTEGER PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0);
`;
const SAMPLE_TABLES = 4;

// Leads: people who may become clients (see src/lib/leads.js).
// external_id is the website enquiry's own number, so the same enquiry is never added twice.
const LEAD_SCHEMA = `
CREATE TABLE IF NOT EXISTS leads(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, person TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'Other', budget TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'new', lost_reason TEXT NOT NULL DEFAULT '',
  assigned_to INTEGER REFERENCES users(id), follow_up TEXT NOT NULL DEFAULT '',
  client_id INTEGER REFERENCES clients(id), external_id TEXT UNIQUE,
  created_by INTEGER REFERENCES users(id), created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL, closed_at INTEGER);
CREATE INDEX IF NOT EXISTS leads_stage ON leads(stage, follow_up);
CREATE TABLE IF NOT EXISTS lead_services(
  lead_id INTEGER NOT NULL REFERENCES leads(id), service_id INTEGER NOT NULL REFERENCES services(id),
  PRIMARY KEY(lead_id, service_id));
CREATE TABLE IF NOT EXISTS lead_events(
  id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES leads(id), user_id INTEGER REFERENCES users(id),
  kind TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS lead_events_list ON lead_events(lead_id, id);
`;
const LEAD_TABLES = 3;

// The Inbox: mail to and from grow@yenoh.in (see src/lib/mail.js). A thread is one conversation.
// resend_id stops the same mail being saved twice; client_ref stops the same answer being sent twice.
const MAIL_SCHEMA = `
CREATE TABLE IF NOT EXISTS mail_threads(
  id INTEGER PRIMARY KEY, subject TEXT NOT NULL DEFAULT '', contact_email TEXT NOT NULL, contact_name TEXT NOT NULL DEFAULT '',
  lead_id INTEGER REFERENCES leads(id), unread INTEGER NOT NULL DEFAULT 1, done INTEGER NOT NULL DEFAULT 0,
  last_dir TEXT NOT NULL DEFAULT 'in', last_at INTEGER NOT NULL, snippet TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS mail_threads_list ON mail_threads(done, last_dir, last_at);
CREATE INDEX IF NOT EXISTS mail_threads_contact ON mail_threads(contact_email);
CREATE TABLE IF NOT EXISTS mail_messages(
  id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES mail_threads(id), direction TEXT NOT NULL,
  resend_id TEXT UNIQUE, message_id TEXT NOT NULL DEFAULT '', refs TEXT NOT NULL DEFAULT '',
  from_email TEXT NOT NULL, from_name TEXT NOT NULL DEFAULT '', reply_to TEXT NOT NULL DEFAULT '',
  to_list TEXT NOT NULL DEFAULT '[]', cc_list TEXT NOT NULL DEFAULT '[]',
  subject TEXT NOT NULL DEFAULT '', subject_key TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
  files TEXT NOT NULL DEFAULT '[]', suspicious INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', answers INTEGER, client_ref TEXT UNIQUE,
  user_id INTEGER REFERENCES users(id), at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS mail_messages_thread ON mail_messages(thread_id, at);
CREATE INDEX IF NOT EXISTS mail_messages_rfc ON mail_messages(message_id);
`;
const MAIL_TABLES = 2;

// Emails Desk sends by itself (see src/lib/emails.js): which are switched on, and what was sent.
const EMAIL_SCHEMA = `
CREATE TABLE IF NOT EXISTS email_switches(kind TEXT PRIMARY KEY, is_on INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS email_log(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, to_email TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', ref TEXT UNIQUE, resend_id TEXT, about TEXT NOT NULL DEFAULT '',
  user_id INTEGER REFERENCES users(id), at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS email_log_at ON email_log(at);
CREATE INDEX IF NOT EXISTS email_log_to ON email_log(to_email, kind, at);
CREATE INDEX IF NOT EXISTS email_log_about ON email_log(about);
CREATE INDEX IF NOT EXISTS email_log_resend ON email_log(resend_id);
`;
const EMAIL_TABLES = 2;

// "Forgot password" links (see src/lib/reset.js). Only a hash of the link's secret is kept.
const RESET_SCHEMA = `
CREATE TABLE IF NOT EXISTS password_resets(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets(user_id, created_at);
`;

// The lead finder (see src/lib/finder.js). Google allows keeping only the place ID, so nothing else from
// Google is ever stored. lead_id is empty when someone marked the business "Not a fit".
// finder_usage counts paid requests, so Desk stops before Google starts charging.
const FINDER_SCHEMA = `
CREATE TABLE IF NOT EXISTS finder_places(
  place_id TEXT PRIMARY KEY, lead_id INTEGER REFERENCES leads(id), search TEXT NOT NULL DEFAULT '',
  user_id INTEGER REFERENCES users(id), at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS finder_places_lead ON finder_places(lead_id);
CREATE TABLE IF NOT EXISTS finder_usage(
  month TEXT NOT NULL, kind TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(month, kind));
`;
// The AI helper in the corner Y (helper.js). What someone typed is never kept, only that they used it.
// month_limit and cost are from the first days, when it was paid per message. They are not used any more.
const HELPER_SCHEMA = `
CREATE TABLE IF NOT EXISTS helper_settings(
  id INTEGER PRIMARY KEY CHECK(id = 1), who TEXT NOT NULL DEFAULT 'owner', month_limit INTEGER NOT NULL DEFAULT 200);
CREATE TABLE IF NOT EXISTS helper_use(
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), at INTEGER NOT NULL, month TEXT NOT NULL,
  cost INTEGER NOT NULL, status TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS helper_use_month ON helper_use(month);
CREATE INDEX IF NOT EXISTS helper_use_person ON helper_use(user_id, at);
`;
const HELPER_TABLES = 2;
const FINDER_TABLES = 2;

// Pay (see src/lib/pay.js). Only the owner sees it; each person sees their own slips. Whole rupees.
// pay_people: how each person is paid. Freelancers have no Desk login, so user_id is empty and name and email are kept here.
// payments:   one per person and month ('ready' = approved, 'paid' = the owner marked it as sent). A freelancer can
//             have several in a month, but only one that is still to be paid. Paid ones are never changed.
// pay_work:   what a freelancer finished. payment_id is empty until it is part of a payment.
const PAY_SCHEMA = `
CREATE TABLE IF NOT EXISTS pay_people(
  id INTEGER PRIMARY KEY, user_id INTEGER UNIQUE REFERENCES users(id), name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0, upi TEXT NOT NULL DEFAULT '',
  start_on TEXT NOT NULL, end_on TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS payments(
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES pay_people(id), month TEXT NOT NULL, kind TEXT NOT NULL,
  name TEXT NOT NULL, base INTEGER NOT NULL, leave_days REAL NOT NULL DEFAULT 0, leave_cut INTEGER NOT NULL DEFAULT 0,
  bonus INTEGER NOT NULL DEFAULT 0, bonus_note TEXT NOT NULL DEFAULT '', cut INTEGER NOT NULL DEFAULT 0, cut_note TEXT NOT NULL DEFAULT '',
  tax INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL CHECK(total >= 0), status TEXT NOT NULL DEFAULT 'ready',
  paid_on TEXT NOT NULL DEFAULT '', method TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', upi TEXT NOT NULL DEFAULT '',
  approved_at INTEGER NOT NULL, paid_at INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS payments_month ON payments(person_id, month) WHERE kind != 'work';
CREATE UNIQUE INDEX IF NOT EXISTS payments_open_work ON payments(person_id) WHERE kind = 'work' AND status != 'paid';
CREATE UNIQUE INDEX IF NOT EXISTS payments_ref ON payments(ref) WHERE ref != '';
CREATE INDEX IF NOT EXISTS payments_list ON payments(month, status);
CREATE TABLE IF NOT EXISTS pay_work(
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES pay_people(id), title TEXT NOT NULL,
  qty INTEGER NOT NULL, rate INTEGER NOT NULL, amount INTEGER NOT NULL, client_id INTEGER REFERENCES clients(id),
  done_on TEXT NOT NULL, payment_id INTEGER REFERENCES payments(id), ref TEXT UNIQUE, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pay_work_person ON pay_work(person_id, payment_id);
CREATE TABLE IF NOT EXISTS pay_log(
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES pay_people(id), payment_id INTEGER, what TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id), at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pay_log_person ON pay_log(person_id, id);
`;
const PAY_TABLES = 4;

// Offer letters, proposals, agreements and invoices (see src/lib/papers).
//   chain_id  the first paper of the row it belongs to, so a proposal, its agreement and its invoices stay together
//   data      what was typed. Locked once sent; the PDF and its pictures are kept as they were sent.
//   made_with the business details and signature at that moment, so the signed copy looks exactly the same
//   valid_until, total and due are copies of what is in data, so lists and reminders can ask for them.
const PAPER_SCHEMA = `
CREATE TABLE IF NOT EXISTS papers(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', number TEXT UNIQUE, year INTEGER, seq INTEGER,
  name TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', is_test INTEGER NOT NULL DEFAULT 0,
  client_id INTEGER REFERENCES clients(id), lead_id INTEGER REFERENCES leads(id), user_id INTEGER REFERENCES users(id),
  chain_id INTEGER, from_id INTEGER REFERENCES papers(id), replaces_id INTEGER REFERENCES papers(id),
  total INTEGER NOT NULL DEFAULT 0, due TEXT NOT NULL DEFAULT '', valid_until TEXT NOT NULL DEFAULT '',
  token TEXT UNIQUE, made_with TEXT, pdf BLOB, pdf_sha256 TEXT, signed_pdf BLOB,
  opened_at INTEGER, answer_name TEXT NOT NULL DEFAULT '', answer_note TEXT NOT NULL DEFAULT '', answered_at INTEGER,
  answer_by INTEGER REFERENCES users(id), cancel_reason TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL, sent_at INTEGER, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS papers_chain ON papers(chain_id);
CREATE INDEX IF NOT EXISTS papers_client ON papers(client_id);
CREATE TABLE IF NOT EXISTS paper_pages(
  paper_id INTEGER NOT NULL REFERENCES papers(id), page INTEGER NOT NULL, image BLOB NOT NULL, PRIMARY KEY(paper_id, page));
CREATE TABLE IF NOT EXISTS paper_payments(
  id INTEGER PRIMARY KEY, paper_id INTEGER NOT NULL REFERENCES papers(id), amount INTEGER NOT NULL CHECK(amount > 0),
  method TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', paid_on TEXT NOT NULL, user_id INTEGER REFERENCES users(id), at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS paper_payments_paper ON paper_payments(paper_id);
CREATE TABLE IF NOT EXISTS paper_log(
  id INTEGER PRIMARY KEY, paper_id INTEGER NOT NULL REFERENCES papers(id), what TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id), at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS paper_log_paper ON paper_log(paper_id, id);
CREATE TABLE IF NOT EXISTS paper_business(
  id INTEGER PRIMARY KEY CHECK(id = 1), data TEXT NOT NULL DEFAULT '{}', signature BLOB, signature_mime TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL);
`;
const PAPER_TABLES = 5;

// New columns on the attendance table: which selfie belongs to check-in and check-out,
// and a flag when someone checked in without a photo (for example, the camera was blocked).
const ATTENDANCE_COLUMNS = [
  ["in_photo_id", "INTEGER"],
  ["out_photo_id", "INTEGER"],
  ["in_flag", "TEXT NOT NULL DEFAULT ''"],
  ["out_flag", "TEXT NOT NULL DEFAULT ''"],
  // Verification: did someone who checks attendance confirm the selfie is really that person?
  ["verdict", "TEXT NOT NULL DEFAULT ''"], // '' = not checked yet, 'ok' = verified, 'bad' = not them
  ["verdict_by", "INTEGER"],
  ["verdict_at", "INTEGER"],
  ["verdict_note", "TEXT NOT NULL DEFAULT ''"],
  // What the AI face check said about each selfie, e.g. "match:97.3" (see faceCheck.js)
  ["in_ai", "TEXT NOT NULL DEFAULT ''"],
  ["out_ai", "TEXT NOT NULL DEFAULT ''"],
];

// Yenoh's services, each with the checklist a team member must finish before submitting.
// Loaded once into an empty database. After that, edit them on the Services page.
const SERVICES = [
  ["Social Media – Content", ["Follow the brand tone guide", "Check spelling and hashtags", "Attach the post link"]],
  ["Social Media – PR Management", ["Reply to all new comments", "Reply to all DMs", "Send negative comments to the lead", "Attach screenshot proof"]],
  ["Video Production & Reels", ["Use brand fonts and logo", "Add captions", "Export in the correct size", "Upload to the client folder"]],
  ["Website Design & Development", ["Check on mobile", "Test all links and forms", "Share the preview link"]],
  ["Meta Ads", ["Check budget spend", "Pause poor ads", "Update the results sheet"]],
  ["Google Ads & SEO", ["Check budget spend", "Pause poor keywords", "Update the results sheet"]],
  ["Graphic Design", ["Use the brand colours and fonts", "Check sizes for each platform", "Upload source and final files"]],
  ["Brand Identity", ["Follow the client brief", "Prepare 2 options", "Share the presentation link"]],
  ["Web Apps & Software", ["Test the main flows", "Check on mobile", "Share the preview link"]],
];

function connect() {
  if (process.env.TURSO_DATABASE_URL) {
    return createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
  }
  if (process.env.VERCEL) {
    throw new Error("TURSO_DATABASE_URL is not set. Add it in the Vercel project settings.");
  }
  const dir = process.env.DESK_DATA_DIR || path.join(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  return createClient({ url: "file:" + path.join(dir, "desk.db").replace(/\\/g, "/") });
}

async function prepare(client) {
  // Fast path: one question tells us everything is already set up, which saves
  // several round trips to the database every time the app starts up.
  try {
    const { rows } = await client.execute(`SELECT
      (SELECT COUNT(*) FROM services) AS s,
      (SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name IN ('recurring_id','priority','step_id','round','needs')) AS r,
      (SELECT COUNT(*) FROM pragma_table_info('services') WHERE name = 'plan') AS sp,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('task_steps','task_log')) AS st,
      (SELECT COUNT(*) FROM sqlite_master WHERE name = 'login_attempts') AS l,
      (SELECT COUNT(*) FROM sqlite_master WHERE name = 'recurring') AS c,
      (SELECT COUNT(*) FROM sqlite_master WHERE name = 'notifications') AS n,
      (SELECT COUNT(*) FROM pragma_table_info('users') WHERE name IN ('email_notify','doc_access','paper_access','must_change','access')) AS e,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN
        ('doc_templates','doc_template_versions','doc_assets','doc_type_wording','documents','doc_audit')) AS d,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('attendance_photos','reference_photos')) AS p,
      (SELECT COUNT(*) FROM pragma_table_info('attendance') WHERE name IN
        ('in_photo_id','out_photo_id','in_flag','out_flag','verdict','verdict_by','verdict_at','verdict_note','in_ai','out_ai')) AS a,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN
        ('samples','sample_views','sample_comments','sample_unlock_fails')) AS sm,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('leads','lead_services','lead_events')) AS ld,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('mail_threads','mail_messages')) AS ml,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('email_switches','email_log')) AS em,
      (SELECT COUNT(*) FROM pragma_table_info('clients') WHERE name = 'email') AS ce,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('client_links','client_notes','task_comments')) AS cl,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('finder_places','finder_usage')) AS fd,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('pay_people','payments','pay_work','pay_log')) AS py,
      (SELECT COUNT(*) FROM sqlite_master WHERE name = 'password_resets') AS pr,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('helper_settings','helper_use')) AS ai,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('papers','paper_pages','paper_payments','paper_log','paper_business')) AS pp,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('task_attachments','task_attachment_chunks')) AS ta`);
    const x = rows[0];
    if (
      Number(x.s) > 0 && Number(x.r) === 5 && Number(x.sp) === 1 && Number(x.st) === 2 && Number(x.l) === 1 && Number(x.c) === 1 && Number(x.n) === 1 &&
      Number(x.e) === 5 && Number(x.d) === 6 && Number(x.p) === 2 && Number(x.a) === ATTENDANCE_COLUMNS.length &&
      Number(x.sm) === SAMPLE_TABLES && Number(x.ld) === LEAD_TABLES && Number(x.ml) === MAIL_TABLES &&
      Number(x.em) === EMAIL_TABLES && Number(x.ce) === 1 && Number(x.cl) === 3 &&
      Number(x.fd) === FINDER_TABLES && Number(x.py) === PAY_TABLES && Number(x.pr) === 1 && Number(x.ai) === HELPER_TABLES &&
      Number(x.pp) === PAPER_TABLES && Number(x.ta) === 2
    ) {
      return client;
    }
  } catch {
    // tables do not exist yet: first run, set everything up below
  }
  await client.executeMultiple(SCHEMA);
  await client.executeMultiple(DOCUMENT_SCHEMA);
  await client.executeMultiple(SAMPLE_SCHEMA);
  await client.executeMultiple(LEAD_SCHEMA);
  await client.executeMultiple(MAIL_SCHEMA);
  await client.executeMultiple(EMAIL_SCHEMA);
  // The client's own email. Clients that came from a won lead get the lead's address.
  const clientCols = (await client.execute("PRAGMA table_info(clients)")).rows.map((r) => r.name);
  if (!clientCols.includes("email")) {
    await client.execute("ALTER TABLE clients ADD COLUMN email TEXT NOT NULL DEFAULT ''");
    await client.execute(`UPDATE clients SET email = COALESCE(
      (SELECT l.email FROM leads l WHERE l.client_id = clients.id AND l.email != '' AND l.email NOT LIKE '%yenoh.in' ORDER BY l.id DESC LIMIT 1), '')`);
  }
  await client.executeMultiple(FINDER_SCHEMA);
  await client.executeMultiple(PAY_SCHEMA);
  await client.executeMultiple(RESET_SCHEMA);
  await client.executeMultiple(HELPER_SCHEMA);
  await client.executeMultiple(PAPER_SCHEMA);
  // Additive upgrade for databases made before repeating tasks existed.
  const cols = (await client.execute("PRAGMA table_info(tasks)")).rows.map((r) => r.name);
  if (!cols.includes("recurring_id")) await client.execute("ALTER TABLE tasks ADD COLUMN recurring_id INTEGER");
  if (!cols.includes("priority")) await client.execute("ALTER TABLE tasks ADD COLUMN priority INTEGER NOT NULL DEFAULT 0"); // see taskRules.js
  // Jobs with steps (see jobRules.js): the step it is at, how often the client asked for a change, and what the client
  // still has to send. Tasks from before have no steps and stay as they are.
  if (!cols.includes("step_id")) await client.execute("ALTER TABLE tasks ADD COLUMN step_id INTEGER");
  if (!cols.includes("round")) await client.execute("ALTER TABLE tasks ADD COLUMN round INTEGER NOT NULL DEFAULT 0");
  if (!cols.includes("needs")) await client.execute("ALTER TABLE tasks ADD COLUMN needs TEXT NOT NULL DEFAULT '[]'");
  // The owner's own steps for a service. Empty = the ready plan that fits its name.
  const serviceCols = (await client.execute("PRAGMA table_info(services)")).rows.map((r) => r.name);
  if (!serviceCols.includes("plan")) await client.execute("ALTER TABLE services ADD COLUMN plan TEXT NOT NULL DEFAULT ''");
  const attCols = (await client.execute("PRAGMA table_info(attendance)")).rows.map((r) => r.name);
  for (const [name, type] of ATTENDANCE_COLUMNS) {
    if (!attCols.includes(name)) await client.execute(`ALTER TABLE attendance ADD COLUMN ${name} ${type}`);
  }
  const userCols = (await client.execute("PRAGMA table_info(users)")).rows.map((r) => r.name);
  if (!userCols.includes("email_notify")) {
    await client.execute("ALTER TABLE users ADD COLUMN email_notify INTEGER NOT NULL DEFAULT 1");
  }
  // doc_access and paper_access were used before there were roles. Only the step below still reads them.
  if (!userCols.includes("doc_access")) {
    await client.execute("ALTER TABLE users ADD COLUMN doc_access INTEGER NOT NULL DEFAULT 0");
  }
  if (!userCols.includes("paper_access")) {
    await client.execute("ALTER TABLE users ADD COLUMN paper_access INTEGER NOT NULL DEFAULT 0");
  }
  // 1 while someone still has the first password from their activation email. Desk opens after they choose their own.
  if (!userCols.includes("must_change")) {
    await client.execute("ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0");
  }
  // Where someone's access differs from their role (see roles.js). Before roles, only leads could be given certificates
  // and invoices, each in its own column. Those choices move here. Both steps together, so nobody can lose them halfway.
  if (!userCols.includes("access")) {
    await client.batch(
      [
        "ALTER TABLE users ADD COLUMN access TEXT NOT NULL DEFAULT ''",
        `UPDATE users SET access = CASE WHEN doc_access = 1 AND paper_access = 1 THEN '{"papers":true,"certificates":true}'
           WHEN doc_access = 1 THEN '{"certificates":true}' ELSE '{"papers":true}' END
         WHERE role = 'lead' AND (doc_access = 1 OR paper_access = 1)`,
      ],
      "write"
    );
  }
  const { rows } = await client.execute("SELECT COUNT(*) AS n FROM services");
  if (Number(rows[0].n) === 0) {
    await client.batch(
      SERVICES.map(([name, list], i) => ({
        sql: "INSERT INTO services(name, checklist, sort) VALUES(?,?,?)",
        args: [name, JSON.stringify(list), i],
      })),
      "write"
    );
  }
  return client;
}

// Connected and set up once per server, on first use (not at import, so building never touches the database).
const ready = () => (globalThis.__yenohDesk ??= prepare(connect()));

const plain = (rs) => rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, i) => [c, r[i]])));

export async function all(sql, ...args) {
  return plain(await (await ready()).execute({ sql, args }));
}
export async function get(sql, ...args) {
  return (await all(sql, ...args))[0] ?? null;
}
export async function run(sql, ...args) {
  const r = await (await ready()).execute({ sql, args });
  return { id: Number(r.lastInsertRowid ?? 0), changes: Number(r.rowsAffected) };
}

const result = (r) => ({ rows: plain(r), changes: Number(r.rowsAffected) });

// Several questions answered at once, all from the same moment. Only reads, so nobody has to wait for it.
export async function readAll(list) {
  return (await (await ready()).batch(list, "read")).map(result);
}

// All-or-nothing group of steps that other requests cannot interleave with.
//   await transaction(async (tx) => { await tx.run(...); const rows = await tx.all(...); });
export async function transaction(fn) {
  const tx = await (await ready()).transaction("write");
  const api = {
    all: async (sql, ...args) => plain(await tx.execute({ sql, args })),
    run: async (sql, ...args) => {
      const r = await tx.execute({ sql, args });
      return { id: Number(r.lastInsertRowid ?? 0), changes: Number(r.rowsAffected) };
    },
  };
  api.get = async (sql, ...args) => (await api.all(sql, ...args))[0] ?? null;
  // Many statements in one trip. An online database ends a transaction that takes longer than about 5 seconds.
  api.batch = async (list) => (await tx.batch(list)).map(result);
  try {
    const out = await fn(api);
    await tx.commit();
    return out;
  } catch (e) {
    await tx.rollback();
    throw e;
  } finally {
    tx.close();
  }
}
