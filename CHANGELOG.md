# Pilot Jobs – change log

Newest first. Each entry says what was asked for, what changed, and any assumption made. The version number is in `Code.gs` (`VERSION`) and `index.html` (`APP_VERSION`), shown at the bottom of the Jobs page and in Setup → Log. If the two differ, one file wasn't updated.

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
