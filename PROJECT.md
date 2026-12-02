# What this project is (decision record)

**Decision, 30 Nov 2026:** this is a personal tool for one pilot (Russell). It is built so that other pilots *could* use it later, but nothing is being built for that until there is a real second pilot.

**Why this matters:** each pilot runs their own copy (own Google account, own spreadsheet, own web page). That keeps their passport and passenger data private and costs nothing to run, but every fix must be applied to every copy.

## What "leaving the door open" means in practice (cheap rules, followed now)
1. **No pilot-specific facts in the code.** Since 2026.12.02 even the default crew is a setting (Setup → GAR → "Who are you?"). Everything (aircraft, clients, crew, company details, invoice and GAR templates, passcode, calendar) lives in the pilot's own sheet, script properties or template files.
2. **Every release has a version number and a changelog entry**, and Setup → Log shows page and script versions side by side, so an out-of-date copy is easy to spot.
3. **Setup is written down** in `NEW-PILOT-SETUP.md`, tested on a copy, so a second pilot is a checklist, not a rebuild.
4. **Rules (GAR timings etc.) are listed in the README with the date last checked.**

## Triggers to revisit this decision
- A second pilot actually asks to use it.
- You find yourself applying the same fix to more than two copies.
- Someone wants to share jobs or aircraft between pilots (that needs a different design: one shared service with separate accounts, a privacy review of passport data, and terms of use. Not an extension of this one).

## Not doing now
Multi-user accounts, a shared database, billing, an app-store version, offline mode.
