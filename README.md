# Pilot Jobs – setup guide

A browser-based job tracker and booking checklist for a freelance pilot. It works on a phone and a laptop, puts jobs on a Google Calendar, and keeps its records in a Google Sheet. There are no servers to run and nothing to pay for.

This guide does two jobs: it tells you **what to do**, and for each step it explains **what is happening and why**, so you can understand the setup rather than just follow it.

**Files in this package**

| File | Where it goes |
|---|---|
| `Code.gs` | Google Apps Script (the "backend": talks to Calendar, Sheets and Gmail) |
| `appsscript.json` | Google Apps Script (its settings file, called the "manifest") |
| `index.html` | A web host such as GitHub Pages (the "page" people look at) |
| `GAR_Template.xlsx`, `invoice-template.xlsx`, `pilot-jobs-import-template.xlsx`, `manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon.svg` | The same web host, in the same folder as `index.html` (the app's icon and name; see "Customising the icon") |
| `logo.svg` | Nowhere: the editable master of the logo |
| `preview.html` | Nowhere – open it to look at the layout with sample data, no setup needed |

---

## 1. How it fits together

```
  His phone / laptop                     Apps Script "backend"                   Google
 ┌─────────────────────┐   HTTPS POST   ┌────────────────────────┐            ┌─────────────┐
 │  index.html         │ ─────────────▶ │  Code.gs               │ ─────────▶ │ Calendar    │
 │  (the page, hosted  │                │  1. checks the passcode│            │ Sheet (data)│
 │   on GitHub Pages)  │ ◀───────────── │  2. runs the request   │ ◀───────── │ Gmail       │
 └─────────────────────┘   JSON reply   │  runs AS THE PILOT     │            └─────────────┘
                                        └────────────────────────┘
```

**Two halves, deliberately separate**

- The **page** (`index.html`) is just a file on ordinary web hosting. It draws the screens and remembers nothing about jobs itself.
- The **backend** (`Code.gs`) is a Google Apps Script "web app". It does everything that needs Google: creating calendar events, saving rows in the Sheet, sending emails. It runs *as the pilot*, using his permissions.
- They talk by sending small messages. The page sends a request like `{"fn": "getAll", "args": [], "key": "<passcode>"}` and the backend answers with data in the same JSON text format.

**Why not let Google serve the page too?** That was the first design, and it breaks for anyone signed in to several Google accounts: Google opens the app as whichever account is first in the browser, and shows "Sorry, unable to open the file at present". When the page lives elsewhere and sends its requests *without* Google cookies, Google never sees which accounts are signed in, so the problem can't occur.

**Why a passcode?** To work without a Google sign-in, the backend has to accept requests from anyone who has its address ("Who has access: Anyone"). Since it runs as the pilot, that would let anyone with the address read and change his calendar. The passcode is the lock: every request must include it, and the backend refuses anything without it. Make it long (see step 5).

**Words you'll meet**

| Term | Meaning |
|---|---|
| **Web app / deployment** | A published copy of an Apps Script project that has a web address and answers requests. |
| **Script property** | A saved setting for a script that isn't written in the code. We keep the passcode there so it never appears in the code you paste around. |
| **Static hosting** | A service that just serves files unchanged (here, `index.html`). No code runs on it. |
| **localStorage** | A small store inside the browser. Each device keeps the server address and passcode there after you connect. |
| **fetch** | The browser's built-in way for a page to send a request and read the reply. |
| **CORS / preflight** | The browser's safety rules for one website calling another. The page sends its requests as plain text so no "permission check" is needed first, which Apps Script can't answer. |

---

## 2. Setup

You'll do three things: **A.** publish the backend, **B.** host the page, **C.** connect each device. Allow about 20 minutes.

> **Which Google account?** The one that will own the calendar and data: the pilot's own account for real use, or your own account while testing. The backend runs as that account.

### A. Publish the backend (Apps Script)

**1. Create the project.** Go to <https://script.google.com> → **New project**, and name it "Pilot Jobs".
*What this does:* a script project is a container for code that runs on Google's servers, tied to your account.

**2. Paste the code.** Replace everything in `Code.gs` with the `Code.gs` from this package. If an earlier version of this project had a file called `Index` (an HTML file), delete it – it isn't used any more.
*What this does:* this is the backend described above. It also no longer serves any page, which matters for security: a page served from here would run as the pilot for anyone who opened it, bypassing the passcode.

**3. Paste the settings file.** Project Settings (gear icon) → tick **Show "appsscript.json" manifest file in editor** → go back to the editor, open `appsscript.json` and replace its contents with the one from this package.
*What this does:* the manifest holds the project's settings. Two lines matter: `"executeAs": "USER_DEPLOYING"` (run as the pilot) and `"access": "ANYONE_ANONYMOUS"` (reachable without a Google sign-in; the passcode protects it). The time zone is set to Europe/London; change it if needed.

**4. Review the settings (optional).** At the top of `Code.gs` is a `CONFIG` block: calendar name, email on/off, reminder times and so on. For now only `APP_URL` matters, and you'll fill that in after step 9.

**5. Set the passcode.** Project Settings → **Script properties** → **Add script property**. Property: `API_PASSCODE`. Value: a long passphrase – at least 16 characters, for example four random words with spaces or hyphens. Save.
*What this does:* the backend compares every request's passcode with this value. Anyone who can guess it gets full access, so don't reuse a password from elsewhere. After 10 wrong guesses in a row, *every* request (even the right passcode) is refused for 5 minutes, so guessing is hopeless against a long passphrase. (The trade-off: someone who knew the address could keep him locked out by spamming wrong guesses. That annoys but doesn't expose anything.)

**6. Run setup once.** In the editor choose the `setup` function in the toolbar and click **Run**. Google asks for permissions (Calendar, Sheets, Gmail). On the "Google hasn't verified this app" screen choose **Advanced → Go to Pilot Jobs (unsafe)** – it's your own script. When it finishes, open **Execution log** and check it says the passcode is set.
*What this does:* it asks you to approve what the script may do, then creates a calendar called "Pilot Jobs" and a spreadsheet called "Pilot Jobs – data" in the account. The warning appears only because you wrote the script yourself and haven't submitted it to Google for review.

**7. Deploy it.** **Deploy → New deployment** → click the gear next to "Select type" → **Web app**. Set *Execute as:* **Me**, *Who has access:* **Anyone**. Click **Deploy**, then **copy the Web app URL** (it ends in `/exec`).
*What this does:* it publishes a copy of the code at a public address. "Execute as: Me" means the code runs with your permissions. "Anyone" means no Google sign-in is needed to call it.
Some Google Workspace (work/school) accounts don't allow "Anyone". If the option is missing, use a personal Gmail account.

**8. Quick check (optional).** Open the URL in a **private window**. You should see a short message beginning `{"ok":true,"app":"Pilot Jobs API"…`. It shows no data. (Use a private window for this check only, because a normal window with several accounts signed in can trigger the "unable to open the file" error on this simple check. The page itself doesn't have that problem.)

### B. Host the page

The page is a single file, so any static host works. GitHub Pages is free:

**9. Create a repository.** On github.com: **New repository**. Name it, for example, `pilot-jobs`. Choose **Public**.
*Why public?* Free GitHub Pages needs it. That's fine here, because `index.html` contains no secrets: no address, no passcode, no data. Each person types those in on their own device.

**10. Upload the page.** **Add file → Upload files** → drag in `index.html`, **`GAR_Template.xlsx`, `invoice-template.xlsx`, `pilot-jobs-import-template.xlsx`, the icon files and `manifest.webmanifest`** (you can select them all at once) → **Commit changes**. They must sit in the same place as `index.html`.

**11. Switch on Pages.** **Settings → Pages**. Under *Build and deployment*, Source: **Deploy from a branch**; Branch: **main**, folder **/(root)**; **Save**. After a minute or so the page shows its address, like `https://yourname.github.io/pilot-jobs/`. That is the app's address.
*What this does:* GitHub now serves your `index.html` over HTTPS at that address. HTTPS matters because it encrypts the passcode in transit.

*Alternatives:* Netlify (drag-and-drop a folder containing `index.html`) and Cloudflare Pages work the same way, and both can host from a private repository.

**12. (Optional) Make "Open checklist" links work.** In `Code.gs`, set `APP_URL: 'https://yourname.github.io/pilot-jobs/'`, then redeploy (see "Updating", below). Calendar events and emails will then link straight to the job.

### C. Connect each device

**13.** Open the page address on the phone or laptop. The first time, it shows a **Connect** screen: paste the **Server address** (the `/exec` URL from step 7) and the **Passcode**, then tap **Connect**.
*What this does:* the page saves both in that browser's localStorage and uses them for every request. Anyone who can use that browser can use the app, so don't connect a shared computer. **Disconnect this device** (at the bottom of the job list) forgets them.
The page refuses any address that isn't a `script.google.com … /exec` address, so a mistyped or malicious address can't receive the passcode.

**14.** Bookmark it. On the Pixel in Chrome: ⋮ menu → **Add to Home screen** (or **Install app**, if Chrome offers it) for an app icon that opens full-screen. Repeat step 13 on each device. If you added the shortcut before the icon files were uploaded, remove it and add it again, because phones remember the old icon.

### Updating later

- **Changed `Code.gs`:** paste it in, then **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The address stays the same. Without a new version, the live app keeps running the old code – the most common reason a change "doesn't work".
- **Changed `index.html`:** on GitHub open `index.html` → upload the new file over it (**Add file → Upload files**, same name). Wait a minute, then refresh the page (on a phone, close and reopen it or clear the site's data if it still looks old).
- **Changing the passcode:** edit the script property. Each device gets the "passcode wasn't accepted" screen next time and asks again.

**Customising the icon.** The icon is a round heading-indicator dial (white compass ticks, orange heading marker and tick) in a navy bezel on sky blue. `logo.svg` is the master: open it in a text editor or a vector tool such as Inkscape or Figma to change the colours (the two sky-blue stops in `<linearGradient>`, `#FF8A1F` for the marker and tick, `#14365C` for the bezel, `#58B8F2` → `#2A86DA` for the dial face) or the shape. Then re-export the PNGs at 512×512, 192×192 and 180×180 (keep the artwork inside the central 80% so Android's circle crop doesn't clip it), keep the same file names, and upload them over the old ones. To change the name shown under the icon, edit `name` and `short_name` in `manifest.webmanifest` (keep `short_name` under about 12 characters). The same two colours appear as `theme_color` and `background_color` there and in `index.html`'s `theme-color` tag.

---

## 3. Troubleshooting

| What you see | Likely cause and fix |
|---|---|
| "The server's reply wasn't what I expected…" | The address is wrong, not ending in `/exec`, or the deployment's access isn't **Anyone**, or the deployment is older than your changes. Check **Manage deployments**. |
| "Couldn't reach the server" | No internet, or the address has a typo. |
| "That passcode wasn't accepted" | Typo, stray space, or the property isn't named exactly `API_PASSCODE`. |
| "Too many wrong attempts" | Wait five minutes. |
| "The server has no passcode yet" | The `API_PASSCODE` script property is missing (step 5). |
| Connect screen says "doesn't look like a Pilot Jobs server address" | Paste the web app URL from step 7 (`https://script.google.com/macros/s/…/exec`), not the editor's address and not a `/dev` address. |
| Changes to `Code.gs` have no effect | You need a **New version** in Manage deployments. |
| Page looks out of date after an update | Refresh; GitHub Pages can take a minute or two. |
| No calendar reminders on the phone | The "Pilot Jobs" calendar must be ticked in the Google Calendar app and its notifications enabled. |
| "Authorization is required" in Apps Script | Run `setup` once (step 6) and approve the permissions. |

---

## 4. What the app does

| Step | What happens |
|---|---|
| **Quick add** | Tap **+ New job**. By default it's the quick tentative form: type whatever is known (notes, route, dates, times) and save; it goes on the calendar in orange. Tick **Confirmed flight** at the top to switch to the full confirmed form (title, route, dates and times, notes, plus outbound/return flights, accommodation, legs with destination and filing rules, and after-job tasks); it's saved straight to green. Nothing is saved until you tap Save. |
| **Calendar** | The overall job time shows **in the app only**. The *Pilot Jobs* calendar holds just the **flight legs** (orange while tentative, green once confirmed), **travel** to / from / between jobs, **accommodation**, and the GAR deadline reminders. A summary email is sent to him when a job is created. |
| **Confirm** | The event turns **green** (and loses the TENTATIVE prefix) and the checklist appears with a **Next up** prompt. |
| **Checklist** | 1. Flights you operate – per leg: flight plan created, flight plan filed, GAR submitted (UK and/or French), handling/fuel/permits · 2. Outbound / return travel – booking and check-in for each commercial flight · 3. Accommodation (as many stays as needed; enter the check-in date and the number of nights, default 1, and the check-out date is worked out). Where a leg needs no GAR, just tick it as done. · 4. Post-flight tasks: send invoice, invoice paid, log expenses, expenses paid, plus your own tasks. "Next up" and the To do tab's *By task* view follow this order. |
| **Accommodation on the calendar** | Once a job is **confirmed**, each stay with a check-in date appears as an all-day event across its nights (🏨 Hotel name (2 nights)), in green, with the booking reference in the description and "- to book" in the title until it is ticked as booked. It is shown as free time so it never blocks anything. Nothing is added while a job is tentative, since nothing is booked yet. It updates when the stay changes and is removed if the stay is deleted or the job cancelled. |
| **To do tab** | Every outstanding checklist item across confirmed jobs, sortable **by date** or **by task** (e.g. all hotel bookings together). Items can be ticked straight from the list. |
| **GAR rules** | Worked out from the **From** and **To** ICAO codes (**EG…** = UK, **LF…** = France). A **UK GAR** is needed when the flight goes into or out of the UK, and must be submitted **at least 2 hours before departure**. A **GENDEC** is needed when it goes into or out of France: **24 hours** before departure on a weekday, **48 hours** if the departure is on a weekend (weekday taken in Paris time). Guernsey, Jersey, the Isle of Man and Northern Ireland are *not* the UK, so a flight between them and the rest of the UK needs a UK GAR, and so does a flight between two of them (for example Jersey to Northern Ireland; Jersey to Guernsey needs none). UK to France needs both. Flights within the UK or within France need none (tick it as done). There is no flight plan rule: the flight plan steps are plain tick-boxes. **Flight time** is shown beside the arrival time on each leg (both times are UTC; an arrival earlier than the departure means the next day). A leg’s arrival time starts as one hour after the departure time (you can change it). **Crew:** if nobody is chosen on a leg, **Russell Anthony Whitbread (Pilot/PIC)** is used (add him under People as *crew*, surname WHITBREAD, forenames RUSSELL ANTHONY; otherwise the first crew member in the list is used). **GENDEC:** on a leg that needs one, **Create GENDEC (PDF)** makes a one-page GENDEC (landscape A4): the French airport, departure and arrival airports, dates and **local times** (UTC in brackets), aircraft registration and type, the **operator** (the aircraft's client), the aircraft's **maximum take-off weight** in kg and lb, private-flight tick, your contact details and a table of every crew member (the first is shown as Pilot/PIC) and passenger with date and place of birth, nationality and document type, number and expiry. The goods box is left blank for you to fill in. The **Reason for visit** on the UK GAR is filled in for you: **Based** when the leg ends at the aircraft's base, otherwise **Short Term Visit** (you can override it in the leg's GAR box). In **Setup → Aircraft**, set the aircraft's **Base** (ICAO airport); each aircraft is linked to a **client** (a client can have several aircraft) and has a max take-off weight: type it in kg or lb and the other is worked out. |
| **Deadline alerts** | The app shows each GAR status live (submit now / overdue) and a red banner on the Active and To do tabs when a deadline is within 24 h or has passed. The calendar gets a red **DEADLINE** event (UK GAR: popups 4 h and 2.5 h before departure; GENDEC: popups 24 h, 6 h, 1 h and 15 min before, plus one email at 24 h). Ticking the box removes them. |
| **Commercial flights** | Enter a departure time on a flight and it gets its own **blue** calendar event with reminders **24 h, 4 h and 2 h before** (popups, plus emails at 24 h and 2 h). Untick "Commercial flight" for trains/driving. |
| **Import from a spreadsheet** | On the Active tab, tap **Import jobs from a spreadsheet**. Download `pilot-jobs-import-template.xlsx`, fill in one row per flight leg (job title, status, date, departure time in UTC, From and To ICAO codes), then choose the saved .xlsx or .csv. You get a preview (problem rows are listed and skipped, jobs that already exist are unticked) and nothing is saved until you tap Import. Confirmed jobs get the full checklist with the legs filled in, so GAR countries and deadlines follow from the airports; tentative jobs keep the legs in their notes. Google Sheets users download the sheet as .xlsx first. The file is read in the browser (the reader library is loaded from cdnjs when first needed); only the finished jobs are sent to your script. **Upload `pilot-jobs-import-template.xlsx` to GitHub Pages next to `index.html`.** |
| **Travel to / from the job** | Each outbound/return item has a **Travel by** choice: **Flight** (booking task, check-in task, 24 h / 4 h / 2 h check-in reminders), **Train** or **Other** (booking task and a calendar event with one reminder 2 h before; change `TRAVEL_REMINDER_MINUTES` in `Code.gs`), or **Driving** (e.g. driving to the departure airport: no booking or check-in task). For driving, enter **Set off at** and **Drive time (hh:mm)**; the whole drive (e.g. 07:00–10:00 for a 3 h drive) is blocked out on the calendar as a busy event with a reminder 60 min before (`DRIVE_REMINDER_MINUTES`). With a set-off time but no drive time, 1 h is blocked as a placeholder. Older items marked "not a commercial flight" become **Other**. |
| **People, aircraft and GAR files** | Tap **Setup** at the bottom of the Active tab (People, Aircraft, GAR, Clients and Invoicing tabs). Add the **aircraft** (registration, type, base, owner, reason for visit), the **people** (crew such as the pilot, and passengers: names, date and place of birth, nationality, travel document, expiry, address) and the **GAR details** (the contact number and address printed on every GAR). For each passenger you can tick the aircraft they **regularly fly on**: on a leg that uses that aircraft they are listed first (under "Regulars on G-ABCD"), then everyone else A to Z. On each leg choose the aircraft, the arrival time (UTC), crew and passengers, then tap **Create GAR file** to download the Home Office form filled in, ready to check and submit. The file is made in the browser by filling in the original `GAR_Template.xlsx`, so its dropdowns and rules are untouched. **Upload `GAR_Template.xlsx` to GitHub Pages next to `index.html`** (and replace it when the Home Office publishes a new version). The page asks for what is missing (e.g. an arrival time) and warns about expired documents. In the People list, a passport past its expiry date is flagged **EXPIRED**, and one expiring within 7 months is flagged **EXPIRES WITHIN 7 MONTHS**. Legs need a UK airport at one end (EG...). |
| **Where passenger data is kept** | In two extra tabs (**People** and **Aircraft**) of your own *Pilot Jobs - data* spreadsheet in your Google account, and the GAR contact in a script property. It is only sent to the page when something needs it, passport numbers are only shown in part in lists, and nothing is put in emails. Keep that spreadsheet private (don't share it), use Google 2-step verification, and delete people you no longer need (People → open the person → Delete). The app's passcode is the only lock on the web page itself, so choose a long one. |
| **Clients and your invoicing details** | **Setup → Clients**: add each client (name, email, address, **their day rate** – it differs by client – and optionally their own payment terms). **Setup → Invoicing**: your business name (e.g. Indah Air Limited) and address, **company number** (shown on invoices), bank details (account name, sort code, account number), payment terms (default 30 days), and **the email address invoices are sent to** (yours – blank means the Google account that runs the script). No VAT is added. Pick the **Client** on each job. |
| **Invoices** | Open a job → **Create invoice for this job** (or **Invoices tab → + New invoice**). The day-rate line is pre-filled (days of the job × that client's day rate; change the client on the invoice and the rate follows, while a rate typed by hand is left alone); add other fee lines and **expenses passed on to the client**. **One invoice can cover several jobs:** use *Add the days of another job* and its days are added; sending or paying the invoice ticks the task on every job it covers. The **reference is made for you**: the client's initials and the invoice date as ddmmyy (Dawson Wam, 31 March 2026 = DW310326; a "-2" is added if the same client already has one that day). The fee lines are **one per day worked** (the days the legs are flown, otherwise each day of the job), each with a date, at that client's rate. **Download Excel invoice** fills in `invoice-template.xlsx` (see below) and **Email me this invoice** attaches that Excel file; without the template both fall back to the PDF. **Download PDF** gives the invoice with your name, address, bank details and due date. **Email me this invoice to check and forward** sends the PDF to **your** address with a ready-written message to the client; **nothing goes to the client until you forward it**. Then tap **I've sent it – mark as sent**: that ticks *Send invoice* on the job and starts the due-date clock. **Mark as paid** ticks *Invoice paid*. Once issued an invoice can't be edited – void it and make a new one. The **Invoices tab** groups them Overdue / Awaiting payment / Drafts / Paid. |
| **Chasing payment** | An issued invoice past its due date appears on the **To do tab** ("Chase payment: INV-0001") unless you've already had a reminder in the last 7 days. **Email me a reminder to forward** sends you a message to forward to the client: friendly if under 14 days late, firmer at 14–29 days, and a final notice from 30 days. Again, nothing goes to the client automatically. |
| **Bulk-add people from the UK GAR site** | **Setup → People → Bulk-add from a GAR people file (CSV)**. Pick the file you downloaded from the GAR service's people list (columns First Name, Last Name, Gender, DoB, Nationality, Doc Type, Doc Number, Doc Expiry, Doc Issuing State, Type; comma, semicolon or tab separated all work). A preview shows how many are new and how many are already saved. People already saved are **only topped up where blank, never overwritten**, so places of birth, addresses and regular aircraft you entered stay. "Captain" and any non-passenger type become crew. The file has **no place of birth or address**, so add those for each new person; the GAR form needs them. |
| **Dark mode** | Tap the round **moon / sun button** at the top of the Jobs screen to switch between dark and light. It starts from the phone's own setting and then remembers your choice on that device. |
| **Date clash warnings** | When a job's dates overlap another active job you get a warning, never a block. **Two confirmed jobs** overlapping: a firm red warning (and a question before saving or confirming). **Anything involving a tentative job**: a gentle "heads-up" only, since holding two tentative dates is normal. It shows as a banner on the job and the new-job page, updating as you change the dates, and as a small tag on the Active list. Jobs without times count as all day; a job with only times compares the times, so a morning and an evening job on the same day are fine. A **drive** that starts the evening before (or finishes late) counts as part of the job. Archived jobs are ignored. |
| **Dates can't run backwards** | A job can't be saved (new or edited, tentative or confirmed) if it **ends before it starts**, including the same day with an end time earlier than the start time. Travel that arrives before it departs and accommodation that checks out before it checks in are refused too. The red banner says exactly what is wrong, the Save button shows the reason, and an existing job simply isn't saved until it's fixed (the status chip says *Not saved*). The server checks as well, so the rule holds even if the page is out of date. |
| **Warning for jobs in the past** | Entering a job whose dates have already passed shows an amber warning, and saving it asks *"Save it anyway?"* (for example when logging a flight you flew, as a record). Confirming a past job says so in the confirmation box. For an existing job the warning appears only when you change its dates, because a finished job still waiting for its invoice is perfectly normal. |
| **Several legs on a tentative job** | A tentative job has a **Legs (optional)** section on the new-job page and the job page. Each new leg starts where the last one ended, on the same day, and the *Route / locations* text fills itself in from the legs (unless you've typed your own). The destination country is worked out for the GAR rule. Tentative legs create **no** deadline reminders; when you confirm the job they carry over and the rest of the checklist (travel, accommodation, post-flight tasks) is added around them. Each leg also has an optional **arrival time (UTC)**. Every leg with a departure time appears on the calendar as its own block from departure to arrival (an hour is blocked if no arrival time is entered), **orange while tentative and green once confirmed**, shown as busy so the time between legs and between jobs is visible. The same events carry over on confirming and are removed if the job is cancelled or the leg deleted. |
| **Duplicate a job** | Open any job (archived or active) and tap **Duplicate as new job**. It opens the new-job page already filled in (title, notes, legs, aircraft, crew and passengers, flights, stays, your custom tasks). Dates move forward by whole weeks to the next same weekday after today, and nothing is ticked off or booked. Change what you need, then save. |
| **Check-in task** | Each commercial flight has a tick-box **Checked in** and a matching task in the checklist and the To do tab (departure time shown). Ticking it switches that flight's 24 h / 4 h / 2 h reminders off. Booking and checking in are separate tasks: *Book outbound/return flights* and *Check in for flights*. |
| **Cancel** | Removes the job and its flight/deadline events from the calendar and moves it to the **Archive** tab and *Archive* sheet. It can be restored. |
| **Complete** | Moves a finished job to the Archive; calendar entries stay. |

Jobs autosave as you type, and every page also has a **Save** button at the bottom (it saves immediately and shows “Saved ✓”). The data lives in the Google Sheet **Pilot Jobs – data** (tabs *Jobs* and *Archive*), so it can be viewed or exported at any time.

### Good to know

- **Typing is in capitals.** Text boxes turn what you type into CAPITALS automatically (the GAR and flight-plan forms want them), whatever the keyboard or caps lock does. Left as typed: **notes**, **your own task names**, **invoice wording** (fee and expense descriptions, your business name and address, client names and addresses, the footer line) because they are printed for clients, and **email addresses**, the GAR contact line, the server address and the passcode. Existing entries typed in lower case are shown in capitals and are saved that way the next time they are edited. To change which boxes are exempt, add or remove `data-nocaps` on that field in `index.html`.

- **Invoicing needs no new permission** beyond the email one already granted (it uses the same email service as the job summaries). After updating `Code.gs` still deploy a **New version**. The invoice PDF is made inside Google, so there is nothing else to install. Upload `GAR_Template.xlsx` and `invoice-template.xlsx` next to `index.html` if you haven't already (needed for GAR files and Excel invoices).
- **Backup to Google Drive.** Every GAR (UK `.xlsx` and French `.pdf`) and invoice (Excel and PDF) the app creates is also saved to your Drive, in the folder **Pilot Jobs - documents**: `<aircraft registration> / <yyyy-mm> / <yyyy-mm-dd>_<prefix>.<ext>`, for example `G-ABCD / 2026-07 / 2026-07-01_UK-GAR_EGKB-LFMN.xlsx`. The date is the flight date for GARs and the invoice date for invoices; invoices go under the aircraft flown on the job (or the client's only aircraft), otherwise `No aircraft`. Making the same document again replaces the earlier copy instead of adding a duplicate. **One-off step after updating `Code.gs`:** in the editor choose `authoriseDrive`, click **Run** and approve the Google Drive permission, then Deploy → Manage deployments → pencil → **New version**. Until then you'll see a "Not backed up to Drive" message when a file is made; the download itself still works.
- **Activity log.** Setup → **Log** shows what the app has done, newest first: every save and every calendar event made, changed or removed, with the exact times sent to Google Calendar, plus any error. The same rows are kept in a **Log** tab of your spreadsheet (latest 2,000; no passport or personal details). If something looks wrong, tap **Copy for support** and paste it into a message to Claude. The page and script version numbers are shown there; if they differ, one of `index.html` / `Code.gs` wasn't updated. `CHANGELOG.md` lists what was asked for and changed in each update.
- **Invoice template fields** (`invoice-template.xlsx`; your name, address, phone, email and bank details are typed into the template itself): `{{INVOICE_DATE}}` (e.g. 29th June 2026), `Number: {{INVOICE_NUMBER}}`, `{{CLIENT_NAME}}`, `{{CLIENT_ADDRESS_1}}`–`{{CLIENT_ADDRESS_4}}`; then one table row per line with description, date and amount, and the total below it (a formula). To change wording or bank details, edit the template in Excel and upload it again; keep the `{{…}}` markers.
- **Automatic top-of-form details.** Once legs or flights are filled in, the job's route, start and end dates fill themselves in (travel included) until you type over them. A commercial flight's arrival defaults to one hour after departure.
- **Invoice data** lives in two extra tabs (*Clients*, *Invoices*) of your *Pilot Jobs – data* spreadsheet; your business and bank details and the number counter are kept in the script's properties, not in the sheet.

- **No inbound calendar email.** Google Calendar has no address that turns emails into events, so the app creates events directly. The email he gets is a summary of each new job with a link back to it (if `APP_URL` is set).
- **Notifications on his Pixel.** Calendar popup reminders arrive as push notifications from the Google Calendar app. Check on the phone: Google Calendar → Settings → *Pilot Jobs* → notifications on; Android Settings → Apps → Calendar → Notifications → allow the reminders channel to alert (and, if wanted, bypass Do Not Disturb). The 15-minute reminder on every deadline is the "very close" alert; change the times in `FLIGHT_PLAN_REMINDER_MINUTES` / `GAR_REMINDER_MINUTES`. Google allows five reminders per event.
- **Check-in reminders staying on screen.** Google Calendar's popup reminders are ordinary Android notifications and, by default, stay in the shade until swiped away. A script cannot force that, because it is a phone setting: on the Pixel, long-press a Calendar notification → *Settings* (or Android Settings → Apps → Calendar → Notifications) and make sure the reminders channel is set to *Alerting* with *Pop on screen*, and that it isn't being auto-cleared by a battery/"clear notifications" tool.
- **The red banner is in-app only.** It shows while the page is open. The calendar notifications are what reach him when it isn't.
- **Flight plans and GARs are tracking tick-boxes only.** The app submits nothing. The GAR rules above are built in. Assumption: a UK GAR is needed when exactly one end of the flight is in the UK, so a flight from Jersey to Ireland would need none.
### Rules built into the app, and when they were last checked

| Rule | Where it is | Source and date |
|---|---|---|
| UK GAR: needed when a flight goes into or out of the UK (and between Northern Ireland, Jersey, Guernsey and the Isle of Man); submit at least **2 hours** before departure | `garRuleUk_` in `Code.gs`; `garNeeds` / `legRule` in `index.html` | Given by the pilot on 28 Nov 2026. **Not yet checked against official guidance: add the link here.** |
| GENDEC: needed into or out of France; **24 hours** before departure on a weekday, **48 hours** if the departure is on a weekend (Paris time) | `garRuleFr_` in `Code.gs` | Given by the pilot on 28 Nov 2026. **Not yet checked against official guidance: add the link here.** |
| Passport warning within 7 months of expiry | `expiryFlag` in `index.html` | Requested by the user, 27 Nov 2026 |

Rules change. Re-check these every few months and whenever the pilot hears of a change, update the table with the date, and note it in `CHANGELOG.md`. The app only tracks and prepares; the pilot remains responsible for what is submitted.

- **Times for GAR and flight plans are UTC.** Enter each leg's departure time in UTC (Zulu). Deadlines are shown in UTC; calendar events show in his own time zone.
- **GAR assumptions to confirm with him:** "flight time" = the leg's departure time; weekday/weekend uses the departure date in Paris time; French public holidays count as weekdays; only the arrival country matters.
- **Deadlines already passed** don't create calendar events (too late for a reminder); the app shows them as overdue.
- **Calendar colours** use Google's named palette (orange = Tangerine, green = Basil, blue = Blueberry); change them in `CONFIG.COLOURS`.
- **All-day vs timed:** with both a start and end time the job is a timed event; otherwise an all-day (multi-day) event with the times in its description.
- Deleting a calendar event by hand is fine – the app recreates it the next time that job is edited.

---

## 5. Security notes

- **What protects the data:** the passcode (long, checked on every request) plus HTTPS. Whoever has both the server address and the passcode has full access to his jobs and calendar.
- **Where it's stored:** the address and passcode are in each device's browser storage. Don't connect shared computers; use **Disconnect this device** if a phone is lost or sold, and change the passcode script property if one is lost.
- **The page is public, and holds nothing secret.** `index.html` has no address, passcode or data.
- **Only a fixed list of backend functions can be called** (read all, create, save, change status). Any other name in a request is refused, so the backend can't be talked into running its internal helpers.
- **What's not covered:** the passcode is a lock, not an account system. There's one passcode and one user, and the page can't tell who is using it.
