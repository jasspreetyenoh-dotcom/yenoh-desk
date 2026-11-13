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

| Access | Can do |
|---|---|
| Owner | Everything: team, services and checklists, clients, tasks, repeating tasks |
| Lead | Create and assign tasks, review work, repeating tasks, clients, correct attendance |
| Member | Check in and out, see only their own tasks, tick the checklist, submit for review |

## How a task moves

To do → In progress → In review → Done. A member cannot submit until every checklist item is ticked. Sending work back unticks the checklist and shows your note to the member.

## Repeating tasks

Set a job once on the Repeating page. Desk creates the task on every due day, from the service's current checklist. Online, a daily job (`vercel.json`) runs at 6:00 AM India time, so tasks are ready before anyone logs in. Desk also creates any that are due whenever someone opens it. After a long gap, only the last 7 days are created.

All dates and times use India time.

## Attendance with selfies

Team members and leads check in and out on **My Day**. Each time, Desk opens the camera and takes a live selfie.

- **How it works:** tap Check in, look at the camera, tap Take photo, then Confirm. The camera switches off as soon as the photo is taken. The time is recorded by the server, not by the phone.
- **Only the live camera is used.** There is no way to pick a photo from the gallery.
- **If the camera is blocked or missing,** the person can continue without a photo. It is saved as **No photo** (in red) so the owner and leads can see it.
- **Who can see the photos:** the person in the photo, the owner and the leads. On the **Attendance** page, click any box in the grid to see that day's photos, times and hours worked. Click a photo to open it larger.
- **Photos are deleted automatically after 90 days** (change this with `PHOTO_KEEP_DAYS`, between 7 and 365). The check-in and check-out times stay.
- **Tell your team** before you switch this on: say that a selfie is taken at check-in and check-out, who can see it, and when it is deleted.

A selfie alone shows that someone was in front of the camera at that time. It does not prove who it was. That is what the next section is for.

## Checking that it is really that person

1. **A reference photo for each person.** On the Attendance page, click **Use as reference** under a selfie you know is really them (for example, their first day in the office). Desk keeps a separate copy, so it stays after the selfie is deleted. Nobody can set their own. When a person is deactivated, their reference photo is deleted.
2. **Verify each day.** Beside the reference photo, the owner or a lead clicks **✓ Verified** or **✗ Not them** (with an optional note). The record shows who decided. Nobody can verify their own photo, so a lead's photo is checked by the owner or another lead. "Not them" tells the person and the other managers, and the grid shows a red mark. The person sees "Photo verified" or "Photo not verified" on My Day.
3. **The dashboard reminds you.** It shows how many selfies in the last 14 days have not been checked, with a button to go to them. The 9:30 AM team summary says the same.

### Let AI do the routine checking (optional)

Switch on the AI face check and most days verify themselves. The owner only looks at what the AI is unsure about.

- **How it works:** at check-in and check-out, Desk sends the selfie and the person's reference photo to Amazon Rekognition, which returns a similarity score. At or above `FACE_MATCH_AUTO` (default 95%), the day is marked **Verified by AI**. Anything lower, no clear face, more than one face, or an AI service problem leaves the day unchecked, and the owner and leads get a notification saying why.
- **The AI never rejects anyone and never blocks check-in.** It only decides between "sure" and "a person should look". A person's decision always wins over the AI.
- **Someone still sets the first reference photo.** The AI cannot know a reference photo is the right person, so the owner or a lead sets it once, in person if possible. Until then, the AI shows "No reference photo yet".
- **Limits:** face matching can be wrong, especially in poor light or with glasses, a mask or a new hairstyle. It cannot tell a live face from a photo held up to the camera. Keep reading the flagged photos.

To switch it on:
1. Create an AWS account at https://aws.amazon.com.
2. In AWS **IAM**, create a user for Desk that is allowed only the **`rekognition:CompareFaces`** action, then create an **access key** for it. Do not use your main AWS login.
3. In the Vercel project add `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_REGION` (`ap-south-1` is Mumbai), then redeploy. Optional: `FACE_MATCH_AUTO` and `FACE_MATCH_REVIEW`.
4. Rekognition is billed per image compared. For a team of 5 to 8 this should be well under a few US dollars a month, but check AWS's current pricing.

**Privacy:** switching this on sends your team's photos to Amazon. Tell your team first, get their agreement, and check AWS's settings about how it may use images.

## Notifications

Everyone has a **Notifications** bell in the sidebar with a count of unread items. Clicking a notification opens the task. People are told when:

- a task is given to them, or handed over to them (repeating tasks arrive as one combined message each morning)
- their work is sent back, with the note
- someone submits work for review (the owner and leads are told)
- they have work due today or overdue (a reminder every morning at 9:30 AM India time), and the owner and leads get one team summary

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

## Changing the services and checklists

The owner edits them on the **Services** page. The starting list in `src/lib/db.js` is loaded only into an empty database.
