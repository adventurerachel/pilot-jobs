# Tests

`test_backend.js` checks `Code.gs` (the Google Apps Script backend) with stand-ins for Google Calendar, Sheets, Drive, Mail and the cache. It needs only Node.js (no installs).

Run it from the main folder of the repo (the one containing `Code.gs`):

    node tests/test_backend.js

It should end with `ALL BACKEND TESTS PASSED`. Run it before every update of `Code.gs`, and keep adding a check whenever something goes wrong in real use, so that mistake can't come back.

What it covers: the calendar holds only flight legs, travel and accommodation (no whole-job span); GAR deadline events and their reminders (UK GAR 4 h and 2.5 h before departure, French GAR 24 h / 48 h rule); the activity log and its trimming; the Drive backup folder layout and name; passcode handling through the real entry point.

`test_offline.js` tests the page itself for the offline queue and conflict resolution. It needs Playwright (a browser-driving tool); run `NODE_PATH=<where playwright is installed> node tests/test_offline.js` (it serves the page from a small local web server and drives a real browser). It ends with `ALL OFFLINE TESTS PASSED`.

`test_list.js` tests the landing page sections (upcoming / tentative / completed, and the rule for when a job counts as flown) and that both GAR buttons show on every leg. Run it the same way; it ends with `ALL LIST TESTS PASSED`.

Not covered yet: the rest of the page (`index.html`). Those checks were lost when my working environment was reset and need rebuilding; until then the manual test sheets in `uat/` are the safety net.

- `test_features.js` (browser): aircraft carried to next leg, undo/redo, GAR/GENDEC group, progress-bar plane, reason-for-visit refresh, Northern Ireland rule, tap-through guard. Run with `NODE_PATH=/opt/npm-tools/node_modules node tests/test_features.js`.
