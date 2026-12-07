# Setting up a copy for a new pilot

Takes about 30 minutes. The pilot uses **their own** Google account, so their data stays theirs.

1. **Copy the files.** Create a new GitHub repo (or fork) with `index.html`, `sw.js` (offline), `airports.json` (airport names), `README.md`, and the two templates (`GAR_Template.xlsx`, `invoice-template.xlsx`). Turn on GitHub Pages.
2. **Create the backend.** In the pilot's Google account: new Google Sheet, Extensions → Apps Script, paste `Code.gs` and `appsscript.json`.
3. **Set properties.** Project Settings → Script properties: `API_PASSCODE` (pilot chooses). `CALENDAR_ID` and `DRIVE_ROOT_ID` are optional (blank = the script creates them).
4. **Authorise.** Run `authoriseDrive` once and approve the permissions.
5. **Deploy.** Deploy → New deployment → Web app, run as *Me*, access *Anyone*. Copy the `/exec` URL into the Setup box in `index.html`.
6. **Upload the pilot's templates** (their own company name and details in `invoice-template.xlsx`).
7. **Enter their data:** crew list (CSV), clients and day rates, aircraft (client, MTOW, base).
8. **Choose who the pilot is:** Setup → GAR → "Who are you?", then Save. That person becomes the default crew on every job.
9. **Run the current test sheet** from `uat/` on the new copy.
10. **Write down** the version installed and the date, so you know whom to update.

**Security:** two-step verification on their Google account, and don't share the sheet or Drive folder.

**Updating later:** replace `Code.gs` (Deploy → Manage deployments → pencil → New version, which keeps the same URL) and `index.html` *together*, then check Setup → Log shows matching versions.
