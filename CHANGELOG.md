# Pilot Jobs – change log

Newest first. Each entry says what was asked for, what changed, and any assumption made. The version number is in `Code.gs` (`VERSION`) and `index.html` (`APP_VERSION`), shown at the bottom of the Jobs page and in Setup → Log. If the two differ, one file wasn't updated.

## 2026.12.08

**Asked for:** aircraft carried to the next leg; an Undo button; GAR/GENDEC as one group under "By task"; a plane on the progress bar. Plus fixes from the 2026.12.06 test sheet.

**Changed:**
- **Aircraft:** a new leg starts with the previous leg's aircraft (still editable). Choosing an aircraft on a leg also fills it into later legs that have none yet.
- **Undo / Redo** (job screen, top right): each burst of editing (typing in a box, ticking, removing a leg or accommodation) is one step; Undo puts the whole job back, Redo reverses it. Kept while the page is open (not after a reload). Calendar entries are re-made by the normal save, so restoring a removed leg brings its GAR/flight-plan reminders back.
- **To do, by task:** one group, "GAR/GENDEC", holds both.
- **Progress bar:** a small plane sits at the front of the bar, pointing right (the way it is going), on the job list cards and inside the job.
- **Northern Ireland:** flying into or out of Northern Ireland from another country (e.g. LFMN ↔ EGAA) now needs a UK GAR (before, only GB ↔ NI was caught). **Assumption kept:** GB ↔ NI also needs one, as before; NI ↔ NI and GB ↔ GB do not.
- **Reason for visit** now refreshes as soon as From/To/aircraft change ("Based" when the leg ends at the aircraft's base, else "Short Term Visit"); before, it only caught up when the page was redrawn.
- **Departure time ticking "Flight plan created/filed" (Pixel):** not reproducible in the code (nothing links the two), so the most likely cause is the Android clock dialog passing its closing tap to the tick box just under the time box. Tick boxes on a leg now ignore a tap within 0.7 s of a time/date being picked. Leaving a box without changing it no longer triggers a save.
- **Offline on the phone:** added `sw.js` (a service worker). Without it a phone with no signal cannot reopen the page at all. **Upload `sw.js` next to `index.html`.** The page also stores the airport list and PDF libraries for offline use.
- **Out-of-date script warning:** the list page now shows a banner when the deployed Apps Script is older than the page. The log not loading, "Who are you" not sticking and no Drive backup in the last test were all this: `Code.gs` had been saved/authorised but not deployed as a **New version**.

**Not done / to decide:** legs do not fold (the old test sheet wrongly said they do): say if you want that. Logs in a separate Drive sheet: awaiting your go-ahead.

## 2026.12.07

**Asked for:** no "default" label next to the pilot in the crew list; the pilot (and anyone else) should be freely addable and removable.

**Changed:**
- The default pilot (chosen in Setup → GAR → "Who are you?") now appears on a leg as an ordinary crew chip, with the same ✕ remove button as anyone else, and no "default" wording. The "Used unless you add someone else" line is gone.
- Adding someone to the crew now **keeps** the default pilot beside them (before, adding someone replaced him). Remove him with ✕ if he isn't flying.
- Removing everyone now leaves the leg with **nobody**: he does not come back. (The GAR and GENDEC then say a crew member is needed.)
- Legs whose crew has never been edited still show the default pilot, and still use him on the GAR files; the first edit to the crew makes the list real.
- Backend: a leg now stores `crewSet` (true once the crew has been edited), so an empty crew list can mean "nobody". Update `Code.gs` and `index.html` together.

**Not changed:** the "Who are you?" wording in Setup (that's the pilot's own setting, not a label on legs).

**Tests:** `tests/test_list.js` covers showing, adding beside, removing and removing-everyone; `tests/test_backend.js` checks `crewSet` is kept.

## 2026.12.06

**Asked for:** (1) show the airport name next to any ICAO code; (2) no strike-through on ticked items.

**Changed:**
- **Airport names.** New file `airports.json` (about 100 KB, 4,000 airports and airfields across Europe, the Mediterranean, North Africa and the Middle East, from OurAirports, which is public domain). It sits next to `index.html` and is loaded once, then kept on the phone so names still show with no signal. Names appear: beside the From and To boxes on a leg (updating as you type); in each leg's one-line summary and in the To-do list; and on the GENDEC (in the "Airport in France" box and on the departure and arrival lines, accents removed). An airport not in the list simply shows the code. If `airports.json` is missing, everything works as before.
- **No strike-through** on completed checklist items or to-do items. A completed item is still slightly greyed so open work stands out; say if you'd rather have no change at all.

**Not changed:** the UK GAR spreadsheet and the calendar entries still carry the ICAO code only (the calendar is written by the backend, which doesn't have the airport list).

**Upload:** `airports.json` goes in the same GitHub folder as `index.html`. Names come from OurAirports (ourairports.com), data released into the public domain; the file can be regenerated from their `airports.csv` when airfields change.

**Tests:** `tests/test_list.js` now checks names beside the boxes, as you type, in the summary and on the GENDEC, and that no strike-through rule remains.

## 2026.12.05

**Asked for:** (1) rename "French GAR" to "GENDEC"; (2) the UK GAR and GENDEC buttons always available; (3) a separate "Completed flights" section on the landing page, with the top section being "Confirmed upcoming flights".

**Changed:**
- **GENDEC:** the name is used everywhere the pilot sees it: the leg's button ("Create GENDEC (PDF)") and tick-box ("GENDEC submitted"), warnings, the checklist, the calendar deadline entry ("GENDEC DEADLINE"), downloaded file names (`GENDEC_...pdf`) and the Drive backup names. The old "isn't built into the app yet" note under the tick-box (out of date) is gone.
- **Both buttons always shown** on every leg. Where the airports say the form isn't normally needed, the button is not highlighted and says "Not normally needed for this flight, but you can still make one"; the file is made anyway with a note in the confirmation message. A form still can't be made until both airports are four-letter codes, the date and times, aircraft and crew are filled in.
- **Landing page (Active tab):** *Confirmed upcoming flights* (soonest first), then *Tentative flights*, then *Completed flights* (most recent first, with a line saying why they are still listed). A job is "completed" when it is confirmed and its **last flight leg has arrived** (the arrival time, UTC; a leg landing after midnight counts as the next day). A job with no dated legs counts as completed once its end date (or start date) has passed. Tentative jobs stay under Tentative, even when old. Completed jobs keep their progress bar and "Next:" line, so open invoices and expenses stay visible. The Active tab count includes all three sections.

**Assumptions to confirm with the pilot:** only confirmed jobs move to Completed; "last leg" means the last flight leg, not the return commercial travel; a job with no dates at all stays at the top of Confirmed upcoming flights.

**Tests:** new `tests/test_list.js`; backend test updated for the new calendar entry name.

## 2026.12.04

**Reported:** no notifications received for commercial-flight check-in, although GAR and flight-plan reminders arrived. The calendar entry's description said "Check-in reminders: 24 h and 4 h and 2 h" but the entry had no actual notifications.

**Cause:** not proven (it works in the test, and I can't see Google's calendar). The likely one: an entry that already exists with unchanged details was skipped on every later save ("nothing changed"), so if it was ever created without its notifications (an older version, or Google not keeping them), it was never corrected. The description text was always written; the real notifications were not checked.

**Changed:**
- Every save now reads the notifications back from Google for each travel entry. If they are missing or wrong, they are put back and a "calendar reminders missing" row is logged.
- Whenever the app sets notifications it reads them back again. If Google did not keep them, the log gets a **REMINDERS NOT APPLIED** row saying what was wanted and what Google has. This applies to GAR and flight-plan reminders too.
- The calendar log line for travel now lists the reminders set (e.g. "popup 1440/240/120, email 1440/120 (minutes before)").
- Ticking "checked in" still switches the reminders off; un-ticking puts them back.

**To fix existing entries:** open each affected job and tap **Save** (or just open it and change nothing: the next save of any kind repairs it). Then look at the calendar entry's notifications.

**If it still fails:** Setup → Log → Copy for support. A "REMINDERS NOT APPLIED" row would mean Google is refusing them (for example a calendar setting), which is then a different fix.

## 2026.12.03

**Asked for:** poor signal at some airfields should not lose work. Edits made without signal are kept on the device and upload when the connection returns; if the same job was changed somewhere else in the meantime, any clash is shown to the pilot to decide, like a GitHub merge conflict.

**Changed:**
- Every edit to a job is copied into the phone's storage the moment it is made, and removed only when the server confirms the save. Closing the page, or a restart, no longer loses it.
- With no signal the job page says "Offline: kept on this device" and a bar at the top says how many jobs are waiting. The app retries by itself when the signal returns (and every 20 seconds, and when you switch back to the page); "Retry now" does it on demand.
- If the page is opened with no signal at all, it shows the last copy of your active jobs it saw, with unsent edits applied. Not kept offline, on purpose: the people/aircraft directory (passport details), invoices, and archived jobs.
- Conflicts: the server now refuses a save that started from an out-of-date version of the job and sends back the current one (logged as "conflict"). The page compares three versions: the one both sides started from, yours, and the server's. Anything only one side changed is merged automatically. Anything both sides changed differently (or a task one side edited and the other deleted) is shown side by side: "Keep mine" or "Keep theirs" for each, or "Keep all mine / theirs", or discard your changes. Nothing is uploaded until you choose.
- Calendar event ids, signatures and timestamps (filled in by the server) never count as conflicts.

**Not covered:** creating a new job, confirming/cancelling, invoices, GAR/invoice files and Setup forms still need a signal and say so if there isn't one. Lists of crew and aircraft in the pickers are empty when the directory could not be loaded.

**Assumptions:** "changed elsewhere" is judged per job, not per field: any change on the server since the edit began triggers the comparison, but the pilot is only asked about fields both sides touched.

**Tests:** `tests/test_offline.js` (browser test: offline edit, reload while offline, quiet merge, conflict with each choice, discard) and a conflict check in `tests/test_backend.js`.

## 2026.12.02

**Asked for:** the pilot using the tool should be able to choose who they are, so that person is the default crew member (Pilot/PIC) on every job, instead of this being fixed to Russell in the code.

**Changed:** Setup → GAR has a new drop-down, "Who are you?", listing the crew. The choice is saved in the pilot's own script settings and used as the default crew on every leg and on the GAR files. Until someone is chosen, the first crew member in the list is used. The code no longer contains any person's name.

**Do once:** Russell (or Rachel for him) opens Setup → GAR, checks his name is selected, and taps Save. Until then the default is the first name in the crew list, which may not be him.

## 2026.12.01
**Asked for**
- UK GAR reminders at 4 hours and then 2.5 hours before departure (2 hours before is the absolute latest).
- The overall job time should appear only in the app, not block out the calendar. The calendar shows only flight legs, travel to/from/between jobs, and accommodation.
- Logging, for both the requests made and what the app does, to help troubleshoot.

**Changed**
- UK GAR deadline event stays at 2 h before departure; its popups now fire 4 h and 2.5 h before departure (emails at the same two times). French GAR reminders are unchanged.
- The whole-job calendar event is no longer created, and any left by an earlier version is removed the next time that job is saved. The job's dates, times and colour still show in the app.
- New **Log** tab in the spreadsheet and **Setup → Log** page: every save, and every calendar event made, changed or removed with the exact times sent to Google Calendar. Page errors are logged too. Latest 2,000 rows are kept; no passport or other personal details are logged.
- **Copy for support** button on the Log page bundles versions, browser and the latest rows to paste to Claude.
- This change log.

**Assumptions**
- The GAR deadline reminder events stay on the calendar (they are the reminders you asked for), alongside the legs, travel and accommodation.

## Earlier changes (summary)
- Backup of every GAR and invoice to Google Drive: aircraft / yyyy-mm / yyyy-mm-dd_prefix.
- French GAR (GENDEC) PDF; operator and max take-off weight from the aircraft; aircraft linked to clients; base and "Based / Short Term Visit" worked out per leg.
- Invoices: reference made automatically (client initials + ddmmyy), Excel invoice from `invoice-template.xlsx`, one invoice for several jobs, dated lines.
- GAR rules worked out from the airports (UK GAR 2 h; French GAR 24 h weekday / 48 h weekend); flight plan created / filed as separate ticks.
- Leg arrival defaults to 1 h after departure; flight time shown; accommodation "not required" tick; nights instead of check-out date; Save button on job pages; dark mode; setup gear in the header.
