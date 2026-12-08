/**
 * Pilot Jobs - backend (Google Apps Script web app)
 *
 * - Jobs live in a Google Sheet ("Jobs" = active, "Archive" = cancelled / completed).
 * - Each job with a start date gets an event on a Google Calendar:
 *     tentative = orange, confirmed = green.
 * - Commercial positioning flights get their own calendar event with
 *   popup + email reminders (24 h, 4 h and 2 h before departure by default).
 * - Cancelling a job deletes its calendar events and moves the job to the Archive sheet.
 *
 * HOW THE PAGE TALKS TO THIS SCRIPT
 * The page (index.html) is hosted on ordinary web hosting, not by Apps Script. It sends each request to this
 * script's web app URL as a small JSON message, and this script answers with JSON. Every request must include a
 * passcode (stored in Script Properties as API_PASSCODE). See "Web app entry points" below for the details.
 *
 * Functions whose names end in "_" are private helpers.
 */

const CONFIG = {
  APP_TITLE: 'Pilot Jobs',

  // Calendar to use. Created automatically if it doesn't exist.
  // Set to '' to use the default (primary) calendar instead.
  CALENDAR_NAME: 'Pilot Jobs',

  // Where the "new job" summary email goes. '' = the account that owns this script.
  // Several addresses can be comma-separated.
  EMAIL_TO: '',
  EMAIL_NEW_JOB: true,

  // Address of the hosted page (where you put index.html). Used for the "Open checklist" links in calendar
  // events and emails. '' = no links. Example: 'https://yourname.github.io/pilot-jobs/'
  APP_URL: '',

  // Passcode protection. The passcode itself is NOT written here: it lives in Script Properties (API_PASSCODE).
  // After this many wrong attempts in a row, ALL requests are refused for AUTH_LOCKOUT_SECONDS.
  AUTH_MAX_FAILURES: 10,
  AUTH_LOCKOUT_SECONDS: 300,

  // Check-in reminders for commercial flights, in minutes before departure.
  FLIGHT_REMINDER_MINUTES: [1440, 240, 120],   // 24 h, 4 h, 2 h before departure
  DRIVE_REMINDER_MINUTES: [60],                // driving: one popup this many minutes before setting off
  TRAVEL_REMINDER_MINUTES: [120],              // trains and other travel: one popup this many minutes before departure
  EMAIL_FLIGHT_REMINDERS: true,        // also email the reminders, not just popups
  FLIGHT_DEFAULT_MINUTES: 120,         // calendar duration if no arrival time is given
  LEG_DEFAULT_MINUTES: 60,             // calendar block for a flight leg you operate when no arrival time is entered yet

  // Flight plan and GAR deadline reminders (minutes before the deadline). Each leg's deadline gets its
  // own calendar event until the matching box is ticked, then it is removed.
  // Popups arrive as push notifications in the Google Calendar app (e.g. on a Pixel). The 15-minute one is
  // the "very close" alert. Google Calendar allows 5 reminders per event: popups first, then one email.
  FLIGHT_PLAN_REMINDER_MINUTES: [1440, 360, 60, 15],
  GAR_REMINDER_MINUTES: [1440, 360, 60, 15],           // GENDEC (deadline 24 / 48 h before departure)
  // UK GAR: the deadline event sits at 2 h before departure (the absolute latest), so these reminders, measured back from
  // the deadline, arrive 4 h and 2.5 h before departure.
  UK_GAR_REMINDER_MINUTES: [120, 30],
  EMAIL_FLIGHT_PLAN_REMINDERS: true,   // also email the earliest reminder (applies to GARs too)

  // Names from CalendarApp.EventColor
  COLOURS: { tentative: 'ORANGE', confirmed: 'GREEN', completed: 'PALE_GREEN', flight: 'BLUE',
             flightPlanDue: 'RED', flightPlanOpen: 'YELLOW' }
};

const JOB_HEADERS_ = ['id', 'status', 'title', 'start', 'end', 'updated / archived', 'data (json)'];

// ---------------------------------------------------------------------------
// Web app entry points
// ---------------------------------------------------------------------------

/**
 * The ONLY functions the API will run. A request names a function as text ("getAll"); we look it up in this
 * table and refuse anything that is not listed. We never run a function just because a request names it,
 * otherwise a caller could ask for setup(), or for any internal helper.
 */
// ---------------------------------------------------------------------------
// Activity log: a "Log" tab in the spreadsheet. Everything that changes data, and every calendar event made, changed
// or removed (with the exact start / end sent to Google Calendar), is written there, newest last, one write per request.
// It holds ids and titles, never passport or other personal details. The oldest rows are trimmed.
// ---------------------------------------------------------------------------
const VERSION = '2026.12.09';
const LOG_MAX_ROWS = 2000;
const LOG_HEADERS_ = ['Time (London)', 'Version', 'Action', 'Job', 'Detail'];
const LOG_BUFFER_ = [];
function log_(action, job, detail) {
  LOG_BUFFER_.push([Utilities.formatDate(new Date(), 'Europe/London', 'yyyy-MM-dd HH:mm:ss'), VERSION, String(action || ''),
    job ? String(job.id || job) + (job.title ? ' ' + String(job.title).slice(0, 40) : '') : '', String(detail == null ? '' : detail).slice(0, 900)]);
}
/** One calendar event made, changed or removed, with the exact times sent to Google. */
function logCal_(verb, kind, job, title, start, end, allDay) {
  const t = function (d) { return d ? Utilities.formatDate(new Date(d), 'Europe/London', 'yyyy-MM-dd HH:mm') : ''; };
  log_('calendar ' + verb, job, kind + ' | ' + title + ' | ' + (allDay ? 'all-day ' : '') + t(start) + (end ? ' to ' + t(end) : '') + ' (London time)');
}
// The log has its own spreadsheet, in its own Drive folder, so that folder can be shared for support without sharing any data.
const LOG_FOLDER_NAME = 'Pilot Jobs - logs (shareable)';
let LOG_SHEET_ = null;
function openLog_() {
  const id = PropertiesService.getScriptProperties().getProperty('LOG_SHEET_ID');
  if (!id) return null;
  try { const ss = SpreadsheetApp.openById(id); return ss.getSheetByName('Log'); } catch (e) { return null; }
}
function logSheet_() {
  if (LOG_SHEET_) return LOG_SHEET_;
  LOG_SHEET_ = openLog_() || withLock_(function () { return openLog_() || createLog_(); });
  return LOG_SHEET_;
}
function createLog_() {
  const ss = SpreadsheetApp.create('Pilot Jobs - log');
  const sh = ss.getSheets()[0].setName('Log');
  sh.getRange(1, 1, sh.getMaxRows(), LOG_HEADERS_.length).setNumberFormat('@');
  sh.getRange(1, 1, 1, LOG_HEADERS_.length).setValues([LOG_HEADERS_]).setFontWeight('bold');
  sh.setFrozenRows(1);
  try {
    const it = DriveApp.getFoldersByName(LOG_FOLDER_NAME);
    DriveApp.getFileById(ss.getId()).moveTo(it.hasNext() ? it.next() : DriveApp.createFolder(LOG_FOLDER_NAME));
  } catch (e) { console.error('log folder: ' + e); }
  // rows from the old Log tab of the data spreadsheet come across, then that tab is removed
  const old = ss_().getSheetByName('Log');
  if (old) {
    const last = old.getLastRow();
    if (last > 1) {
      const rows = old.getRange(2, 1, last - 1, LOG_HEADERS_.length).getValues().map(function (r) { return r.map(cell_); });
      sh.getRange(2, 1, rows.length, LOG_HEADERS_.length).setValues(rows);
    }
  }
  PropertiesService.getScriptProperties().setProperty('LOG_SHEET_ID', ss.getId());
  if (old) ss_().deleteSheet(old);
  return sh;
}
function flushLog_() {
  if (!LOG_BUFFER_.length) return;
  const rows = LOG_BUFFER_.splice(0, LOG_BUFFER_.length).map(function (r) { return r.map(cell_); });
  try {
    const sh = logSheet_();
    const last = sh.getLastRow();
    sh.getRange(last + 1, 1, rows.length, LOG_HEADERS_.length).setValues(rows);
    if (last + rows.length > LOG_MAX_ROWS + 200) sh.deleteRows(2, last + rows.length - LOG_MAX_ROWS);
  } catch (e) { console.error('log failed: ' + e); }   // logging must never break the app
}
/** The latest log rows, newest first, and the address of the log spreadsheet. */
function getLog(n) {
  const sh = logSheet_();
  const url = sh.getParent().getUrl();
  const count = Math.max(1, Math.min(500, parseInt(n, 10) || 150));
  if (sh.getLastRow() < 2) return { version: VERSION, url: url, rows: [] };
  const last = sh.getLastRow(), first = Math.max(2, last - count + 1);
  const vals = sh.getRange(first, 1, last - first + 1, LOG_HEADERS_.length).getValues();
  return { version: VERSION, url: url, rows: vals.reverse().map(function (r) { return r.map(String); }) };
}
/** Errors reported by the page itself. */
function logClientError(msg) { log_('page error', '', String(msg || '').slice(0, 500)); return true; }

const API_FUNCTIONS_ = { getAll: getAll, createJob: createJob, saveJob: saveJob, setStatus: setStatus,
  getDirectory: getDirectory, importPeople: importPeople, savePerson: savePerson, deletePerson: deletePerson,
  saveAircraft: saveAircraft, deleteAircraft: deleteAircraft, saveGarSettings: saveGarSettings,
  saveClient: saveClient, deleteClient: deleteClient, saveBusinessSettings: saveBusinessSettings, saveInvoice: saveInvoice, deleteInvoice: deleteInvoice,
  setInvoiceStatus: setInvoiceStatus, getInvoicePdf: getInvoicePdf, emailInvoice: emailInvoice, saveToDrive: saveToDrive, getLog: getLog, logClientError: logClientError };

/**
 * GET: just proves the API is alive when you open the address in a browser.
 * It deliberately serves no page and no data. (A page served from here would run as the pilot for anyone
 * who opened it, which would bypass the passcode.)
 */
function doGet() {
  return json_({ ok: true, app: 'Pilot Jobs API', note: 'Open the Pilot Jobs page, not this address, to use the app.' });
}

/**
 * POST: every real request. The body is JSON text:  {"fn": "getAll", "args": [], "key": "<passcode>"}
 * Reply (always JSON):  {"ok": true, "result": ...}   or   {"ok": false, "error": "<code>", ...}
 * error codes: bad_request, not_configured, auth (wrong passcode), locked (too many wrong tries), server
 */
function doPost(e) {
  let req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || ''); } catch (err) { req = null; }
  if (!req || typeof req.fn !== 'string') return json_({ ok: false, error: 'bad_request' });

  // "ping" needs no passcode. It lets the page check the address is right before asking for the passcode.
  if (req.fn === 'ping') return json_({ ok: true, result: 'pong' });

  const auth = checkPasscode_(req.key);
  if (auth !== 'ok') return json_({ ok: false, error: auth });

  // hasOwnProperty stops names like "constructor" or "__proto__" from sneaking through the lookup
  if (!Object.prototype.hasOwnProperty.call(API_FUNCTIONS_, req.fn)) return json_({ ok: false, error: 'bad_request' });

  const quiet = req.fn === 'getAll' || req.fn === 'getDirectory' || req.fn === 'getLog' || req.fn === 'logClientError';
  try {
    const args = Array.isArray(req.args) ? req.args : [];
    const result = API_FUNCTIONS_[req.fn].apply(null, args);
    if (!quiet) log_('api ' + req.fn, argJob_(args), argNote_(req.fn, args, result));
    return json_({ ok: true, result: result });
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    log_('api ERROR ' + req.fn, argJob_(Array.isArray(req.args) ? req.args : []), msg);
    return json_({ ok: false, error: 'server', message: msg });
  } finally {
    flushLog_();
  }
}
/** Id and title of the job (or record) a call was about, for the log. Never personal details. */
function argJob_(args) {
  const a = args && args[0];
  if (a && typeof a === 'object') return { id: a.id || a.jobId || '', title: a.title || '' };
  return typeof a === 'string' ? a.slice(0, 20) : '';
}
function argNote_(fn, args, result) {
  const a = args && args[0];
  if (fn === 'saveJob' || fn === 'createJob') {
    const r = result || {};
    if (r.conflict) return 'CONFLICT: not saved, the job changed elsewhere; the page will merge';
    return 'status ' + (r.status || '') + ' | dates ' + (r.startDate || '') + ' ' + (r.startTime || '') + ' to ' + (r.endDate || '') + ' ' + (r.endTime || '') + ' | legs ' + (r.legs || []).length + ' | flights ' + (r.flights || []).length + ' | stays ' + (r.stays || []).length + (r.calendarError ? ' | CALENDAR ERROR ' + r.calendarError : '');
  }
  if (fn === 'setStatus') return String(args[1] || '');
  if (fn === 'saveToDrive') return String((result && result.path) || '');
  if (fn === 'saveInvoice') return 'number ' + String((result && result.number) || '');
  return '';
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---- passcode ----

function passcode_() {
  return PropertiesService.getScriptProperties().getProperty('API_PASSCODE') || '';
}

/**
 * Returns 'ok', 'auth' (wrong), 'locked' or 'not_configured'.
 * Apps Script can't tell callers apart (no IP address), so the lockout is for everyone: after
 * AUTH_MAX_FAILURES wrong guesses in a row, even the right passcode is refused until the lockout ends.
 * That stops guessing, at the cost that someone who knows the URL could keep the pilot locked out by
 * spamming wrong guesses. With a long passcode, guessing is hopeless, so this trade-off favours safety.
 */
function checkPasscode_(key) {
  const secret = passcode_();
  if (!secret) return 'not_configured';
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('authFails') || 0);
  if (fails >= CONFIG.AUTH_MAX_FAILURES) return 'locked';
  if (safeEqual_(String(key == null ? '' : key), secret)) {
    if (fails) cache.remove('authFails');
    return 'ok';
  }
  cache.put('authFails', String(fails + 1), CONFIG.AUTH_LOCKOUT_SECONDS);
  console.warn('Wrong passcode (' + (fails + 1) + ' in a row)');
  return fails + 1 >= CONFIG.AUTH_MAX_FAILURES ? 'locked' : 'auth';
}

/** Compares two strings in the same time however many characters match (a normal === can leak that). */
function safeEqual_(a, b) {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/**
 * Run this once from the editor (select "setup", click Run). It
 *  - asks you to approve the permissions (Calendar, Sheets, Mail),
 *  - creates the "Pilot Jobs" calendar and the "Pilot Jobs - data" spreadsheet,
 *  - and reports whether the passcode is set. Read the result under "Execution log".
 */
function setup() {
  const ss = ss_();
  const cal = calendar_();
  MailApp.getRemainingDailyQuota(); // makes sure the email permission is requested too
  Logger.log('Spreadsheet: ' + ss.getUrl());
  Logger.log('Calendar: ' + cal.getName());
  const pc = passcode_();
  if (!pc) Logger.log('PASSCODE NOT SET. Add a Script property named API_PASSCODE (Project Settings > Script properties).');
  else if (pc.length < 12) Logger.log('Passcode is set but short (' + pc.length + ' characters). Use at least 12, ideally 16 or more.');
  else Logger.log('Passcode is set (' + pc.length + ' characters).');
}

// ---------------------------------------------------------------------------
// Functions the API can run (listed in API_FUNCTIONS_ above)
// ---------------------------------------------------------------------------

function getAll() {
  // after an update, move passport details out of the data spreadsheet straight away (a failure is logged and tried again)
  if (ss_().getSheetByName('People')) {
    try { withLock_(function () { peopleSheet_(); }); } catch (e) { log_('people move FAILED', '', String(e && e.message || e)); }
  }
  return {
    version: VERSION,                    // the page compares this with its own, to warn when the script was not redeployed
    active: readSheet_(jobsSheet_()),
    archive: readSheet_(archiveSheet_()),
    appUrl: appUrl_(),
    invoices: recordsIfExists_('Invoices'),
    calendarName: calendar_().getName(),
    reminderMinutes: CONFIG.FLIGHT_REMINDER_MINUTES,
    colours: {
      tentative: colourWord_(CONFIG.COLOURS.tentative),
      confirmed: colourWord_(CONFIG.COLOURS.confirmed)
    }
  };
}

/** Quick-add a job. input.status = 'confirmed' creates it confirmed (checklist ready); anything else = tentative. */
function createJob(input) {
  return withLock_(function () {
    const job = normalise_(input, null);
    validateJob_(job);
    if (input && input.status === 'confirmed') { job.status = 'confirmed'; seedChecklist_(job); }
    job.syncError = sync_(job);
    upsert_(jobsSheet_(), job, job.updated);
    if (CONFIG.EMAIL_NEW_JOB) emailNewJob_(job);
    return job;
  });
}

/** Save edits to an active job (details + checklist). */
function saveJob(input) {
  return withLock_(function () {
    const sh = jobsSheet_();
    const stored = input && input.id ? readRow_(sh, String(input.id)) : null;
    if (!stored) throw new Error('This job is no longer active (it may have been archived).');
    // Conflict check: the page sends back the 'updated' stamp of the version it started from. If the stored job has moved on
    // since (another device, or an edit made offline and uploaded late), nothing is overwritten: the stored job comes back
    // and the page merges the two, asking the pilot only about fields both sides changed.
    if (input.updated && stored.updated && String(input.updated) !== String(stored.updated)) {
      log_('conflict', { id: stored.id, title: stored.title }, 'edit started from ' + input.updated + ' but the stored job is ' + stored.updated);
      return { conflict: true, server: stored };
    }
    const job = normalise_(input, stored);
    validateJob_(job);

    // flights removed in the page: drop their calendar events
    const keep = {};
    job.flights.forEach(function (f) { keep[f.id] = true; });
    stored.flights.forEach(function (f) {
      if (!keep[f.id] && f.eventId) deleteEvent_(f.eventId);
    });
    const keepLeg = {};
    job.legs.forEach(function (l) { keepLeg[l.id] = true; });
    stored.legs.forEach(function (l) {
      if (keepLeg[l.id]) return;
      legEventIds_(l).forEach(deleteEvent_);
    });

    const keepStay = {};
    job.stays.forEach(function (s) { keepStay[s.id] = true; });
    stored.stays.forEach(function (s) {
      if (!keepStay[s.id] && s.stayEventId) deleteEvent_(s.stayEventId);
    });

    job.syncError = sync_(job);
    upsert_(sh, job, job.updated);
    return job;
  });
}

/** action: 'confirm' | 'cancel' | 'complete' | 'restore' */
function setStatus(id, action) {
  return withLock_(function () {
    id = String(id || '');
    const jobsSh = jobsSheet_();
    const archSh = archiveSheet_();
    const now = new Date().toISOString();

    if (action === 'restore') {
      const a = readRow_(archSh, id);
      if (!a) throw new Error('Job not found in the archive.');
      a.status = a.status === 'cancelled' ? (a.prevStatus || 'tentative') : 'confirmed';
      a.prevStatus = '';
      a.updated = now;
      a.syncError = sync_(a);
      upsert_(jobsSh, a, a.updated);
      removeRow_(archSh, id);
      return a;
    }

    const job = readRow_(jobsSh, id);
    if (!job) throw new Error('Job not found (it may already be archived).');

    if (action === 'confirm') {
      if (job.status !== 'tentative') throw new Error('Only tentative jobs can be confirmed.');
      job.status = 'confirmed';
      seedChecklist_(job);
      job.updated = now;
      job.syncError = sync_(job);
      upsert_(jobsSh, job, job.updated);
      return job;
    }

    if (action === 'cancel') {
      job.prevStatus = job.status;
      job.status = 'cancelled';
      job.updated = now;
      deleteAllEvents_(job);
      job.eventId = '';
      job.calSig = '';
      job.flights.forEach(function (f) { f.eventId = ''; f.sig = ''; });
      job.stays.forEach(function (s) { s.stayEventId = ''; s.staySig = ''; });
      job.legs.forEach(function (l) {
        WINDOW_KINDS_.forEach(function (k) { l[k.due] = ''; l[k.open] = ''; l[k.sig] = ''; });
        l.blockEventId = ''; l.blockSig = '';
        l.fpDueEventId = ''; l.fpOpenEventId = ''; l.fpSig = '';
      });
      upsert_(archSh, job, now);
      removeRow_(jobsSh, id);
      return job;
    }

    if (action === 'complete') {
      if (job.status !== 'confirmed') throw new Error('Only confirmed jobs can be completed.');
      job.status = 'completed';
      job.updated = now;
      job.syncError = sync_(job);
      upsert_(archSh, job, now);
      removeRow_(jobsSh, id);
      return job;
    }

    throw new Error('Unknown action: ' + action);
  });
}

// ---------------------------------------------------------------------------
// Job model
// ---------------------------------------------------------------------------

/** A fresh 'updated' stamp that is always later than the previous one, even for two saves in the same millisecond: the conflict check compares these. */
function stampAfter_(prev) {
  let t = Date.now();
  const p = prev ? Date.parse(prev) : NaN;
  if (!isNaN(p) && t <= p) t = p + 1;
  return new Date(t).toISOString();
}
function normalise_(inp, stored) {
  inp = inp || {};
  const prev = {};
  ((stored && stored.flights) || []).forEach(function (f) { prev[f.id] = f; });
  const prevStays = {};
  ((stored && stored.stays) || []).forEach(function (s) { prevStays[s.id] = s; });
  const prevLegs = {};
  ((stored && stored.legs) || []).forEach(function (l) { prevLegs[l.id] = l; });
  const now = stampAfter_(stored && stored.updated);
  const arr = function (v, n) { return Array.isArray(v) ? v.slice(0, n) : []; };

  const j = {
    id: stored ? stored.id : newId_('j'),
    status: stored ? stored.status : 'tentative',
    prevStatus: stored ? (stored.prevStatus || '') : '',
    title: oneLine_(inp.title, 120),
    notes: str_(inp.notes, 4000),
    location: oneLine_(inp.location, 200),
    clientId: String(inp.clientId || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 20),   // who to invoice (see Clients)
    startDate: date_(inp.startDate),
    startTime: time_(inp.startTime),
    endDate: date_(inp.endDate),
    endTime: time_(inp.endTime),
    flights: arr(inp.flights, 30).map(function (f) {
      const id = itemId_(f.id);
      const p = prev[id] || {};
      return {
        id: id,
        dir: f.dir === 'return' ? 'return' : 'out',
        route: oneLine_(f.route, 100),
        flightNo: oneLine_(f.flightNo, 20),
        depart: dt_(f.depart),
        arrive: dt_(f.arrive),
        ref: oneLine_(f.ref, 100),
        booked: bool_(f.booked),
        checkedIn: bool_(f.checkedIn),            // checked in for a commercial flight: switches its check-in reminders off
        driveTime: time_(f.driveTime),            // driving only: how long the drive takes (hh:mm); blocks that time out on the calendar
        mode: travelMode_(f),                     // flight | train | car | other (car = driving yourself: nothing to book)
        commercial: travelMode_(f) === 'flight',  // kept for older data: true only for flights (these get check-in reminders)
        eventId: p.eventId || '',
        sig: p.sig || ''
      };
    }),
    stays: arr(inp.stays, 30).map(function (s) {
      const ps = prevStays[itemId_(s.id)] || {};
      return {
        stayEventId: ps.stayEventId || '',     // the all-day calendar event for the stay
        staySig: ps.staySig || '',
        id: itemId_(s.id),
        location: oneLine_(s.location, 120),
        checkIn: date_(s.checkIn),
        checkOut: date_(s.checkOut),
        ref: oneLine_(s.ref, 100),
        booked: bool_(s.booked),
        notNeeded: bool_(s.notNeeded)   // "accommodation not required" can be ticked as well as booked
      };
    }),
    legs: arr(inp.legs, 30).map(function (l) {
      const id = itemId_(l.id);
      const p = prevLegs[id] || {};
      const ends = legEnds_(l), from = ends.from, to = ends.to;
      return {
        id: id,
        from: from, to: to,                  // ICAO codes; "route" below is kept as the joined text for titles and old data
        route: from && to ? from + ' > ' + to : (from || to || oneLine_(l.route, 100)),
        date: date_(l.date),
        time: time_(l.time),                 // departure time, UTC
        arrive: time_(l.arrive),             // estimated arrival time, UTC (needed on the GAR form)
        reason: ['Based', 'Short Term Visit', 'Maintenance', 'Permanent Import', 'Repair'].indexOf(l.reason) >= 0 ? l.reason : '',   // blank = automatic (Based when the leg ends at the aircraft's base)
        aircraftId: String(l.aircraftId || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 20),   // which aircraft (see Aircraft list)
        crewIds: ids_(l.crewIds, 8),         // people from the directory: crew and passengers on this leg
        crewSet: bool_(l.crewSet),           // true once the crew has been edited (so an empty list means nobody, not the default pilot)
        paxIds: ids_(l.paxIds, 20),
        // GAR submitted: 'gar' is the UK GAR (or the only GAR when the airports are not both known yet), 'garFr' the French one.
        // Older legs had one GAR for the destination country, so a French-destination GAR that was ticked becomes the French one.
        gar: l.garFr === undefined && l.dest === 'FR' ? false : bool_(l.gar),
        garFr: l.garFr === undefined ? (l.dest === 'FR' && bool_(l.gar)) : bool_(l.garFr),
        planMade: bool_(l.planMade) || bool_(l.plan),          // flight plan created (then filed: 'plan'); a filed plan counts as created
        plan: bool_(l.plan),
        handling: bool_(l.handling),
        fpDueEventId: p.fpDueEventId || '',
        fpOpenEventId: p.fpOpenEventId || '',
        fpSig: p.fpSig || '',
        garDueEventId: p.garDueEventId || '',
        garOpenEventId: p.garOpenEventId || '',
        garSig: p.garSig || '',
        garFrDueEventId: p.garFrDueEventId || '',
        garFrOpenEventId: p.garFrOpenEventId || '',
        garFrSig: p.garFrSig || '',
        blockEventId: p.blockEventId || '',   // the calendar block for the leg itself (departure to arrival)
        blockSig: p.blockSig || ''
      };
    }),
    tasks: arr(inp.tasks, 50).map(function (t) {
      return { id: itemId_(t.id), label: oneLine_(t.label, 120) || 'Task', done: bool_(t.done) };
    }),
    created: stored ? stored.created : now,
    updated: now,
    eventId: stored ? (stored.eventId || '') : '',
    calSig: stored ? (stored.calSig || '') : ''
  };
  if (!j.title) j.title = autoTitle_(j);
  return j;
}

/** Time must not run backwards: refuses a job that ends before it starts, travel that arrives before it leaves, or a stay that ends before it begins. */
function validateJob_(j) {
  const fmt = function (d, t) { return nice_(d) + (t ? ' ' + t : ''); };
  if (j.startDate) {
    const endDate = j.endDate || j.startDate;
    if (endDate + 'T' + (j.endTime || '23:59') < j.startDate + 'T' + (j.startTime || '00:00')) {
      throw new Error('This job ends (' + fmt(endDate, j.endTime) + ') before it starts (' + fmt(j.startDate, j.startTime) + '). Check the dates and times.');
    }
  }
  j.flights.forEach(function (f) {
    if (f.depart && f.arrive && f.arrive < f.depart) {
      throw new Error('Travel' + (f.route ? ' ' + f.route : '') + ' arrives (' + nice_(f.arrive.slice(0, 10)) + ' ' + f.arrive.slice(11) + ') before it departs (' + nice_(f.depart.slice(0, 10)) + ' ' + f.depart.slice(11) + ').');
    }
  });
  j.stays.forEach(function (s) {
    if (s.checkIn && s.checkOut && s.checkOut < s.checkIn) {
      throw new Error('Accommodation' + (s.location ? ' ' + s.location : '') + ' checks out (' + nice_(s.checkOut) + ') before it checks in (' + nice_(s.checkIn) + ').');
    }
  });
}

/** The starting checklist for a confirmed job. Each part is filled in only if it is empty, so legs entered while the job was tentative are kept. */
function seedChecklist_(job) {
  if (!job.flights.length) job.flights = [
    { id: newId_('i'), dir: 'out', route: '', flightNo: '', depart: '', arrive: '', ref: '', booked: false, checkedIn: false, driveTime: '', mode: 'flight', commercial: true, eventId: '', sig: '' },
    { id: newId_('i'), dir: 'return', route: '', flightNo: '', depart: '', arrive: '', ref: '', booked: false, checkedIn: false, driveTime: '', mode: 'flight', commercial: true, eventId: '', sig: '' }
  ];
  if (!job.stays.length) job.stays = [{ id: newId_('i'), location: '', checkIn: job.startDate, checkOut: (job.endDate && job.endDate > job.startDate ? job.endDate : addDaysIso_(job.startDate, 1)), ref: '', booked: false }];
  if (!job.legs.length) job.legs = [{ id: newId_('i'), route: '', from: '', to: '', date: job.startDate, time: '',
    gar: false, garFr: false, plan: false, planMade: false, handling: false, fpDueEventId: '', fpOpenEventId: '', fpSig: '',
    garDueEventId: '', garOpenEventId: '', garSig: '', garFrDueEventId: '', garFrOpenEventId: '', garFrSig: '' }];
  if (!job.tasks.length) job.tasks = [
    { id: newId_('i'), label: 'Send invoice', done: false },
    { id: newId_('i'), label: 'Invoice paid', done: false },
    { id: newId_('i'), label: 'Log expenses and receipts', done: false },
    { id: newId_('i'), label: 'Expenses paid', done: false }
  ];
}

function autoTitle_(j) {
  const first = String(j.notes || '').split(/\r?\n/)[0].trim();
  return (first || j.location || 'New job').slice(0, 60);
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

function calendar_() {
  if (_mem_.cal) return _mem_.cal;
  let cal;
  if (!CONFIG.CALENDAR_NAME) {
    cal = CalendarApp.getDefaultCalendar();
  } else {
    const props = PropertiesService.getScriptProperties();
    const id = props.getProperty('CALENDAR_ID');
    if (id) cal = CalendarApp.getCalendarById(id);
    if (!cal) {
      const found = CalendarApp.getCalendarsByName(CONFIG.CALENDAR_NAME).filter(function (c) { return c.isOwnedByMe(); });
      cal = found.length ? found[0] : CalendarApp.createCalendar(CONFIG.CALENDAR_NAME);
      props.setProperty('CALENDAR_ID', cal.getId());
    }
  }
  _mem_.cal = cal;
  return cal;
}

/** Brings the job's calendar events in line with the job. Returns '' or an error message. */
function sync_(job) {
  try {
    syncJobEvent_(job);
    syncFlightEvents_(job);
    syncLegBlocks_(job);
    syncStayEvents_(job);
    syncLegEvents_(job);
    return '';
  } catch (err) {
    return 'Calendar sync failed: ' + (err && err.message ? err.message : err);
  }
}

function jobSig_(job) {
  return JSON.stringify([job.status, job.title, job.notes, job.location,
    job.startDate, job.startTime, job.endDate, job.endTime]);
}

/**
 * The overall job span (start date to end date) is shown in the app only. The calendar holds just the flight legs,
 * travel to / from / between jobs, accommodation and the GAR deadline reminders. This removes any whole-job event
 * made by an earlier version.
 */
function syncJobEvent_(job) {
  if (job.eventId) {
    try { const ev = getEvent_(calendar_(), job.eventId); if (ev) { ev.deleteEvent(); log_('calendar removed', job, 'whole-job event removed (the job span is shown in the app only)'); } } catch (e) { console.error(e); }
  }
  job.eventId = '';
  job.calSig = '';
}

function syncFlightEvents_(job) {
  const cal = calendar_();
  const live = job.status === 'confirmed' || job.status === 'completed';
  job.flights.forEach(function (f) {
    const ev = f.eventId ? getEvent_(cal, f.eventId) : null;
    const want = live && f.depart;
    if (!want) {
      if (ev) { ev.deleteEvent(); log_('calendar removed', job, 'travel ' + f.dir + ' ' + (f.route || '') + ' (no longer wanted: ' + (live ? 'no departure' : 'job ' + job.status) + ')'); }
      f.eventId = '';
      f.sig = '';
      return;
    }
    const sig = JSON.stringify([job.title, f.dir, f.route, f.flightNo, f.depart, f.arrive, f.ref, f.booked, f.checkedIn, f.mode, f.driveTime]);
    const plan = f.mode === 'car' ? reminderPlan_(CONFIG.DRIVE_REMINDER_MINUTES, false)
      : f.mode !== 'flight' ? reminderPlan_(CONFIG.TRAVEL_REMINDER_MINUTES, false)
      : f.checkedIn ? reminderPlan_([], false)
      : reminderPlan_(CONFIG.FLIGHT_REMINDER_MINUTES, CONFIG.EMAIL_FLIGHT_REMINDERS);
    if (ev && f.sig === sig) {
      if (remindersOk_(ev, plan)) return;                       // nothing changed and the reminders are really on the event
      log_('calendar reminders missing', job, 'travel ' + f.dir + ' ' + (f.route || '') + ': Google has popup ' + safeList_(ev, 'getPopupReminders') + ', email ' + safeList_(ev, 'getEmailReminders') + '; putting them back (' + planText_(plan) + ')');
    }

    const dp = f.depart.split('T');
    const start = parseDT_(dp[0], dp[1]);
    let end = null;
    if (f.mode === 'car') {                                   // driving: block out the whole drive
      const dm = f.driveTime ? +f.driveTime.slice(0, 2) * 60 + +f.driveTime.slice(3) : 0;
      end = new Date(start.getTime() + (dm || 60) * 60000);
    } else if (f.arrive) {
      const ap = f.arrive.split('T');
      end = parseDT_(ap[0], ap[1]);
    }
    if (!end || end <= start) end = new Date(start.getTime() + CONFIG.FLIGHT_DEFAULT_MINUTES * 60000);

    const icon = { flight: '\u2708', train: '\uD83D\uDE86', car: '\uD83D\uDE97', other: '\uD83D\uDE8C' }[f.mode] || '\u2708';
    const title = icon + ' ' + [f.flightNo, f.route].filter(Boolean).join(' ') +
      (f.flightNo || f.route ? ' - ' : '') + (f.dir === 'return' ? 'return' : 'outbound') + ' (' + job.title + ')';
    const desc = [
      { flight: 'Commercial flight', train: 'Train', car: 'Drive', other: 'Travel' }[f.mode] + ' for job: ' + job.title,
      f.booked ? 'Booked' + (f.ref ? ' - ref ' + f.ref : '') : 'NOT BOOKED YET',
      f.mode === 'car' ? 'Drive time blocked out: ' + (f.driveTime ? f.driveTime.replace(':', ' h ') + ' min' : 'not set - 1 h blocked, add the drive time in the app') + '. Reminder ' + CONFIG.DRIVE_REMINDER_MINUTES.join(', ') + ' min before setting off.'
        : f.mode !== 'flight' ? 'Reminder: ' + CONFIG.TRAVEL_REMINDER_MINUTES.map(function (m) { return (m / 60) + ' h'; }).join(' and ') + ' before departure.'
        : f.checkedIn ? 'Checked in - check-in reminders switched off.'
        : 'Check-in reminders: ' + CONFIG.FLIGHT_REMINDER_MINUTES.map(function (m) { return (m / 60) + ' h'; }).join(' and ') + ' before departure.',
      appUrl_() ? 'Open checklist: ' + appUrl_() + '?job=' + job.id : ''
    ].filter(Boolean).join('\n');

    let e2 = ev;
    if (!e2) {
      e2 = cal.createEvent(title, start, end, { description: desc });
    } else {
      e2.setTitle(title);
      e2.setDescription(desc);
      e2.setTime(start, end);
    }
    e2.setColor(CalendarApp.EventColor[CONFIG.COLOURS.flight]);
    if (typeof e2.setTransparency === 'function') e2.setTransparency(CalendarApp.EventTransparency.OPAQUE);   // show as busy: the drive really is blocked out
    const what = 'travel ' + f.mode + ' ' + (f.route || '');
    if (f.mode === 'car') setReminders_(e2, CONFIG.DRIVE_REMINDER_MINUTES, false, job, what);
    else if (f.mode !== 'flight') setReminders_(e2, CONFIG.TRAVEL_REMINDER_MINUTES, false, job, what);   // trains / other travel: a simple heads-up
    else if (f.checkedIn) setReminders_(e2, [], false, job, what);      // already checked in: no more check-in reminders (the event stays)
    else setReminders_(e2, CONFIG.FLIGHT_REMINDER_MINUTES, CONFIG.EMAIL_FLIGHT_REMINDERS, job, what);
    logCal_(ev ? 'updated' : 'created', 'travel ' + f.mode + ' (reminders ' + planText_(plan) + ')', job, title, start, end, false);
    f.eventId = e2.getId();
    f.sig = sig;
  });
}

/**
 * Deadline window for a leg and a rule (all times UTC). Needs the leg date + departure time.
 *   rule.earliest = hours before departure that is the earliest allowed ('' = no limit)
 *   rule.latest   = hours before departure that is the latest allowed ('' = the departure itself)
 */
function legWindow_(l, rule) {
  if (!rule || !l.date || !l.time) return null;
  const p = l.date.split('-').map(Number), q = l.time.split(':').map(Number);
  const dep = Date.UTC(p[0], p[1] - 1, p[2], q[0], q[1]);
  const early = (rule.earliest === '' || rule.earliest == null) ? null : Number(rule.earliest);
  const late = (rule.latest === '' || rule.latest == null) ? 0 : Number(rule.latest);
  return { dep: dep, opens: early == null ? null : dep - early * 3600000, due: dep - late * 3600000 };
}

function utcText_(ms) {
  return Utilities.formatDate(new Date(ms), 'UTC', 'EEE d MMM HH:mm') + ' UTC';
}

/**
 * Which GARs a flight needs, worked out from the two ICAO airport codes (the pilot enters nothing else):
 *   UK GAR     - when exactly one end is in the UK (flying in or out of the UK)
 *   GENDEC - when exactly one end is in France (flying in or out of France)
 * Northern Ireland (EGA...), Jersey / Guernsey / Alderney (EGJ...) and the Isle of Man (EGNS) do NOT count as the UK here,
 * so a flight between any of them and the rest of the UK needs a UK GAR. Returns null until both airports are known.
 */
function jurisdiction_(code) {
  const c = String(code || '').toUpperCase();
  if (!/^[A-Z]{4}$/.test(c)) return '';
  if (c.indexOf('EGA') === 0) return 'NI';
  if (c.indexOf('EGJ') === 0) return 'CI';
  if (c === 'EGNS') return 'IOM';
  if (c === 'EGYP') return 'OTHER';
  return c.indexOf('EG') === 0 ? 'UK' : c.indexOf('LF') === 0 ? 'FR' : 'OTHER';
}
function garNeeds_(l) {
  const a = jurisdiction_(l.from), b = jurisdiction_(l.to);
  if (!a || !b) return null;
  const isl = function (j) { return j === 'NI' || j === 'CI' || j === 'IOM'; };
  const ukish = function (j) { return j === 'UK' || j === 'NI'; };   // Northern Ireland is UK territory
  return { uk: ukish(a) !== ukish(b) || (isl(a) && isl(b) && a !== b) || (ukish(a) && ukish(b) && a !== b), fr: (a === 'FR') !== (b === 'FR') };
}
/** UK GAR: submitted at least 2 hours before departure. */
function garRuleUk_(l) {
  const n = garNeeds_(l);
  return n && n.uk ? { earliest: '', latest: 2 } : null;
}
/**
 * GENDEC: at least 48 hours before departure when the departure is on a Saturday or Sunday, 24 hours on a weekday.
 * The weekday is that of the departure in Paris time.
 */
function garRuleFr_(l) {
  const n = garNeeds_(l);
  if (!n || !n.fr) return null;
  if (!l.date) return { earliest: '', latest: 24 };
  const p = l.date.split('-').map(Number), q = (l.time || '12:00').split(':').map(Number);
  const dow = Number(Utilities.formatDate(new Date(Date.UTC(p[0], p[1] - 1, p[2], q[0], q[1])), 'Europe/Paris', 'u')); // 1 = Mon .. 7 = Sun
  return { earliest: '', latest: dow <= 5 ? 24 : 48 };
}

const WINDOW_KINDS_ = [
  { name: 'UK GAR', text: 'UK GAR', box: 'UK GAR submitted', doneKey: 'gar',
    due: 'garDueEventId', open: 'garOpenEventId', sig: 'garSig',
    rule: garRuleUk_,
    extra: function (l) { return [garRuleUk_(l)]; },
    minutes: function () { return CONFIG.UK_GAR_REMINDER_MINUTES; } },
  { name: 'GENDEC', text: 'GENDEC', box: 'GENDEC submitted', doneKey: 'garFr',
    due: 'garFrDueEventId', open: 'garFrOpenEventId', sig: 'garFrSig',
    rule: garRuleFr_,
    extra: function (l) { return [garRuleFr_(l)]; },
    minutes: function () { return CONFIG.GAR_REMINDER_MINUTES; } }
];

function legEventIds_(l) {
  const ids = [];
  if (l.blockEventId) ids.push(l.blockEventId);
  WINDOW_KINDS_.forEach(function (k) { if (l[k.due]) ids.push(l[k.due]); if (l[k.open]) ids.push(l[k.open]); });
  if (l.fpDueEventId) ids.push(l.fpDueEventId);     // flight plan reminders were dropped (no filing rule): old ones are cleaned up
  if (l.fpOpenEventId) ids.push(l.fpOpenEventId);
  return ids;
}

/**
 * Each stay with a check-in date becomes an all-day calendar event across its nights (check-in to check-out, the end
 * date being exclusive as in Google Calendar), in the job's colour. Shown as free, so a hotel never blocks time.
 * Removed if the stay is deleted or the job is cancelled.
 */
function syncStayEvents_(job) {
  const cal = calendar_();
  const live = job.status === 'confirmed' || job.status === 'completed';   // nothing is booked until a job is confirmed
  job.stays.forEach(function (s) {
    const ev = s.stayEventId ? getEvent_(cal, s.stayEventId) : null;
    if (!live || !s.checkIn || s.notNeeded) {
      if (ev) { ev.deleteEvent(); log_('calendar removed', job, 'accommodation ' + (s.location || '') + ' (' + (s.notNeeded ? 'not required' : !live ? 'job ' + job.status : 'no check-in date') + ')'); }
      s.stayEventId = ''; s.staySig = '';
      return;
    }
    const sig = JSON.stringify([job.status, job.title, s.location, s.checkIn, s.checkOut, s.ref, s.booked]);
    if (ev && s.staySig === sig) return;
    const out = s.checkOut && s.checkOut > s.checkIn ? s.checkOut : addDaysISO_(s.checkIn, 1);
    const nights = Math.round((parseYMD_(out) - parseYMD_(s.checkIn)) / 86400000);
    const title = '\uD83C\uDFE8 ' + (s.location || 'Accommodation') + ' (' + nights + (nights === 1 ? ' night' : ' nights') + ')' + (s.booked ? '' : ' - to book');
    const desc = [
      'Accommodation for job: ' + job.title + ' (' + job.status + ')',
      'Check-in ' + nice_(s.checkIn) + ', check-out ' + nice_(out) + ' (' + nights + (nights === 1 ? ' night' : ' nights') + ')',
      s.ref ? 'Booking ref / notes: ' + s.ref : '',
      s.booked ? 'Booked' : 'NOT YET BOOKED',
      appUrl_() ? 'Open checklist: ' + appUrl_() + '?job=' + job.id : ''
    ].filter(Boolean).join('\n');
    const start = parseYMD_(s.checkIn), end = parseYMD_(out);
    let e2 = ev;
    if (!e2) e2 = cal.createAllDayEvent(title, start, end, { description: desc, location: s.location });
    else { e2.setTitle(title); e2.setDescription(desc); e2.setLocation(s.location); e2.setAllDayDates(start, end); }
    e2.setColor(CalendarApp.EventColor[CONFIG.COLOURS[job.status] || CONFIG.COLOURS.confirmed]);
    if (typeof e2.setTransparency === 'function') e2.setTransparency(CalendarApp.EventTransparency.TRANSPARENT);
    e2.removeAllReminders();
    logCal_(ev ? 'updated' : 'created', 'accommodation', job, title, start, end, true);
    s.stayEventId = e2.getId(); s.staySig = sig;
  });
}

/** UTC start and end of a flight leg you operate. Arrival is a time of day: earlier than departure means the next day. No arrival yet: a short placeholder block. */
function legSpan_(l) {
  if (!l.date || !l.time) return null;
  const p = l.date.split('-').map(Number), q = l.time.split(':').map(Number);
  const start = Date.UTC(p[0], p[1] - 1, p[2], q[0], q[1]);
  let end = start + CONFIG.LEG_DEFAULT_MINUTES * 60000;
  if (l.arrive) {
    const a = l.arrive.split(':').map(Number);
    end = Date.UTC(p[0], p[1] - 1, p[2], a[0], a[1]);
    if (end <= start) end += 86400000;
  }
  return { start: new Date(start), end: new Date(end), guessed: !l.arrive };
}

/**
 * Every leg with a date and departure time gets its own calendar block, departure to arrival, in the job's colour
 * (orange while tentative, green once confirmed, so it simply turns green on confirming). Shown as busy so
 * the time between legs and between jobs is visible. Removed when the job is cancelled.
 */
function syncLegBlocks_(job) {
  const cal = calendar_();
  const live = job.status === 'tentative' || job.status === 'confirmed' || job.status === 'completed';
  job.legs.forEach(function (l) {
    const ev = l.blockEventId ? getEvent_(cal, l.blockEventId) : null;
    const span = live ? legSpan_(l) : null;
    if (!span) {
      if (ev) { ev.deleteEvent(); log_('calendar removed', job, 'flight leg ' + (l.from || '') + '>' + (l.to || '') + ' (' + (live ? 'no date or departure time' : 'job ' + job.status) + ')'); }
      l.blockEventId = ''; l.blockSig = '';
      return;
    }
    const sig = JSON.stringify([job.status, job.title, l.from, l.to, l.route, l.date, l.time, l.arrive]);
    if (ev && l.blockSig === sig) return;
    const title = '\u2708\uFE0F ' + (l.from && l.to ? l.from + ' > ' + l.to : (l.route || 'Flight')) + ' (' + job.title + ')' + (job.status === 'tentative' ? ' - tentative' : '');
    const desc = [
      'Flight leg for job: ' + job.title + ' (' + job.status + ')',
      'Departs ' + l.time + ' UTC' + (l.arrive ? ', arrives ' + l.arrive + ' UTC' : ''),
      span.guessed ? 'No arrival time entered yet: ' + CONFIG.LEG_DEFAULT_MINUTES + ' min blocked. Add the arrival time in the app.' : '',
      appUrl_() ? 'Open checklist: ' + appUrl_() + '?job=' + job.id : ''
    ].filter(Boolean).join('\n');
    let e2 = ev;
    if (!e2) e2 = cal.createEvent(title, span.start, span.end, { description: desc });
    else { e2.setTitle(title); e2.setDescription(desc); e2.setTime(span.start, span.end); }
    e2.setColor(CalendarApp.EventColor[CONFIG.COLOURS[job.status] || CONFIG.COLOURS.confirmed]);
    if (typeof e2.setTransparency === 'function') e2.setTransparency(CalendarApp.EventTransparency.OPAQUE);
    e2.removeAllReminders();                 // the deadline events carry the reminders; this is just the block
    logCal_(ev ? 'updated' : 'created', 'flight leg' + (span.guessed ? ' (no arrival time, placeholder length)' : ''), job, title, span.start, span.end, false);
    l.blockEventId = e2.getId(); l.blockSig = sig;
  });
}

/**
 * For every unfiled/unsubmitted leg: a "deadline" event (with reminders) and, if the rule has an
 * "earliest" limit, a "window opens" event. Ticking the box (or cancelling/completing the job) removes them.
 */
function syncLegEvents_(job) {
  const live = job.status === 'confirmed';
  job.legs.forEach(function (l) {
    if (l.fpDueEventId || l.fpOpenEventId) {     // the old flight plan deadline events: there is no flight plan rule any more
      [l.fpDueEventId, l.fpOpenEventId].forEach(function (id) { if (id) { try { deleteEvent_(id); } catch (e) { console.error(e); } } });
      l.fpDueEventId = ''; l.fpOpenEventId = ''; l.fpSig = '';
    }
    WINDOW_KINDS_.forEach(function (k) { syncWindowEvents_(job, l, k, live); });
  });
}

function syncWindowEvents_(job, l, k, live) {
  const cal = calendar_();
  const now = Date.now();
  const w = live && !l[k.doneKey] ? legWindow_(l, k.rule(l)) : null;
  const dueEv = l[k.due] ? getEvent_(cal, l[k.due]) : null;
  const openEv = l[k.open] ? getEvent_(cal, l[k.open]) : null;

  if (!w) {
    if (dueEv) dueEv.deleteEvent();
    if (openEv) openEv.deleteEvent();
    l[k.due] = ''; l[k.open] = ''; l[k.sig] = '';
    return;
  }

  const sig = JSON.stringify([job.title, l.route, l.date, l.time, k.extra(l)]);
  const wantOpen = w.opens != null && w.opens >= now;
  const wantDue = w.due >= now;
  if (l[k.sig] === sig && (dueEv || !wantDue) && (openEv || !wantOpen)) return;   // unchanged

  const what = (l.route || 'leg') + ' (' + job.title + ')';
  const url = appUrl_();
  const desc = [
    k.text + ' for ' + what,
    'Departure: ' + utcText_(w.dep),
    w.opens != null ? 'Filing opens: ' + utcText_(w.opens) : '',
    'Filing deadline: ' + utcText_(w.due),
    'Tick "' + k.box + '" in Pilot Jobs to stop these reminders.',
    url ? 'Open checklist: ' + url + '?job=' + job.id : ''
  ].filter(Boolean).join('\n');

  if (wantDue) {
    const start = new Date(w.due), end = new Date(w.due + 15 * 60000);
    const title = '\u26A0 ' + k.name + ' DEADLINE: ' + what;
    let ev = dueEv;
    if (!ev) ev = cal.createEvent(title, start, end, { description: desc });
    else { ev.setTitle(title); ev.setDescription(desc); ev.setTime(start, end); }
    ev.setColor(CalendarApp.EventColor[CONFIG.COLOURS.flightPlanDue]);
    setReminders_(ev, k.minutes(), CONFIG.EMAIL_FLIGHT_PLAN_REMINDERS);
    logCal_(dueEv ? 'updated' : 'created', k.name + ' deadline reminder (reminders ' + k.minutes().join('/') + ' min before)', job, title, start, end, false);
    l[k.due] = ev.getId();
  }   // a deadline that has already passed is left as it is (the app shows it as overdue)

  if (wantOpen) {
    const start = new Date(w.opens), end = new Date(w.opens + 15 * 60000);
    const title = k.text + ' window opens: ' + what;
    let ev = openEv;
    if (!ev) ev = cal.createEvent(title, start, end, { description: desc });
    else { ev.setTitle(title); ev.setDescription(desc); ev.setTime(start, end); }
    ev.setColor(CalendarApp.EventColor[CONFIG.COLOURS.flightPlanOpen]);
    setReminders_(ev, [0], CONFIG.EMAIL_FLIGHT_PLAN_REMINDERS);
    l[k.open] = ev.getId();
  } else if (openEv) {                 // window already open, so the "opens" marker is no longer useful
    openEv.deleteEvent();
    l[k.open] = '';
  }
  l[k.sig] = sig;
}

/** Popup reminders at each time, then emails for the first and last (Calendar allows 5 per event). */
/** Which popup and email reminders an event should carry: a popup for each time (max 5), then emails for the first and last. */
function reminderPlan_(minutes, withEmail) {
  const plan = { popup: [], email: [] };
  let n = 0;
  minutes.forEach(function (m) { if (n < 5) { plan.popup.push(m); n++; } });
  if (withEmail && minutes.length) {
    const ends = [minutes[0]];
    if (minutes.length > 1) ends.push(minutes[minutes.length - 1]);
    ends.forEach(function (m) { if (n < 5) { plan.email.push(m); n++; } });
  }
  return plan;
}
function sameMinutes_(a, b) {
  const s = function (x) { return (x || []).slice().sort(function (p, q) { return p - q; }).join(','); };
  return s(a) === s(b);
}
/** Read the reminders back from Google and compare them with the plan: Google, not our description text, is what sends the alerts. */
function remindersOk_(ev, plan) {
  try { return sameMinutes_(ev.getPopupReminders(), plan.popup) && sameMinutes_(ev.getEmailReminders(), plan.email); }
  catch (e) { return false; }
}
function planText_(plan) { return 'popup ' + (plan.popup.join('/') || 'none') + ', email ' + (plan.email.join('/') || 'none') + ' (minutes before)'; }
function setReminders_(ev, minutes, withEmail, job, what) {
  const plan = reminderPlan_(minutes, withEmail);
  ev.removeAllReminders();
  plan.popup.forEach(function (m) { ev.addPopupReminder(m); });
  plan.email.forEach(function (m) { ev.addEmailReminder(m); });
  if (!remindersOk_(ev, plan)) log_('REMINDERS NOT APPLIED', job || '', (what || 'event') + ': wanted ' + planText_(plan) + '; Google has popup ' + safeList_(ev, 'getPopupReminders') + ', email ' + safeList_(ev, 'getEmailReminders'));
  return plan;
}
function safeList_(ev, fn) { try { return (ev[fn]() || []).join('/') || 'none'; } catch (e) { return 'unreadable'; } }

function deleteAllEvents_(job) {
  try { if (job.eventId) deleteEvent_(job.eventId); } catch (e) { console.error(e); }
  job.flights.forEach(function (f) {
    try { if (f.eventId) deleteEvent_(f.eventId); } catch (e) { console.error(e); }
  });
  job.stays.forEach(function (s) {
    try { if (s.stayEventId) deleteEvent_(s.stayEventId); } catch (e) { console.error(e); }
  });
  job.legs.forEach(function (l) {
    legEventIds_(l).forEach(function (id) { try { deleteEvent_(id); } catch (e) { console.error(e); } });
  });
}

function getEvent_(cal, id) {
  try { return cal.getEventById(id) || null; } catch (e) { return null; }
}

function deleteEvent_(id) {
  const ev = getEvent_(calendar_(), id);
  if (ev) ev.deleteEvent();
}

function eventTitle_(job) {
  return job.status === 'tentative' ? 'TENTATIVE: ' + job.title : job.title;
}

function eventDescription_(job) {
  const lines = [{ tentative: 'TENTATIVE - not yet confirmed', confirmed: 'CONFIRMED', completed: 'COMPLETED' }[job.status] || ''];
  if (job.startTime || job.endTime) lines.push('Times: ' + [job.startTime, job.endTime].filter(Boolean).join(' - '));
  if (job.notes) lines.push('', job.notes);
  const url = appUrl_();
  if (url) lines.push('', 'Open checklist: ' + url + '?job=' + job.id);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

function emailNewJob_(job) {
  try {
    const to = CONFIG.EMAIL_TO || Session.getEffectiveUser().getEmail();
    if (!to) return;
    const url = appUrl_();
    const statusWord = job.status === 'confirmed' ? 'Confirmed' : 'Tentative';
    const dates = job.startDate
      ? job.startDate + (job.startTime ? ' ' + job.startTime : '') +
        (job.endDate && job.endDate !== job.startDate ? ' to ' + job.endDate : '') +
        (job.endTime ? ' ' + job.endTime : '')
      : 'No date yet';
    const html =
      '<h2>' + esc_(job.title) + '</h2>' +
      '<p><b>Status:</b> ' + statusWord + '</p>' +
      '<p><b>Dates:</b> ' + esc_(dates) + '</p>' +
      (job.location ? '<p><b>Route / locations:</b> ' + esc_(job.location) + '</p>' : '') +
      (job.notes ? '<p><b>Notes:</b><br>' + esc_(job.notes).replace(/\n/g, '<br>') + '</p>' : '') +
      (url ? '<p><a href="' + url + '?job=' + job.id + '">Open in Pilot Jobs</a></p>' : '');
    const text = job.title + '\n' + statusWord + '\n' + dates +
      (job.location ? '\n' + job.location : '') + (job.notes ? '\n\n' + job.notes : '') +
      (url ? '\n\n' + url + '?job=' + job.id : '');
    MailApp.sendEmail({ to: to, subject: statusWord + ' job: ' + job.title, body: text, htmlBody: html });
  } catch (e) {
    console.error('Email failed: ' + e);
  }
}

// ---------------------------------------------------------------------------
// Storage (Google Sheet)
// ---------------------------------------------------------------------------

const _mem_ = {};

function ss_() {
  if (_mem_.ss) return _mem_.ss;
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SHEET_ID');
  let ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('Pilot Jobs - data');
    props.setProperty('SHEET_ID', ss.getId());
    const jobs = ss.getSheets()[0].setName('Jobs');
    const arch = ss.insertSheet('Archive');
    [jobs, arch].forEach(function (sh) {
      sh.getRange(1, 1, 1, 7).setValues([JOB_HEADERS_]).setFontWeight('bold');
      sh.setFrozenRows(1);
      [1, 4, 5, 6].forEach(function (c) { sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@'); });
    });
    arch.getRange(1, 6).setValue('archived');
    jobs.getRange(1, 6).setValue('updated');
  }
  _mem_.ss = ss;
  return ss;
}

function jobsSheet_() { return ss_().getSheetByName('Jobs'); }
function archiveSheet_() { return ss_().getSheetByName('Archive'); }

function parseJob_(s) {
  try {
    const j = JSON.parse(s);
    ['flights', 'stays', 'legs', 'tasks'].forEach(function (k) { if (!Array.isArray(j[k])) j[k] = []; });
    return j;
  } catch (e) { return null; }
}

function readSheet_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 7, last - 1, 1).getValues()
    .map(function (r) { return parseJob_(r[0]); })
    .filter(Boolean);
}

function findRow_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}

function readRow_(sh, id) {
  const r = findRow_(sh, id);
  return r ? parseJob_(sh.getRange(r, 7).getValue()) : null;
}

function cell_(v) {   // stop text being interpreted as a spreadsheet formula
  v = String(v == null ? '' : v);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function upsert_(sh, job, col6) {
  const clean = JSON.parse(JSON.stringify(job));
  delete clean.syncError;
  const row = [[job.id, job.status, cell_(job.title), job.startDate, job.endDate, col6, JSON.stringify(clean)]];
  const r = findRow_(sh, job.id);
  sh.getRange(r || sh.getLastRow() + 1, 1, 1, 7).setValues(row);
}

function removeRow_(sh, id) {
  const r = findRow_(sh, id);
  if (r) sh.deleteRow(r);
}

// ---------------------------------------------------------------------------
// People (crew and passengers), aircraft and GAR settings
// ---------------------------------------------------------------------------
// Kept in two extra tabs of the same "Pilot Jobs - data" spreadsheet in the pilot's own Google account:
//   Aircraft - one row per aircraft
// People are NOT in that spreadsheet: they hold passport data, so they have their own private one, "Pilot Jobs - people (private)".
// The GAR contact/address that applies to every flight lives in a script property.
// They are only sent to the page when it asks (getDirectory), not with every job load.

const PEOPLE_HEADERS_ = ['id', 'name', 'role', 'data (json)'];
const AIRCRAFT_HEADERS_ = ['id', 'registration', 'type', 'data (json)'];

/**
 * The People tab of the private spreadsheet. If the data spreadsheet still has a People tab (versions before 2026.12.09),
 * everyone is copied across, the copy is checked row by row, and only then is the old tab deleted.
 * Call it inside withLock_.
 */
function peopleSheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('PEOPLE_SHEET_ID');
  let ss;
  // if the saved spreadsheet can't be opened this throws: never silently start a new, empty one
  if (id) ss = SpreadsheetApp.openById(id);
  else {
    ss = SpreadsheetApp.create('Pilot Jobs - people (private)');
    ss.getSheets()[0].setName('People');
    props.setProperty('PEOPLE_SHEET_ID', ss.getId());
  }
  const sh = ss.getSheetByName('People');
  if (!sh) throw new Error('The People tab is missing from "Pilot Jobs - people (private)".');
  if (sh.getLastRow() < 1) {
    sh.getRange(1, 1, sh.getMaxRows(), 4).setNumberFormat('@');
    sh.getRange(1, 1, 1, 4).setValues([PEOPLE_HEADERS_]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const old = ss_().getSheetByName('People');
  if (old) movePeople_(old, sh);
  return sh;
}
function peopleRows_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 4).getValues().filter(function (r) { return r.join('') !== ''; });
}
function movePeople_(old, sh) {
  const from = peopleRows_(old);
  const have = {};
  peopleRows_(sh).forEach(function (r) { have[String(r[0])] = true; });
  const add = from.filter(function (r) { return !have[String(r[0])]; })
    .map(function (r) { return [String(r[0]), cell_(r[1]), cell_(r[2]), String(r[3])]; });
  if (add.length) {
    const start = sh.getLastRow() + 1;
    sh.getRange(start, 1, add.length, 4).setNumberFormat('@').setValues(add);
    SpreadsheetApp.flush();
  }
  const now = {};
  peopleRows_(sh).forEach(function (r) { now[String(r[0])] = String(r[3]); });
  const added = {};
  add.forEach(function (r) { added[r[0]] = r[3]; });
  const bad = from.filter(function (r) {
    const k = String(r[0]);
    return !(k in now) || (k in added && now[k] !== added[k]);
  });
  if (bad.length) throw new Error('Moving people to the private spreadsheet failed its check; nothing was deleted.');
  ss_().deleteSheet(old);
  log_('people moved', '', from.length + ' record(s) are now in the private spreadsheet; the old tab was deleted');
}

function recordsSheet_(name, headers) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, 4).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), 4).setNumberFormat('@');
  }
  return sh;
}

function readRecords_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 4, last - 1, 1).getValues().map(function (r) {
    try { return JSON.parse(r[0]); } catch (e) { return null; }
  }).filter(Boolean);
}

function saveRecord_(sh, rec, c2, c3) {
  const row = [[rec.id, cell_(c2), cell_(c3), JSON.stringify(rec)]];
  const r = findRow_(sh, rec.id);
  sh.getRange(r || sh.getLastRow() + 1, 1, 1, 4).setValues(row);
}

function recordsIfExists_(name) { const sh = ss_().getSheetByName(name); return sh ? readRecords_(sh) : []; }

function garSettings_() {
  let s = {};
  try { s = JSON.parse(PropertiesService.getScriptProperties().getProperty('GAR_SETTINGS') || '{}'); } catch (e) { s = {}; }
  return { contact: oneLine_(s.contact, 70), address: oneLine_(s.address, 200), defaultCrewId: oneLine_(s.defaultCrewId, 60) };
}

function getDirectory() {
  return {
    people: withLock_(function () { return readRecords_(peopleSheet_()); }),
    aircraft: readRecords_(recordsSheet_('Aircraft', AIRCRAFT_HEADERS_)),
    garSettings: garSettings_(),
    clients: readRecords_(recordsSheet_('Clients', CLIENT_HEADERS_)),
    business: businessSettings_()
  };
}

const COUNTRY_A3_ = /^[A-Z]{3}$/;
// The GAR form rejects accents and hyphens in names, so the cleaned-up text is also kept ready for export on the page.
function normalisePerson_(p) {
  p = p || {};
  const sex = ['Male', 'Female', 'Unspecified'].indexOf(p.sex) >= 0 ? p.sex : 'Unspecified';
  const tdType = ['Passport', 'Identity card', 'Other'].indexOf(p.tdType) >= 0 ? p.tdType : 'Passport';
  return {
    id: p.id ? itemId_(p.id) : newId_('p'),
    role: p.role === 'crew' ? 'crew' : 'passenger',
    surname: oneLine_(p.surname, 60),
    forenames: oneLine_(p.forenames, 80),
    sex: sex,
    dob: date_(p.dob),
    pob: oneLine_(p.pob, 80),
    nationality: COUNTRY_A3_.test(String(p.nationality || '').toUpperCase()) ? String(p.nationality).toUpperCase() : '',
    tdType: tdType,
    tdOther: oneLine_(p.tdOther, 60),
    tdCountry: COUNTRY_A3_.test(String(p.tdCountry || '').toUpperCase()) ? String(p.tdCountry).toUpperCase() : '',
    tdNumber: oneLine_(p.tdNumber, 30).replace(/\s+/g, '').toUpperCase(),
    tdExpiry: date_(p.tdExpiry),
    address: oneLine_(p.address, 200),
    aircraft: ids_(p.aircraft, 20)       // aircraft this person regularly flies on: they are listed first for that aircraft
  };
}

function savePerson(input) {
  return withLock_(function () {
    const p = normalisePerson_(input);
    if (!p.surname) throw new Error('A surname is needed.');
    saveRecord_(peopleSheet_(), p, p.surname + ', ' + p.forenames, p.role);
    return p;
  });
}

/**
 * Bulk-adds people (from a file the UK GAR service produces). A person already saved - same document number, or same name and
 * date of birth - is NOT replaced: only details that are still blank are filled in, so places of birth, addresses and regular
 * aircraft entered by hand are kept. Returns how many were added / completed / left alone.
 */
function importPeople(list) {
  return withLock_(function () {
    if (!Array.isArray(list)) throw new Error('Nothing to import.');
    if (list.length > 300) throw new Error('That is too many people at once (limit 300).');
    const sh = peopleSheet_();
    const have = readRecords_(sh);
    const keyOf = function (p) { return p.tdNumber ? 'N' + p.tdNumber : 'P' + [p.surname, p.forenames, p.dob].join('|').toUpperCase(); };
    const byKey = {};
    have.forEach(function (p) { byKey[keyOf(p)] = p; if (p.tdNumber) byKey['P' + [p.surname, p.forenames, p.dob].join('|').toUpperCase()] = p; });
    let added = 0, updated = 0, unchanged = 0;
    list.forEach(function (raw) {
      const p = normalisePerson_(Object.assign({}, raw, { id: '' }));
      if (!p.surname) return;
      const old = byKey[keyOf(p)] || byKey['P' + [p.surname, p.forenames, p.dob].join('|').toUpperCase()];
      if (!old) {
        saveRecord_(sh, p, p.surname + ', ' + p.forenames, p.role);
        byKey[keyOf(p)] = p; added++;
        return;
      }
      let changed = false;
      ['forenames', 'dob', 'pob', 'nationality', 'tdNumber', 'tdCountry', 'tdExpiry', 'address'].forEach(function (k) {
        if (!old[k] && p[k]) { old[k] = p[k]; changed = true; }
      });
      if (!old.sex || old.sex === 'Unspecified') { if (p.sex !== 'Unspecified') { old.sex = p.sex; changed = true; } }
      if (changed) { saveRecord_(sh, old, old.surname + ', ' + old.forenames, old.role); updated++; } else unchanged++;
    });
    return { added: added, updated: updated, unchanged: unchanged };
  });
}

function deletePerson(id) {
  return withLock_(function () {
    id = String(id || '');
    removeRow_(peopleSheet_(), id);
    // legs that still list this person simply skip them: the page ignores ids it can't find
    return { ok: true };
  });
}

function saveAircraft(input) {
  return withLock_(function () {
    input = input || {};
    const a = {
      id: input.id ? itemId_(input.id) : newId_('a'),
      reg: oneLine_(input.reg, 12).toUpperCase().replace(/[^A-Z0-9]/g, ''),   // no hyphens or spaces, as the GAR form wants
      type: oneLine_(input.type, 60),
      base: oneLine_(input.base, 40).toUpperCase(),
      owner: oneLine_(input.owner, 80),
      clientId: String(input.clientId || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 20),   // each aircraft belongs to one client; a client can have several aircraft
      mtowKg: Math.max(0, Math.min(1000000, Math.round(parseFloat(input.mtowKg) || 0))),
      reason: ['Based', 'Short Term Visit', 'Maintenance', 'Permanent Import', 'Repair'].indexOf(input.reason) >= 0 ? input.reason : 'Short Term Visit'
    };
    if (!a.reg) throw new Error('A registration is needed.');
    saveRecord_(recordsSheet_('Aircraft', AIRCRAFT_HEADERS_), a, a.reg, a.type);
    return a;
  });
}

function deleteAircraft(id) {
  return withLock_(function () {
    removeRow_(recordsSheet_('Aircraft', AIRCRAFT_HEADERS_), String(id || ''));
    return { ok: true };
  });
}

function saveGarSettings(input) {
  return withLock_(function () {
    input = input || {};
    const s = { contact: oneLine_(input.contact, 70), address: oneLine_(input.address, 200), defaultCrewId: oneLine_(input.defaultCrewId, 60) };   // the form allows 70 characters for the contact
    PropertiesService.getScriptProperties().setProperty('GAR_SETTINGS', JSON.stringify(s));
    return s;
  });
}

// ---------------------------------------------------------------------------
// Invoicing: clients, business details, invoices, PDF and emailing invoices to the pilot
// ---------------------------------------------------------------------------
// Clients and invoices live in two more tabs of the same spreadsheet (Clients, Invoices). The business letterhead and
// bank details live in a script property. An invoice is only ever turned into a PDF on request and into a Gmail DRAFT:
// nothing is emailed to a client until the pilot opens the draft in Gmail and presses Send himself.

const CLIENT_HEADERS_ = ['id', 'name', 'email', 'data (json)'];
const INVOICE_HEADERS_ = ['id', 'number', 'status', 'data (json)'];

function businessSettings_() {
  let s = {};
  try { s = JSON.parse(PropertiesService.getScriptProperties().getProperty('BUSINESS_SETTINGS') || '{}'); } catch (e) { s = {}; }
  const num = function (v, d) { v = parseFloat(v); return isFinite(v) && v >= 0 ? v : d; };
  return {
    name: oneLine_(s.name, 100), reviewEmail: oneLine_(s.reviewEmail, 200), address: oneLine_(s.address, 300), email: oneLine_(s.email, 100), phone: oneLine_(s.phone, 40),
    bankAccountName: oneLine_(s.bankAccountName, 100), sortCode: oneLine_(s.sortCode, 12), accountNumber: oneLine_(s.accountNumber, 20),
    terms: Math.round(num(s.terms, 30)), companyNo: oneLine_(s.companyNo, 20),
    prefix: oneLine_(s.prefix === undefined ? 'INV-' : s.prefix, 10).replace(/[^A-Za-z0-9\-_/]/g, ''),
    nextNumber: Math.max(1, Math.round(num(s.nextNumber, 1))), footer: str_(s.footer, 300).replace(/\s*\n\s*/g, ' ')
  };
}

function saveBusinessSettings(input) {
  return withLock_(function () {
    const cur = businessSettings_();
    const s = Object.assign({}, cur, input || {}, { nextNumber: input && input.nextNumber ? input.nextNumber : cur.nextNumber });
    PropertiesService.getScriptProperties().setProperty('BUSINESS_SETTINGS', JSON.stringify(s));
    return businessSettings_();
  });
}

function saveClient(input) {
  return withLock_(function () {
    input = input || {};
    const rate = parseFloat(input.rate), terms = parseInt(input.terms, 10);
    const c = { id: input.id ? itemId_(input.id) : newId_('c'), name: oneLine_(input.name, 100), email: oneLine_(input.email, 200),
      address: oneLine_(input.address, 300), rate: isFinite(rate) && rate > 0 ? rate : 0, terms: isFinite(terms) && terms >= 0 ? terms : 0 };
    if (!c.name) throw new Error('A client name is needed.');
    saveRecord_(recordsSheet_('Clients', CLIENT_HEADERS_), c, c.name, c.email);
    return c;
  });
}

function deleteClient(id) {
  return withLock_(function () { removeRow_(recordsSheet_('Clients', CLIENT_HEADERS_), String(id || '')); return { ok: true }; });
}

const round2_ = function (n) { return Math.round((+n || 0) * 100) / 100; };
function money_(n) { const v = round2_(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); return '£' + v; }
function todayISO_() { return Utilities.formatDate(new Date(), CONFIG.TIMEZONE || Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function addDaysISO_(iso, n) { const p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10); }
function daysBetween_(a, b) { const f = function (s) { const p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }; return Math.round((f(b) - f(a)) / 864e5); }
function nice_(iso) { const p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }

function readInvoice_(id) {
  const all = readRecords_(recordsSheet_('Invoices', INVOICE_HEADERS_));
  for (let i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return null;
}
function writeInvoice_(inv) { inv.updated = new Date().toISOString(); saveRecord_(recordsSheet_('Invoices', INVOICE_HEADERS_), inv, inv.number, inv.status); return inv; }

function saveInvoice(input) {
  return withLock_(function () {
    input = input || {};
    const biz = businessSettings_();
    const stored = input.id ? readInvoice_(String(input.id)) : null;
    if (stored && stored.status !== 'draft') throw new Error('This invoice has already been issued, so it can’t be edited. Void it and create a new one if the amounts were wrong.');
    const clients = readRecords_(recordsSheet_('Clients', CLIENT_HEADERS_));
    const client = clients.filter(function (c) { return c.id === input.clientId; })[0] || {};
    const lines = (Array.isArray(input.lines) ? input.lines : []).slice(0, 30).map(function (l) {
      const qty = parseFloat(l.qty), rate = parseFloat(l.rate);
      const q = isFinite(qty) ? qty : 0, r = isFinite(rate) ? rate : 0;
      return { desc: oneLine_(l.desc, 200), date: date_(l.date), qty: q, rate: r, amount: round2_(q * r) };
    }).filter(function (l) { return l.desc || l.amount; });
    const expenses = (Array.isArray(input.expenses) ? input.expenses : []).slice(0, 30).map(function (e) {
      return { desc: oneLine_(e.desc, 200), date: date_(e.date), amount: round2_(parseFloat(e.amount)) };
    }).filter(function (e) { return e.desc || e.amount; });
    if (!lines.length && !expenses.length) throw new Error('Add at least one line to the invoice.');
    const issue = date_(input.issueDate) || todayISO_();
    const terms = client.terms || biz.terms || 30;
    const inv = {
      id: stored ? stored.id : newId_('v'),
      number: '',
      jobId: String(input.jobId || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 20),
      jobIds: ids_(input.jobIds, 20),   // an invoice can cover several jobs
      jobTitle: oneLine_(input.jobTitle, 120),
      clientId: client.id || '',
      clientName: client.name || oneLine_(input.clientName, 100),
      clientEmail: client.email || oneLine_(input.clientEmail, 200),
      clientAddress: client.address || oneLine_(input.clientAddress, 300),
      issueDate: issue,
      dueDate: date_(input.dueDate) || addDaysISO_(issue, terms),
      status: 'draft', lines: lines, expenses: expenses,
      total: round2_(lines.reduce(function (t, l) { return t + l.amount; }, 0) + expenses.reduce(function (t, e) { return t + e.amount; }, 0)),
      notes: str_(input.notes, 1000), sentAt: '', paidAt: '', draftId: stored ? stored.draftId || '' : '', reminders: stored ? stored.reminders || [] : [],
      created: stored ? stored.created : new Date().toISOString()
    };
    if (!inv.clientName) throw new Error('Choose a client for the invoice.');
    // The reference is always generated: the client's initials followed by the invoice date as ddmmyy (Dawson Wam, 31 March 2026 -> DW310326).
    // Two invoices never share a reference (a "-2" is added if it is already used).
    const ref = invoiceRef_(inv.clientName, inv.issueDate);
    inv.number = uniqueInvoiceRef_(ref, inv.id);
    return writeInvoice_(inv);
  });
}

/** Initials of the words in a company name, leaving out words such as Limited / Ltd / LLP, then the date as ddmmyy. */
function invoiceRef_(name, iso) {
  const skip = { LIMITED: 1, LTD: 1, LLP: 1, PLC: 1, INC: 1, LLC: 1, THE: 1, AND: 1, '&': 1, CO: 1, COMPANY: 1 };
  const words = String(name || '').toUpperCase().split(/[^A-Z0-9&]+/).filter(function (w) { return w && !skip[w]; });
  const initials = words.map(function (w) { return w.charAt(0); }).join('').replace(/[^A-Z0-9]/g, '') || 'INV';
  const p = String(iso || '').split('-');
  return initials + (p.length === 3 ? p[2] + p[1] + p[0].slice(2) : '');
}
function uniqueInvoiceRef_(ref, ownId) {
  const used = {};
  readRecords_(recordsSheet_('Invoices', INVOICE_HEADERS_)).forEach(function (i) { if (i.id !== ownId) used[i.number] = true; });
  let r = ref, n = 2;
  while (used[r]) r = ref + '-' + (n++);
  return r;
}

function deleteInvoice(id) {
  return withLock_(function () {
    const inv = readInvoice_(String(id || ''));
    if (!inv) return { ok: true };
    if (inv.status !== 'draft') throw new Error('Only a draft invoice can be deleted. Use Void for one that was issued.');
    removeRow_(recordsSheet_('Invoices', INVOICE_HEADERS_), inv.id);
    return { ok: true };
  });
}

// Tick (or untick) a standard task such as "Send invoice" on the job, whether it is still active or already archived.
/** Ticks (or unticks) a task on every job the invoice covers. */
function tickJobTasks_(inv, label, done) {
  const all = (inv.jobIds && inv.jobIds.length ? inv.jobIds : [inv.jobId]).filter(Boolean);
  if (inv.jobId && all.indexOf(inv.jobId) < 0) all.push(inv.jobId);
  all.forEach(function (id) { tickJobTask_(id, label, done); });
}
function tickJobTask_(jobId, label, done) {
  if (!jobId) return;
  [jobsSheet_(), archiveSheet_()].some(function (sh) {
    const job = readRow_(sh, jobId);
    if (!job) return false;
    let hit = false;
    (job.tasks || []).forEach(function (t) { if (t.label === label && t.done !== done) { t.done = done; hit = true; } });
    if (hit) { job.updated = stampAfter_(job.updated); upsert_(sh, job, job.updated); }
    return true;
  });
}

/** action: 'sent' | 'paid' | 'unpaid' | 'void'. Ticking sent/paid also ticks the job's "Send invoice" / "Invoice paid" tasks. */
function setInvoiceStatus(id, action, date) {
  return withLock_(function () {
    const inv = readInvoice_(String(id || ''));
    if (!inv) throw new Error('Invoice not found.');
    const when = date_(date) || todayISO_();
    if (action === 'sent') {
      if (inv.status !== 'draft') throw new Error('This invoice is already marked as sent.');
      inv.status = 'sent'; inv.sentAt = when; tickJobTasks_(inv, 'Send invoice', true);
    } else if (action === 'paid') {
      if (inv.status !== 'sent' && inv.status !== 'draft') throw new Error('Only an issued invoice can be marked as paid.');
      if (inv.status === 'draft') { inv.sentAt = inv.sentAt || when; tickJobTasks_(inv, 'Send invoice', true); }
      inv.status = 'paid'; inv.paidAt = when; tickJobTasks_(inv, 'Invoice paid', true);
    } else if (action === 'unpaid') {
      if (inv.status !== 'paid') throw new Error('This invoice isn’t marked as paid.');
      inv.status = 'sent'; inv.paidAt = ''; tickJobTasks_(inv, 'Invoice paid', false);
    } else if (action === 'void') {
      if (inv.status === 'void') return inv;
      inv.status = 'void';
    } else throw new Error('Unknown action.');
    return writeInvoice_(inv);
  });
}

function invoiceHtml_(inv, biz) {
  const row = function (cells, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '>' + cells.join('') + '</tr>'; };
  const td = function (v, a) { return '<td' + (a ? ' style="text-align:' + a + '"' : '') + '>' + v + '</td>'; };
  const th = function (v, a) { return '<th' + (a ? ' style="text-align:' + a + '"' : '') + '>' + v + '</th>'; };
  const lines = inv.lines.map(function (l) { return row([td(esc_(l.desc)), td(String(l.qty), 'right'), td(money_(l.rate), 'right'), td(money_(l.amount), 'right')]); }).join('');
  const exp = inv.expenses.length ? '<h3>Expenses</h3><table>' + row([th('Description'), th('Amount', 'right')]) +
    inv.expenses.map(function (e) { return row([td(esc_(e.desc)), td(money_(e.amount), 'right')]); }).join('') + '</table>' : '';
  const br = function (s) { return esc_(s).replace(/,\s*/g, '<br>'); };
  const bank = (biz.bankAccountName || biz.sortCode || biz.accountNumber) ?
    '<h3>How to pay</h3><p>Bank transfer to:<br>Account name: ' + esc_(biz.bankAccountName) + '<br>Sort code: ' + esc_(biz.sortCode) + '<br>Account number: ' + esc_(biz.accountNumber) +
    '<br>Reference: ' + esc_(inv.number) + '</p>' : '';
  return '<html><head><meta charset="utf-8"><style>body{font-family:Arial,Helvetica,sans-serif;font-size:11pt;color:#222;margin:0}' +
    'h1{font-size:22pt;margin:0 0 4px;color:#14365C}h3{font-size:11pt;margin:18px 0 4px;color:#14365C}table{width:100%;border-collapse:collapse;margin-top:6px}' +
    'th{background:#eef3f9;text-align:left;padding:6px;border-bottom:1px solid #c5d3e3}td{padding:6px;border-bottom:1px solid #e5e5e5;vertical-align:top}' +
    '.tot td{font-weight:bold;border-top:2px solid #14365C;border-bottom:none}.small{font-size:9pt;color:#555}</style></head><body>' +
    '<table style="margin:0"><tr><td style="border:none;padding:0"><h1>INVOICE</h1><div><b>' + esc_(biz.name) + '</b><br>' + br(biz.address) + (biz.email ? '<br>' + esc_(biz.email) : '') + (biz.phone ? '<br>' + esc_(biz.phone) : '') + (biz.companyNo ? '<br>Company no. ' + esc_(biz.companyNo) : '') + '</div></td>' +
    '<td style="border:none;padding:0;text-align:right;vertical-align:top"><b>Invoice number:</b> ' + esc_(inv.number) + '<br><b>Date:</b> ' + nice_(inv.issueDate) + '<br><b>Due:</b> ' + nice_(inv.dueDate) + '</td></tr></table>' +
    '<h3>Bill to</h3><p><b>' + esc_(inv.clientName) + '</b><br>' + br(inv.clientAddress) + '</p>' +
    (inv.jobTitle ? '<p class="small">Job: ' + esc_(inv.jobTitle) + '</p>' : '') +
    '<table>' + row([th('Description'), th('Qty', 'right'), th('Rate', 'right'), th('Amount', 'right')]) + lines + '</table>' + exp +
    '<table style="width:50%;margin-left:50%"><tr class="tot"><td>Total due</td><td style="text-align:right">' + money_(inv.total) + '</td></tr></table>' +
    bank + (inv.notes ? '<p>' + esc_(inv.notes) + '</p>' : '') + (biz.footer ? '<p class="small">' + esc_(biz.footer) + '</p>' : '') + '</body></html>';
}

function invoicePdf_(inv) {
  return Utilities.newBlob(invoiceHtml_(inv, businessSettings_()), 'text/html', inv.number + '.html').getAs('application/pdf').setName(inv.number + '.pdf');
}

/** The PDF as text, so the page can offer it as a download. */
function getInvoicePdf(id) {
  const inv = readInvoice_(String(id || ''));
  if (!inv) throw new Error('Invoice not found.');
  const pdf = invoicePdf_(inv);
  return { name: pdf.getName(), base64: Utilities.base64Encode(pdf.getBytes()) };
}

// ---------------------------------------------------------------------------
// Backup of generated files (GARs, invoices) to Google Drive:
//   Pilot Jobs - documents / <aircraft registration> / <yyyy-mm> / <yyyy-mm-dd>_<prefix>.<ext>
// ---------------------------------------------------------------------------
/** Run once from the editor after updating (it asks for the Google Drive permission). */
function authoriseDrive() {
  Logger.log('Documents folder: ' + driveRoot_().getUrl());
}
function driveRoot_() {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('DRIVE_ROOT_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* made again below */ } }
  const f = DriveApp.createFolder('Pilot Jobs - documents');
  props.setProperty('DRIVE_ROOT_ID', f.getId());
  return f;
}
function driveSub_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
/** file: { prefix, ext: 'xlsx'|'pdf', base64, aircraft, date: 'yyyy-mm-dd' }. A file with the same name in that folder is replaced. */
function saveToDrive(file) {
  file = file || {};
  const ext = file.ext === 'pdf' ? 'pdf' : file.ext === 'xlsx' ? 'xlsx' : '';
  if (!ext) throw new Error('Only .xlsx and .pdf files are backed up.');
  const b64 = String(file.base64 || '');
  if (!b64 || b64.length > 6000000) throw new Error('The file is empty or too large to back up.');
  const clean = function (s, max) { return String(s == null ? '' : s).replace(/[^A-Za-z0-9._ -]/g, '-').replace(/\s+/g, ' ').trim().slice(0, max); };
  const prefix = clean(file.prefix, 60) || 'document';
  const aircraft = clean(file.aircraft, 40) || 'No aircraft';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(file.date || '')) ? String(file.date) : Utilities.formatDate(new Date(), 'Europe/London', 'yyyy-MM-dd');
  const name = date + '_' + prefix + '.' + ext;
  const mime = ext === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const folder = driveSub_(driveSub_(driveRoot_(), aircraft), date.slice(0, 7));
  const old = folder.getFilesByName(name);
  while (old.hasNext()) old.next().setTrashed(true);
  const f = folder.createFile(Utilities.newBlob(Utilities.base64Decode(b64), mime, name));
  return { name: name, path: aircraft + ' / ' + date.slice(0, 7) + ' / ' + name, url: f.getUrl() };
}

function reminderLevel_(daysOver) { return daysOver >= 30 ? 'final' : daysOver >= 14 ? 'firm' : 'friendly'; }

function emailText_(inv, biz, kind) {
  const hello = 'Hello ' + (inv.clientName || '') + ',\n\n';
  const pay = (biz.bankAccountName || biz.sortCode || biz.accountNumber)
    ? '\n\nPayment details:\nAccount name: ' + biz.bankAccountName + '\nSort code: ' + biz.sortCode + '\nAccount number: ' + biz.accountNumber + '\nReference: ' + inv.number : '';
  const sign = '\n\nKind regards,\n' + (biz.name || '');
  if (kind !== 'reminder') {
    return { subject: 'Invoice ' + inv.number + (inv.jobTitle ? ' – ' + inv.jobTitle : ''),
      body: hello + 'Please find attached invoice ' + inv.number + ' for ' + money_(inv.total) + ', due on ' + nice_(inv.dueDate) + '.' + pay + '\n\nPlease let me know if you have any questions.' + sign };
  }
  const over = Math.max(0, daysBetween_(inv.dueDate, todayISO_())), level = reminderLevel_(over);
  const ask = level === 'friendly'
    ? 'I hope you are well. This is a friendly reminder that invoice ' + inv.number + ' for ' + money_(inv.total) + ' was due on ' + nice_(inv.dueDate) + ' and I can’t see a payment yet. A copy is attached.'
    : level === 'firm'
      ? 'I am following up on invoice ' + inv.number + ' for ' + money_(inv.total) + ', which was due on ' + nice_(inv.dueDate) + ' and is now ' + over + ' days overdue. Could you please arrange payment this week, or let me know if there is a problem? A copy is attached.'
      : 'Invoice ' + inv.number + ' for ' + money_(inv.total) + ' was due on ' + nice_(inv.dueDate) + ' and is now ' + over + ' days overdue. Please arrange payment urgently, or contact me today to discuss. A copy is attached.';
  return { level: level, subject: (level === 'friendly' ? 'Reminder: ' : 'Overdue: ') + 'invoice ' + inv.number, body: hello + ask + pay + '\n\nIf you have already paid, please disregard this message and accept my thanks.' + sign };
}

/**
 * Emails the invoice (PDF attached) to the PILOT, not the client. He reads it, edits the wording if he likes, and forwards it
 * to the client himself, so nothing reaches a client without his having seen it. kind: 'invoice' | 'reminder'
 */
/** file (optional): { name, base64 } - the invoice made from the pilot's Excel template by the page; it is attached instead of the PDF. */
function emailInvoice(id, kind, file) {
  return withLock_(function () {
    const inv = readInvoice_(String(id || ''));
    if (!inv) throw new Error('Invoice not found.');
    if (inv.status === 'void') throw new Error('This invoice has been voided.');
    if (!inv.clientEmail) throw new Error('Add an email address for ' + (inv.clientName || 'the client') + ' (Setup → Clients), then save the invoice again.');
    const biz = businessSettings_();
    const me = biz.reviewEmail || Session.getEffectiveUser().getEmail();
    const t = emailText_(inv, biz, kind === 'reminder' ? 'reminder' : 'invoice');
    const intro = 'This is a copy for you to check. NOTHING HAS BEEN SENT to ' + inv.clientName + '.\n' +
      'To send it: forward this email to ' + inv.clientEmail + ' (change the wording first if you like) with the invoice still attached.\n\n' +
      '----- suggested message -----\nTo: ' + inv.clientEmail + '\nSubject: ' + t.subject + '\n\n';
    let attach = null;
    if (file && file.base64 && String(file.base64).length < 3000000) {
      attach = Utilities.newBlob(Utilities.base64Decode(String(file.base64)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', String(file.name || inv.number + '.xlsx').replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 80));
    } else attach = invoicePdf_(inv);
    MailApp.sendEmail({ to: me, subject: '[Check, then forward] ' + t.subject, body: intro + t.body, attachments: [attach], name: biz.name || undefined });
    if (kind === 'reminder') inv.reminders = (inv.reminders || []).concat({ at: todayISO_(), level: t.level });
    else inv.draftId = todayISO_();
    writeInvoice_(inv);
    return { invoice: inv, sentTo: me };
  });
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function appUrl_() { return String(CONFIG.APP_URL || '').trim(); }

function newId_(prefix) { return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 11); }
function itemId_(v) { const s = String(v || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16); return s || newId_('i'); }
function str_(v, max) { return String(v == null ? '' : v).slice(0, max || 500); }
// How the pilot travels to / from the job. Older data only had "commercial" (false meant train/driving/etc), which becomes "other".
function travelMode_(f) {
  if (['flight', 'train', 'car', 'other'].indexOf(f.mode) >= 0) return f.mode;
  return (f.commercial === false || f.commercial === 'false') ? 'other' : 'flight';
}
// Departure/destination ICAO codes of a leg. Old legs only had one "route" text such as "EGKB > LFMN": split it when possible.
function legEnds_(l) {
  let from = oneLine_(l.from, 4).toUpperCase().replace(/[^A-Z]/g, ''), to = oneLine_(l.to, 4).toUpperCase().replace(/[^A-Z]/g, '');
  if (!from && !to && l.route) {
    const m = /^\s*([A-Za-z]{4})\s*(?:>|\u2192|-|to)\s*([A-Za-z]{4})\s*$/i.exec(String(l.route));
    if (m) { from = m[1].toUpperCase(); to = m[2].toUpperCase(); }
  }
  return { from: from, to: to };
}
function ids_(v, max) {
  const out = [];
  (Array.isArray(v) ? v : []).forEach(function (x) { const id = String(x || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 20); if (id && out.indexOf(id) < 0 && out.length < max) out.push(id); });
  return out;
}
function oneLine_(v, max) { return str_(v, max).replace(/[\r\n]+/g, ' ').trim(); }
function bool_(v) { return v === true || v === 'true'; }
function num_(v) {   // hours; '' when blank or invalid
  if (v === '' || v == null) return '';
  const n = Number(v);
  return isFinite(n) && n >= 0 ? Math.min(n, 720) : '';
}
function date_(v) { v = String(v || ''); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; }
function time_(v) { v = String(v || ''); return /^\d{2}:\d{2}$/.test(v) ? v : ''; }
function dt_(v) { v = String(v || ''); return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? v : ''; }
function esc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function colourWord_(name) { return String(name || '').toLowerCase().replace(/_/g, ' '); }

function parseYMD_(s) { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
function parseDT_(d, t) {
  const p = d.split('-').map(Number), q = t.split(':').map(Number);
  return new Date(p[0], p[1] - 1, p[2], q[0], q[1]);
}
function addDays_(d, n) { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }

function addDaysIso_(iso, n) {
  if (!iso) return '';
  var p = String(iso).split('-');
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
  return d.toISOString().slice(0, 10);
}
