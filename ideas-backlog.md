# Ideas backlog (not scheduled)

Ideas parked for later. Nothing here is built. Add the date and who asked, and move an item to CHANGELOG.md when it ships.

## 1. Voice entry: "Dictate a job" (asked by the pilot, 5 Dec 2026)
Speak into the phone and the app fills in as many job details as it can pick up. The pilot then refines it.
- **Shape:** a "Dictate a job" button opens a box. Speech goes in through the phone keyboard's microphone, or the browser's own speech feature. The result is a *draft* job with recognised fields highlighted for review. Never saved or filed automatically.
- **Size:** about 1 to 2 days for a rule-based parser (dates, times, airport codes, registrations, names matched to the directory). About 1 more day for an AI parser through the backend.
- **Decisions needed:**
  - Rule-based or AI. AI needs an API key and sends passenger names to a third party.
  - Times are UTC in the app, so the pilot must say "zulu" or the app must ask whether a time was local.
  - No passport numbers by voice.
- **Needs from the pilot:** 2 or 3 real examples of how he would describe a job.
- **Watch out:** the browser's speech feature normally needs a signal, so it will not work in dead-signal airfields. The keyboard microphone is often usable offline.

## 2. Draft handling email (added by Rachel, 5 Dec 2026)
Have the app draft an email to the handling agent for a job. Details still to be agreed: what it contains, who it goes to, whether it only drafts or also sends.

## 3. Passengers by email: passport scan or photo sent to the pilot's inbox (under discussion, 5 Dec 2026)
See the discussion in chat. Summary: a dedicated subject line makes the script pick up the attachment, read the machine-readable zone at the bottom of the passport page, check it, and create or update a passenger record, attached to the job named in the subject. Needs an OCR choice, a Gmail permission and a privacy decision before building. Place of birth is not in the machine-readable lines: start with it blank and flagged, add reading it from the printed page later if worthwhile.

## 4. Connect ForeFlight: flight plan created / filed ticks and flight details (asked by the pilot, 6 Dec 2026)
The pilot plans and files in ForeFlight. Wish: when a plan is created or filed there, the app ticks "flight plan created" / "filed" and fills in date, time and ICAO codes.
- **Official route (ForeFlight Dispatch API):** can list flights with ATC status, ETA and filing status, but it is built for dispatch and business customers: an API key from a Dispatch console plus a vendor ID requested from ForeFlight. Not confirmed available to a single freelance pilot. Would need to ask ForeFlight.
- **Email route:** ForeFlight can send emails to addresses typed into its File form. Unknown what a filing email contains. Needs a Gmail permission like item 3. The ATC acknowledgement seems to be a push notification on the phone, not an email.
- **Simplest first step:** a "Paste from ForeFlight" box in the app: the pilot pastes or shares the flight summary text, the app reads route, date and times, and fills in the leg. Ticks "created" only; "filed" stays a manual tick unless the text clearly says filed and accepted.
- **Needs from the pilot:** which ForeFlight plan he has, whether he files UK and Europe flights through ForeFlight, and one real filing confirmation email or flight summary (details blanked is fine).
