# Yenoh Desk

Yenoh's internal desk for tasks, team and attendance. It runs at `desk.yenoh.in`, separate from the public website on `yenoh.in`.

## Run it on your computer

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:3100. The first visit asks you to create the owner account.

On your computer, data is saved in the file `data/desk.db`. Online, it is saved in a Turso database instead. Nothing in the code changes between the two: the app uses Turso when `TURSO_DATABASE_URL` is set, and the local file when it is not.

## Who can do what

The owner gives each person a role, when adding them or later on their page (**Team > People > Edit > Role & access**).

| Role | What they can use |
|---|---|
| Owner | Everything, also pay, offer letters, adding people, roles, services and settings. These are never part of another role |
| Manager | All tasks (give, check, approve, repeat), clients, leads, inbox, website samples, team and attendance |
| Sales | Leads, lead finder, inbox, clients and website samples. Can ask the team for work and follow it, without seeing other tasks |
| Developer | Own tasks, website samples, and the clients they work for |
| Designer, Video editor, Social media & ads | Own tasks, and the clients they work for with their files and links |
| Team member | Only My Day: own tasks and attendance |

- **Everyone** has My Day, attendance, their own pay, notifications and their account.
- **Single switches:** on a person's page the owner can switch each thing on or off, for example a designer who may also open website samples. Only the difference from the role is kept, so a changed role takes the rest along. The list of people shows it: `+ Website samples`.
- **The clients they work for** means a client with an open task or a repeating task for that person, or one finished in the last 60 days. They see the client's name, services, files and links and their own tasks there, never a phone number, an email or money.
- **Proposals and invoices** and **Certificates and letters** are not part of any role. The owner switches them on for a person.
- **AI helper:** every role has it once the owner opens it for the team, except Team member. See [AI helper](#ai-helper).
- **Asking for work** (Sales): they may change or take back what they asked for until someone starts on it, and get a message when it is approved.

For developers: `src/lib/roles.js` is the only place that decides. Pages call `requireCan("leads")`, everything else `can(user, "leads")`. It is checked on the server for every page, button and file, not only in the menu (`src/lib/menu.js`). `npm test` fails when a page or button does not check who is asking. In the database a Manager is still called `lead`.

## Logging in

- **New people.** When the owner adds someone under **Team > People**, Desk emails them their login and a first password. The owner can keep the password Desk suggests or type another. It is only for the first login: Desk then asks the person to choose their own, and nothing else opens before that. If the email cannot go out, the page says so, and the owner sets a password on the person's page and gives it to them. The first password is never written in the email list or the bell, and the database only has it in scrambled form. The list of people shows who has not logged in yet.
- **Email and password.** After 5 wrong tries Desk asks for a 5 minute wait.
- **Forgot password?** on the login page sends a link to choose a new password. It works once, for 30 minutes, and logs the person out on all their devices. Each person can ask 3 times an hour and 5 times a day. The page says the same thing whether or not the email has a login, so strangers cannot find out who works here. It needs email to be set up (see "Notifications"); without it, the owner sets a new password on the person's page under **Team**.
- **Sign in with Google** opens an account the owner already made, when the Google account has the same email. It never makes a new account. It works with Gmail and company Google accounts; other addresses use a password. The button shows once the two settings below are in Vercel.

### Switch on Sign in with Google

Do these steps yourself, with the Google account that should own this. It is free.

1. Open https://console.cloud.google.com, make a project called `Yenoh Desk`, and open **Google Auth Platform**. Choose **Get started**: app name `Yenoh Desk`, your email, audience **External**.
2. Under **Audience**, choose **Publish app**. Desk asks only for the email address, so Google does not need to check the app.
3. Under **Clients**, choose **Create client**, type **Web application**. Under **Authorized redirect URIs** add exactly:

   `https://desk.yenoh.in/api/auth/google/callback`
4. Copy the client ID and the client secret into the `yenoh-desk` project in Vercel (**Settings > Environment Variables**) as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Never put the secret in a chat, an email or GitHub.
5. Redeploy. The button is now on the login page.

## How work moves

A piece of work is a **job**, and a job has **steps**. A reel is Script → Shoot → Edit → Cover picture → Check → Client says yes → Post it, each with a person, a day and a time. Only one step is "now". When its person presses **Ready**, the next one gets a message and sees the link or note that was left for them.

- **Kinds of steps:** someone in the team makes something; a manager **checks** it; the **client says yes**. Checked work can be sent back to any step before it, with what has to change. When the client wants a change, that is a new round, and the page counts them. What others made stays ready.
- **The plan** of a service gives a new job its steps, the usual role for each one, and what the client has to send. Every service starts with a ready plan that fits its name; the owner can change it on **Work > Services**. The checklist of the service is ticked before the work goes to the check.
- **Days** are counted back from the due date, one step per working day, never on Sunday and never before today.
- **Nobody yet:** a step without a person waits with whoever gave out the job, until they pick someone.
- **Older tasks**, repeating tasks and tasks from the AI helper have two steps: Do it → Check. Nothing about them was changed.
- **Pressed too early?** The last step can be opened again until the next person begins, for two days.

For developers: the rules are in `src/lib/jobRules.js` (no database, tested in `tests/jobs.test.mjs`), saving is in `src/lib/jobs.js`, and the buttons are in `src/app/job-actions.js`. `tasks.status` and `tasks.assignee_id` always follow the current step, so other pages do not need to know about steps.

## New work from a message

Open **Work > Tasks** and type or paste in the line on top, or press **+ New work** and paste a client's WhatsApp message in English, Hindi or a mix. Desk makes a draft of every job in it, with the client, the steps, the people and the days, and shows what the client still has to send, with a WhatsApp message to ask for it. You can change everything; nothing is saved before **Give out**. Someone with more than 8 hours on one day shows as full, with the next free day.

Google's Gemini reads the message for people who may use the AI helper, with the same rules about names and numbers as below. For everyone else, and when Google is busy, Desk reads it by itself (`src/lib/workRules.js`). That understands less, so look a bit closer.

## The menu and the dashboard

The sidebar is in groups: **Work** (tasks, repeating tasks, services), **Sales** (leads, inbox), **Clients** (clients, proposals and invoices, website samples) and **Team** (people, attendance, pay, offer letters, certificates). Rest the mouse on a group and its pages slide open; they fold again when the mouse leaves the menu. Click a group to go to its first page. The small arrow opens and closes a group from the keyboard. On a phone, tap a group. Everyone sees only what their role can open, and a group with one page is shown as that page. To add a page to a group, edit `src/lib/menu.js`.

The dashboard is for the owner, managers and sales; everyone else starts at My Day. Each person sees only the parts for what they look after. The left side lists what needs that person: work to check, clients who have not answered for two days, leads to contact, emails to answer, sample feedback, selfies to check and their own tasks. The right side shows overdue work, the team, clients with overdue or no planned work, and the week ahead. Its numbers come from `src/lib/dashboard.js`.

## Clients and tasks

- **A client's page** shows everything in one place: call, WhatsApp and email buttons, open and finished tasks, who works on it, files and links, notes, website samples, and proposals and invoices for people who may see them. Call and WhatsApp use the first phone number in the box "Contact". Notes are only for people with **All clients**. Someone who works for the client sees a shorter page, without contact, notes and money.
- **Add client** (`/clients/new`) can give out up to 10 first tasks in the same go. The client and the tasks are saved together or not at all, and a name that already exists is refused.
- **Who does it:** Desk suggests someone whose role or job fits the service; if nobody fits, someone who did that service before. Of those, people on leave today come last, and whoever has the fewest open tasks comes first. You can always pick someone else. In a job with steps this is done for every step, with the role from the plan. The rule is `suggestPerson` in `src/lib/taskRules.js`.
- **Priority** is Normal, High or Urgent. Urgent work is on top of every list, also in My Day.
- **Comments** on a task are for whoever does it, whoever asked for it, and people with **All tasks**. The others who can open the task and have a part in it get a notification, no email.
- **Today** (`/tasks`) shows only what needs someone: what waits for you, what is stuck (late, on leave, something missing from the client) and what is with the client. The rest is folded under "Going fine".
- **Board** shows every job in five columns. With a mouse you can pull a card to another column; Desk asks first. **Search** there looks at the title, details, client, service and person, also in finished work. **Calendar** shows a month of due dates; click a day to add work for it. Sales finds only the work they asked for.

## AI helper

Click the Y in the corner and type what you want: "Add new client Royal Cafe. 5 posts by Friday and one opening reel, urgent", or "What is late?". Hovering the Y still shows the quick actions.

- **It never acts by itself.** Google's Gemini only reads the sentence and fills in a draft. Desk shows it, you can change every part, and only **Do it** saves. Desk asks for what is missing, such as a due date, and picks the person like on the normal forms.
- **It can** add a client, give out up to 10 tasks, and show tasks and who has how much work. It cannot change or delete what is in Desk, email clients, or touch money.
- **"Open inbox"** and other pages from the menu open at once, without Google.
- **Roles count.** Everyone gets only what they can do and see on their own pages. What Gemini answers is checked again on the server, both for the draft and at **Do it**.
- **What goes to Google:** the typed words and the names of the services. Phone numbers, emails and the names of clients and people that Desk knows are replaced by codes first (`[PHONE1]`, `[CLIENT5]`) and put back in Desk. A new client's name goes along, and so does a name that Desk does not recognise (only everyday words of it, several spelling mistakes, or Hindi or Punjabi letters). Tasks that are looked up never go out. This is Gemini's **free plan**: Google [may use it to improve its products and people may read it](https://ai.google.dev/gemini-api/terms). Desk stores who used it and when, not the words.
- **Cost:** nothing, as long as the key is from a Google project **without billing**. Google has a limit per day; after that the helper waits until the next day and the rest of Desk goes on. Google counts the free questions per model and its models are often overloaded, so Desk asks up to three, one after another (`MODELS` in `src/lib/helperRules.js`). Desk itself stops at 1,000 messages a month, and at 20 messages in 10 minutes for one person.

To switch it on: open [Google AI Studio](https://aistudio.google.com/api-keys), create an API key in a **new project** (not the one for Google Maps, which has billing), check that its plan does not say Paid, put it in Vercel as `GEMINI_API_KEY` and redeploy. It starts only for the owner; **Work > AI helper** opens it for the team or switches it off. Without the key, the Y works as before.

For developers: the model, the instructions and the checks are in `src/lib/helperRules.js`, finding names is in `src/lib/helperNames.js`, the call to Google is in `src/lib/helper.js`, and saving goes through `src/lib/newWork.js`, the same as the normal forms.

## Cleaning up tests (owner only)

Open **Account → Clean up tests** (there is also a link at the bottom of Clients and People). Tick the clients, people, tasks, repeating tasks and leads that were only a test. Desk then shows everything that will go, and lets you delete it after you download a backup.

- **What goes along:** a client takes its tasks and repeating tasks. A person takes the tasks they have, their attendance, selfies, login and unpaid pay. If one of those tasks is for a client you are keeping, Desk warns you first.
- **What stays:** website samples, emails in the Inbox, leads you did not tick, and tasks the person made for someone else (they move to your name).
- **Never deleted here:** the owner, anyone with a payment marked as paid, and anyone who worked on certificates or letters. For a person who really left, untick **Active** on their page instead.
- **The backup** is one file with everything that was deleted, without passwords, selfies or notifications. Desk has no button to put it back. If anything changes after you download it, Desk deletes nothing and asks you to look again.
- Nobody gets a notification or an email about a clean-up.

For developers: the rules are three lists in `src/lib/cleanup.js`. A new table that points at a client, person, task or lead must be added there; `npm test` fails until it is.

## Repeating tasks

Set a job once on the Repeating tasks page (under Work). Desk creates the task on every due day, from the service's current checklist. Online, a daily job (`vercel.json`) runs at 6:00 AM India time, so tasks are ready before anyone logs in. Desk also creates any that are due whenever someone opens it. After a long gap, only the last 7 days are created.

All dates and times use India time.

## Attendance with selfies

Everyone except the owner checks in and out on **My Day**. Each time, Desk opens the camera and takes a live selfie.

- **How it works:** tap Check in, look at the camera, tap Take photo, then Confirm. The camera switches off as soon as the photo is taken. The time is recorded by the server, not by the phone.
- **Only the live camera is used.** There is no way to pick a photo from the gallery.
- **If the camera is blocked or missing,** the person can continue without a photo. It is saved as **No photo** (in red) so the owner and managers can see it.
- **Who can see the photos:** the person in the photo, and whoever has **Team and attendance** (the owner and managers). On the **Attendance** page, click any box in the grid to see that day's photos, times and hours worked. Click a photo to open it larger.
- **Photos are deleted automatically after 90 days** (change this with `PHOTO_KEEP_DAYS`, between 7 and 365). The check-in and check-out times stay.
- **Tell your team** before you switch this on: say that a selfie is taken at check-in and check-out, who can see it, and when it is deleted.

A selfie alone shows that someone was in front of the camera at that time. It does not prove who it was. That is what the next section is for.

## Checking that it is really that person

1. **A reference photo for each person.** On the Attendance page, click **Use as reference** under a selfie you know is really them (for example, their first day in the office). Desk keeps a separate copy, so it stays after the selfie is deleted. Nobody can set their own. When a person is deactivated, their reference photo is deleted.
2. **Verify each day.** Beside the reference photo, the owner or a manager clicks **✓ Verified** or **✗ Not them** (with an optional note). The record shows who decided. Nobody can verify their own photo, so a manager's photo is checked by the owner or another manager. "Not them" tells the person and the other managers, and the grid shows a red mark. The person sees "Photo verified" or "Photo not verified" on My Day.
3. **The dashboard reminds you.** It shows how many selfies in the last 14 days have not been checked, with a button to go to them. The 9:30 AM team summary says the same.

### Let AI do the routine checking (optional)

Switch on the AI face check and most days verify themselves. The owner only looks at what the AI is unsure about.

- **How it works:** at check-in and check-out, Desk sends the selfie and the person's reference photo to Amazon Rekognition, which returns a similarity score. At or above `FACE_MATCH_AUTO` (default 95%), the day is marked **Verified by AI**. Anything lower, no clear face, more than one face, or an AI service problem leaves the day unchecked, and the owner and managers get a notification saying why.
- **The AI never rejects anyone and never blocks check-in.** It only decides between "sure" and "a person should look". A person's decision always wins over the AI.
- **Someone still sets the first reference photo.** The AI cannot know a reference photo is the right person, so the owner or a manager sets it once, in person if possible. Until then, the AI shows "No reference photo yet".
- **Limits:** face matching can be wrong, especially in poor light or with glasses, a mask or a new hairstyle. It cannot tell a live face from a photo held up to the camera. Keep reading the flagged photos.

To switch it on:
1. Create an AWS account at https://aws.amazon.com.
2. In AWS **IAM**, create a user for Desk that is allowed only the **`rekognition:CompareFaces`** action, then create an **access key** for it. Do not use your main AWS login.
3. In the Vercel project add `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_REGION` (`ap-south-1` is Mumbai), then redeploy. Optional: `FACE_MATCH_AUTO` and `FACE_MATCH_REVIEW`.
4. Rekognition is billed per image compared. For a team of 5 to 8 this should be well under a few US dollars a month, but check AWS's current pricing.

**Privacy:** switching this on sends your team's photos to Amazon. Tell your team first, get their agreement, and check AWS's settings about how it may use images.

## Notifications

Everyone has a **Notifications** bell in the sidebar with a count of unread items. When something new arrives while Desk is open, a pop-up slides in at the top right for about 3 seconds; clicking it opens the item. It stays while you point at it. More than 3 at once become one pop-up. Pay messages show only their title in the pop-up, never an amount. Desk asks for news every 30 seconds while its tab is on screen, and at once when you come back to the tab.

The page groups notifications by day and can show only unread ones or one menu group (Work, Sales, Clients, Team). The dot on the right marks one as read or unread without opening it. The icon and group of each kind are set in `src/lib/notices.js`.

People are told when:

- a task is given to them, or handed over to them (repeating tasks arrive as one combined message each morning)
- their work is sent back, with the note
- a step of theirs begins, because the one before is ready
- work is ready to be checked (whoever checks it, or the owner and managers), it can be shown to the client (whoever gave it out), when their own work is approved, and when work they asked for is ready
- a task of theirs is changed, deleted or given to someone else
- a lead is won or lost, or a client is added (everyone who looks after leads or clients), and when a document is issued, revoked or emailed (the owner)
- their role or password changes (a new person gets the activation email, see "Logging in")
- a new enquiry comes in from yenoh.in, a lead is given to them, or a lead's follow-up date has come (whoever has Leads)
- a new email arrives in the Inbox (bell only, no email), and every morning if emails are still waiting for an answer (whoever has Inbox)
- they have work due today or overdue (a reminder every morning at 9:30 AM India time), and whoever looks after tasks, leads, mail or the team gets one summary of their part

Notifications older than 60 days are cleared automatically.

### Email (optional)

Each notification can also be emailed. Each person can switch email off on their **Account** page. Without the settings below, Desk simply skips email and the bell still works.

1. Sign up at https://resend.com (the free plan is enough).
2. Add a sending domain. Use a subdomain such as `mail.yenoh.in`, so your normal `yenoh.in` email is not touched. Resend shows DNS records to add.
3. In Hostinger, open **Domains → yenoh.in → DNS records** and add the records exactly as Resend shows them. Then click **Verify** in Resend.
4. In Resend, create an **API key** with sending access.
5. In the Vercel project, add these settings (see `.env.example`), then redeploy:
   - `RESEND_API_KEY`: the key from step 4
   - `MAIL_FROM`: `Yenoh Desk <desk@mail.yenoh.in>`
   - `APP_URL`: `https://desk.yenoh.in`

If an email fails to send (for example the email service is down), the task and the bell notification are still saved, and the problem is written to the Vercel logs.

## Put it online at desk.yenoh.in

Your website is on Vercel, the code is on GitHub, and the domain is on Hostinger. Desk follows the same pattern, as its own project. You need to do the account steps yourself; each takes a few minutes.

### 1. Create the database (Turso)

1. Sign up at https://turso.tech (the free plan is enough) and create a database. Choose a region close to India.
2. Open the database and copy two values: its **URL** (starts with `libsql://`) and an **auth token** (use "Create token").

### 2. Put the code on GitHub

1. On GitHub, create a **new private, empty** repository called `yenoh-desk`. Do not add a README.
2. In a terminal inside the `desk` folder, run these one at a time (replace `YOUR-NAME`):

```bash
git init
```

```bash
git add .
```

```bash
git commit -m "Yenoh Desk"
```

```bash
git branch -M main
```

```bash
git remote add origin https://github.com/YOUR-NAME/yenoh-desk.git
```

```bash
git push -u origin main
```

The `.gitignore` already keeps your local data file and any secrets out of GitHub.

### 3. Create the Vercel project

1. In Vercel, choose **Add New → Project** and import `yenoh-desk`. Leave the settings as detected (Next.js).
2. Before deploying, add these **Environment Variables** (see `.env.example`):
   - `TURSO_DATABASE_URL`: the URL from step 1
   - `TURSO_AUTH_TOKEN`: the token from step 1
   - `CRON_SECRET`: any long random text (for example 40 random characters)
3. Click **Deploy**.

### 4. Create your owner account first

Open the address Vercel gives you (it ends in `.vercel.app`) and create the owner account **now, before adding the domain**. The very first visitor to an empty Desk becomes the owner, so do this before anyone else can find the address.

### 5. Connect desk.yenoh.in

1. In the Vercel project: **Settings → Domains → add `desk.yenoh.in`**. Vercel shows a DNS record to add, usually a CNAME.
2. In Hostinger: **Domains → yenoh.in → DNS / Nameservers → DNS records**, and add what Vercel shows. For a CNAME, the name is `desk` and the value is exactly what Vercel displays.
3. Wait a few minutes until Vercel shows the domain as valid, then open https://desk.yenoh.in.

### Good to know

- Vercel's free Hobby plan is meant for personal, non-commercial use. A business tool like Desk belongs on a paid Vercel plan.
- Local data (the `data` folder) is not copied online. Start fresh online, then add your real team, clients and services.
- Back up the Turso database from its dashboard, or use its backup features, before you rely on it.

## Certificates and letters

The **Documents** page makes Yenoh's certificates and letters as print-ready A4 PDFs:
**Choose template → Enter details → Preview → Issue → Download PDF**.

There are ten document types: Internship, Employment, Experience, Training, Completion, Appreciation, Recommendation, Achievement, Participation and Relieving. Each type shows only the details it needs.

### Who can do what

| Person | Can do |
|---|---|
| Owner | Everything, including templates, the logo and signature files, and default wording |
| People with **Certificates and letters** | Create, preview, issue, download and revoke documents (the owner switches this on under Role & access) |
| Everyone else, visitors | Nothing. They cannot open any document, template or file. |

All of this is checked on the server for every page, download and action, not only hidden in the menu.

### Adding an approved template (owner)

1. **Documents → Templates → Add a template.** Give it a name, choose the document type, and upload the `.html` file plus every file it uses (logo, signature, arrow artwork, watermark, fonts, CSS). Files are matched by name, so `assets/logo.png` in the HTML finds the uploaded `logo.png`.
2. In the HTML, put placeholders where details go: `{{recipient_name}}`, `{{role}}`, `{{department}}`, `{{start_date}}`, `{{end_date}}`, `{{issue_date}}`, `{{programme}}`, `{{responsibilities}}`, `{{achievement}}`, `{{description}}`, `{{body}}` (the full wording), `{{document_title}}`, `{{document_number}}`, `{{verify_url}}` and `{{qr_code}}`.
   If the design already has sample text instead (for example "John Doe"), use **Replace sample text** in the field mapping (`John Doe => recipient_name`). If the design has an empty QR box, give its CSS selector (for example `.qr-box`) as the **QR area**.
3. Add `data-yd-if="department"` to any line that should disappear when that detail is empty.
4. Check both previews: one with normal sample details and one with very long ones. Then click **Activate**.

To change a template later, click **Start a new version**. Each version is frozen once active. Every document remembers the version it used, and the PDF saved when it was issued never changes.

Uploads are cleaned before they are saved: scripts, frames, forms, event handlers and links to other websites are removed, and only images (PNG, JPG, WebP, SVG), fonts (WOFF, WOFF2, TTF, OTF) and CSS are accepted, up to 2 MB each. When a PDF is made, the template may load nothing from the internet except fonts from Google Fonts or Fontshare.

### Long names and text

Before showing a preview, Desk checks that every detail fits its space, stays on the page and does not cover the QR code, the signature or any part named under **Parts text must never cover**. Text that does not fit is made smaller, down to 55% of its designed size. If it still does not fit, the preview lists the problem and **Issue** stays locked until the text is shortened.

### Issuing, numbers and revoking

- Drafts can be edited and previewed as often as needed. A draft preview is marked **PREVIEW – NOT ISSUED** and has no number and no working QR code.
- **Issue** gives the next number for that type and year (for example `YEN-INT-2026-0001`), creates a secret verification link, and saves the final PDF with its SHA-256 fingerprint. File names look like `Yenoh_Internship_Certificate_Recipient_Name.pdf`.
- **Revoke** needs a reason, which stays private. The document stays in the history and its verification page says it is no longer valid.
- Everything is recorded with who did it and when: created, edited, issued, downloaded, revoked, and every template change.
- Tick **This is a demo or test** for practice records. They are marked DEMO on the PDF and on the verification page.

### The verification page

Each QR code opens `https://yenoh.in/verify/<code>`. The code is 144 random bits, so it cannot be guessed. The page shows Valid, Revoked or Not found, plus the recipient's name, document type, number, role or programme, period and issue date. It does not show the description, responsibilities, achievement text, department, revoke reason or who issued it. Search engines are told not to list it.

The signature is an image of a handwritten signature. The PDF is **not** digitally (cryptographically) signed; the verification page is how someone confirms it is genuine.

### Settings to add before going live

1. **Desk (Vercel project `yenoh-desk`):** add `VERIFY_BASE_URL` = `https://yenoh.in/verify`. PDFs are made with a built-in Chromium (`@sparticuz/chromium`); nothing else to install. Making a PDF needs about 1 GB of memory: in Vercel, **Settings → Functions**, set the memory to at least 1024 MB.
2. **Website (Vercel project for yenoh.in):** deploy the updated `next.config.mjs`. It passes `yenoh.in/verify/...` through to Desk. If Desk is ever at another address, set `DESK_URL` on the website project.
3. Then issue one demo document and scan its QR code with a phone.

On your own computer, PDFs are made with your installed Chrome or Edge. Set `CHROME_PATH` if it is not found by itself.

A sample template to copy from is in `samples/demo-template/`. It is marked DEMO and uses a fake signature.

## Offer letters, proposals, agreements and invoices

Each paper is made from the one before, so nothing is typed twice, and all of them stay linked:

- **Clients:** lead → proposal → agreement → invoice → payments → next month's invoice (**Clients → Proposals & invoices**, and on every lead and client page)
- **People:** offer letter → Desk login → pay → certificates (**Team → Offer letters**, owner only, because of the salary)

How it goes: fill in the draft and check the preview, then **Make it final**. It gets a number, a PDF that never changes and a private link (`/p/...`). The person opens the link without logging in, and accepts with their typed name, asks for a change, or says no. The answer, their name and the time are printed on the signed copy. An invoice link shows the UPI code and bank details. Desk never moves money: write payments down on the invoice.

- **Before the first one:** the owner fills in **Business details** (name, address, signature, bank or UPI, next invoice number). These live only in the database, never in the code.
- **Who:** the owner, and people with **Proposals and invoices** switched on under Role & access. Offer letters and business details are always owner only.
- **Changing a finished paper:** *Make a new version*. When the new one is final, the old one is cancelled, its link points to the new one, and payments move along.
- **Numbers:** `YEN-PRO-2026-0001`, `YEN-AGR-...` and `YEN-OFR-...` start again every year; invoices are one long row. Tests get `TEST-...` and can be deleted.
- **Late invoices:** a reminder the day after the date, then every Monday.
- **Not included:** GST tax invoices (GSTIN, HSN, CGST/SGST). The money is in whole rupees.

The rules are in `src/lib/papers/kinds.js`, the look in `draw.js` and the database work in `service.js`.

## Website samples (pages.yenoh.in)

Design samples for clients live in a separate GitHub repo, **yenoh-pages**, published by Vercel at `pages.yenoh.in`. Desk controls them on the **Website samples** page (owner, managers, sales and developers). Only people with all clients can email a sample to the client.

- **Add a sample:** put its folder in `yenoh-pages/public/sites/<name>/` (with an `index.html`) and push. After Vercel publishes it (about a minute), it shows up on the Samples page by itself. The link is `pages.yenoh.in/<name>`.
- **For each sample you can:** pick the client, pause the link, set a PIN, set a last day it works, add a private note, and archive it.
- **What the client sees:** the working site with a Yenoh bar on top: Desktop/Tablet/Mobile switch, **Feedback** (pin a note on any spot), **Approve**, and WhatsApp. Samples are hidden from Google.
- **What you see:** every visit (when, device, country), the notes, and the approval. Whoever has Website samples gets a notification when a sample is first opened, on every note, and on approval.
- **How it stays private:** pages.yenoh.in only sends a sample's files to a browser holding a pass from Desk. A pass lasts 2 hours, so a client who already has it open can keep viewing for up to 2 hours after you pause it.

Setup: set the same `PAGES_SECRET` (a long random text) in the Vercel settings of **both** Desk and yenoh-pages, and `PAGES_URL=https://pages.yenoh.in` in Desk. The steps for the pages project are in the yenoh-pages README.

## Leads

The **Leads** page (owner, managers and sales) holds everyone who may become a client.

- **Stages:** New, Contacted, Replied, In talks, then **Won** or **Lost** with a reason. A won or lost lead can be opened again.
- **Logging:** after a call, WhatsApp, email or meeting, write what happened and pick the next follow-up date. The first contact moves a new lead to Contacted by itself.
- **Follow-ups:** whoever handles the lead gets a reminder on the morning of the date. A lead nobody has taken reminds everyone who has Leads.
- **Won:** makes a client with the same contact and services, or links a client you already have.
- **Website enquiries** from the yenoh.in contact form appear as new leads. If that person already has an open lead, the message is added to it. "Join as Creative" applications are not leads, so the website does not send them here.

Setup: set the same `LEADS_SECRET` (a long random text) in the Vercel settings of **both** Desk and the website, then redeploy both. Without it, enquiries keep arriving by email and in the website admin as before.

## Lead finder

**Leads > Find leads** (owner, managers and sales) searches Google Maps for businesses, for example "Dentists" in "Ludhiana". Each result shows the phone, website and rating, and marks the ones with no website of their own.

- **Add to leads:** makes a lead for whoever clicked, with a follow-up tomorrow. If the business has its own website, Desk reads their name, phone and email from it. Check these before using them.
- **What is saved:** Google does not allow saving its names, phones or addresses, only an ID for the place. So a business without a website is saved as, for example, "Dentists in Ludhiana #42". Its lead page asks Google again and shows the phone and address. When you speak to them, write their name and number under **Edit details**.
- **No doubles:** businesses that are leads already are marked, and **Not a fit** is remembered for next time.
- **Limits:** one search shows 20 businesses, and **Show more** goes up to 60. Try smaller areas, such as "Model Town, Ludhiana", to find more.
- **Cost:** Desk stops after 900 searches and 900 look-ups a month (`FINDER_MONTHLY_LIMIT`). Google gives at least 1,000 of each for free every month. Set a limit in Google too, as below.
- **Contacting them:** call, WhatsApp or visit. Never email them from grow@yenoh.in first: Resend does not allow it and can close the account.

Setup:

1. Open https://console.cloud.google.com, make a project named `yenoh-desk`, and add a billing account. Google asks for a card even for free use.
2. In **APIs & Services > Library**, find **Places API (New)** and press **Enable**.
3. In **Google Maps Platform > Keys & Credentials**, create an API key. Under **API restrictions**, choose **Restrict key** and tick only **Places API (New)**.
4. In **Google Maps Platform > Quotas**, choose Places API (New) and set the per-day limit of Text Search and of Place Details to 30 each.
5. In Desk's Vercel settings, add the key as `GOOGLE_PLACES_KEY`, then redeploy.

## Inbox

The **Inbox** page (owner, managers and sales) shows mail sent to **grow@yenoh.in**, and answers it from the same address.

- **To answer / Answered / Done:** a mail waits in "To answer" until someone answers it or marks it done. If the person writes again, it comes back.
- **Answering:** the person gets a normal email from Yenoh <grow@yenoh.in>, in the same conversation. If Resend does not accept it, Desk says so and keeps the text, and trying again never sends it twice.
- **Leads:** mail from someone who is already a lead shows on that lead. When a lead in Contacted writes back, it moves to Replied. For anyone else, press **Make a lead**.
- **Website enquiries** also arrive here as mail. Answering one writes to the visitor.
- **Safety:** mails are shown as plain text, so pictures and scripts from strangers never run. A mail that fails the sender checks is marked "May be fake". Attached files are not checked for viruses, so open only what you expect.
- **Files** stay at Resend, which keeps them for a limited time (30 days on the free plan). Download what you need.
- **Only grow@ is saved.** Mail to any other yenoh.in address is ignored.
- **Not for cold email.** Resend does not allow it and can close the account. Use the Inbox to answer people who wrote first.

Setup:

1. In Resend, **API Keys > Create**: name it `desk-inbox`, permission **Full access**. Add it in Desk's Vercel settings as `RESEND_INBOX_KEY`.
2. In Resend, **Webhooks > Add**: URL `https://desk.yenoh.in/api/mail/webhook`, event **email.received** only. Copy its signing secret (starts with `whsec_`) into Vercel as `RESEND_WEBHOOK_SECRET`.
3. Redeploy Desk, open **Inbox** and press **Check for new mail** to load the mail Resend still has.

If a webhook call is ever missed, the daily morning job picks that mail up, or press **Check for new mail**.

## Pay

The **Pay** page (Team > Pay, owner only) works out what to pay, and keeps the record. **Desk never sends money.** The owner pays from their own UPI app or bank.

1. **Set up each person** (Pay > People): salary or stipend per month, or per work done for freelancers, and their UPI ID. Freelancers need no Desk login. Scan the ₹1 test QR first and check that the right name shows.
2. **Check:** the month opens with everyone's pay worked out. Someone who joined or left during the month gets their share of the days. Attendance is only a hint: leave is cut only when the owner types the days (one day is a 30th of the monthly pay).
3. **Approve**, then **pay** by scanning the QR, which has the name and amount filled in.
4. **Mark as paid** with the payment number. The person gets a pay slip (bell and email, or email only without a login), and sees it under **My pay**.

- A paid payment is locked. "Change to not paid" needs a reason and stays in the history. The same payment number cannot be used twice.
- The owner is reminded on the 1st, and from the 5th while someone is not paid (monthly pay is due by the 7th).
- **For your CA:** a file for Excel with everything paid in a tax year.
- Desk does not work out tax, PF or ESI. It only says when to ask the CA about TDS for people without a login or paid per work, and has a box for the tax amount the CA gives.
- The money rules are in `src/lib/payMath.js`. Run `npm test` after changing them.

## Auto emails

The **Auto emails** page (owner) lists every email Desk sends by itself, with a switch for each, today's count, and what was sent.

- **To your team:** new, changed, approved and sent-back work, reviews, reminders, leads, samples, clients, documents and account changes. On from the start. The bell always works, even when an email is off.
- **To people outside Yenoh:** thank-you for an enquiry, thank-you for a Join as Creative application, welcome for a new client (when a lead is Won), and a receipt when a sample is approved. **Off until the owner switches them on.** Send yourself a test first.
- **Only when someone presses Send:** the login for a new person, the link from "Forgot password?", a sample link, "your work is ready" when approving a task, and a certificate or letter with its PDF.

How it stays safe:

- **Sent from** `hello@` on the domain in `MAIL_FROM` (mail.yenoh.in), not from grow@. Replies go to grow@, so they land in the Inbox.
- **Nothing a visitor typed** is ever put in an automatic email, so the forms cannot be used to send someone else's words or links.
- **One a day:** the same automatic email never goes to one address twice in 24 hours.
- **Daily limit:** Resend's free plan allows 100 emails a day, sent and received together, and every recipient counts. Automatic mail stops at 80, so answers from the Inbox still go out. At most 30 a day go to people outside. On a paid Resend plan, set `EMAIL_DAILY_LIMIT` in Vercel to the new daily number.
- **Only people who wrote first or are clients.** Resend does not allow mail to people who did not ask for it.

To see mails that came back or were marked as spam, open the Desk webhook in Resend and also tick **email.bounced** and **email.complained**.

## Changing the services and checklists

The owner edits them on the **Services** page. The starting list in `src/lib/db.js` is loaded only into an empty database.

### Task attachments

When creating work in **Work → New**, each task has its own instructions and file picker. Choose up to five supported document, ZIP/archive, image or media files (25 MiB per file; 50 MiB per task). A task is only created once its selected uploads have completed; multiple tasks keep separate file lists. Open the individual task from Work or My Day to view instructions, steps, comments and download its files.

The chunks are stored in Desk's existing private database; no public file links or additional storage configuration are required. Downloads require the same task access as the task page and are sent as attachments, not executed as web pages. Abandoned uploads expire after 24 hours, and deleting a task deletes its files. The test-data cleanup backup includes file metadata, not file content. This small-file feature is intended for briefs and reference assets, not large raw video or project archives.
