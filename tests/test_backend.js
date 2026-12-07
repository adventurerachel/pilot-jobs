process.env.TZ = 'Europe/London';
const fs = require('fs'), vm = require('vm'), assert = require('assert'), crypto = require('crypto');

let idc = 0; const events = []; let calCreated = false; const mails = [];
function mkEvent(title, start, end, allDay, opts) {
  const e = { id: 'ev' + (++idc), title, start, end, allDay, opts: Object.assign({}, opts), color: null, reminders: [], deleted: false,
    getId() { return this.id; }, setTitle(t) { this.title = t; }, setDescription(d) { this.opts.description = d; },
    setLocation(l) { this.opts.location = l; }, setColor(c) { this.color = c; },
    setTime(s, x) { this.start = s; this.end = x; this.allDay = false; }, setAllDayDates(s, x) { this.start = s; this.end = x; this.allDay = true; },
    deleteEvent() { this.deleted = true; }, removeAllReminders() { this.reminders = []; },
    addPopupReminder(m) { this.reminders.push(['popup', m]); }, addEmailReminder(m) { this.reminders.push(['email', m]); },
    getPopupReminders() { return this.reminders.filter(r => r[0] === 'popup').map(r => r[1]); }, getEmailReminders() { return this.reminders.filter(r => r[0] === 'email').map(r => r[1]); } };
  events.push(e); return e;
}
const cal = { getId() { return 'cal1'; }, getName() { return 'Pilot Jobs'; }, isOwnedByMe() { return true; },
  createEvent(t, s, e, o) { return mkEvent(t, s, e, false, o); }, createAllDayEvent(t, s, e, o) { return mkEvent(t, s, e, true, o); },
  getEventById(id) { return events.find(x => x.id === id && !x.deleted) || null; } };
const CalendarApp = { EventColor: { ORANGE: '6', GREEN: '10', PALE_GREEN: '2', BLUE: '9' },
  getCalendarsByName() { return calCreated ? [cal] : []; }, createCalendar() { calCreated = true; return cal; },
  getCalendarById(id) { return id === 'cal1' ? cal : null; }, getDefaultCalendar() { return cal; } };

function mkSheet(name) {
  const s = { name, data: [], setName(n) { delete sheets[this.name]; this.name = n; sheets[n] = this; return this; }, getLastRow() { return this.data.length; }, getMaxRows() { return 1000; },
    setFrozenRows() {}, deleteRow(r) { this.data.splice(r - 1, 1); }, deleteRows(r, n) { this.data.splice(r - 1, n); }, getMaxRows() { return 1000; },
    getRange(r, c, nr, nc) { nr = nr || 1; nc = nc || 1; const sh = this;
      return { getValues() { const o = []; for (let i = 0; i < nr; i++) { const row = sh.data[r - 1 + i] || []; o.push(Array.from({ length: nc }, (_, k) => row[c - 1 + k] === undefined ? '' : row[c - 1 + k])); } return o; },
        getValue() { return this.getValues()[0][0]; },
        setValues(v) { v.forEach((row, i) => { const t = sh.data[r - 1 + i] || (sh.data[r - 1 + i] = []); row.forEach((x, k) => { t[c - 1 + k] = x; }); }); return this; },
        setValue(x) { return this.setValues([[x]]); }, setFontWeight() { return this; }, setNumberFormat() { return this; } }; } };
  return s;
}
const sheets = {};
const SpreadsheetApp = { create() { const first = mkSheet('Sheet1'); sheets.Sheet1 = first;
  const ss = { getSheets() { return [first]; }, insertSheet(n) { const s = mkSheet(n); sheets[n] = s; return s; },
    getSheetByName(n) { return Object.values(sheets).find(s => s.name === n) || null; }, getId() { return 'ss1'; }, getUrl() { return 'https://sheet'; } };
  SpreadsheetApp._ss = ss; return ss; },
  openById() { return SpreadsheetApp._ss; } };
const props = {};
const driveFiles = [];   // { path, name, trashed, bytes }
const mkFolder = (path) => ({ path, getId: () => 'fid' + path, isTrashed: () => false, getUrl: () => 'https://drive/' + path,
  getFoldersByName(n) { const p = path + '/' + n; const has = driveFiles.some(f => f.path === p || f.path.startsWith(p + '/')) || mkFolder.made.has(p); let done = !has; return { hasNext: () => !done, next: () => { done = true; return mkFolder(p); } }; },
  createFolder(n) { const p = path + '/' + n; mkFolder.made.add(p); return mkFolder(p); },
  getFilesByName(n) { const m = driveFiles.filter(f => f.path === path && f.name === n && !f.trashed); let i = 0; return { hasNext: () => i < m.length, next: () => ({ setTrashed(v) { m[i++].trashed = v; } }) }; },
  createFile(blob) { const f = { path, name: blob.getName(), trashed: false, bytes: blob.getBytes() }; driveFiles.push(f); return { getUrl: () => 'https://drive/file/' + f.name }; } });
mkFolder.made = new Set();
const DriveApp = { createFolder(n) { mkFolder.made.add(n); return mkFolder(n); }, getFolderById(id) { return mkFolder(id.replace(/^fid/, '')); } };
const ctx = { props, Buffer, DriveApp, driveFiles, CalendarApp, SpreadsheetApp, console, assert, events, sheets, mails,
  PropertiesService: { getScriptProperties() { return { getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }; } },
  LockService: { getScriptLock() { return { waitLock() {}, releaseLock() {} }; } },
  MailApp: { sendEmail(m) { mails.push(m); }, getRemainingDailyQuota() { return 100; } },
  Utilities: { getUuid: () => crypto.randomUUID(), base64Decode: s => Array.from(Buffer.from(s, 'base64')),
    newBlob: (bytes, mime, name) => ({ getName: () => name, getBytes: () => Buffer.from(bytes) }),
    formatDate: (d, tz, f) => { const p = {}; new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
      if (f === 'u') return String(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday) + 1);
      if (f === 'EEE d MMM HH:mm') return p.weekday + ' ' + +p.day + ' ' + new Intl.DateTimeFormat('en-GB', { timeZone: tz, month: 'short' }).format(d) + ' ' + p.hour + ':' + p.minute;
      return f.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute).replace('ss', p.second); } },
  Session: { getEffectiveUser() { return { getEmail: () => 'pilot@example.com' }; } },
  Logger: { log() {} },
  HtmlService: {} };
const cacheStore = {};
ctx.CacheService = { getScriptCache() { return { get: k => cacheStore[k] || null, put: (k, v) => { cacheStore[k] = v; }, remove: k => { delete cacheStore[k]; } }; } };
ctx.ContentService = { MimeType: { JSON: 'json' }, createTextOutput(s) { return { setMimeType() { return this; }, getContent: () => s }; } };
ctx.ScriptApp = { getService() { return { getUrl: () => 'https://script.google.com/macros/s/X/exec' }; } };

const test = `
const rem = e => JSON.stringify(e.reminders.map(r => r.join(':')));
const live = () => events.filter(e => !e.deleted);
const find = (dow) => { for (let d = 1; d < 30; d++) { const t = new Date(Date.UTC(2099, 10, d)); if (t.getUTCDay() === dow) return '2099-11-' + String(d).padStart(2, '0'); } };
const WED = find(3);

// --- the whole-job span is NOT on the calendar: tentative or confirmed, with or without legs
let a = createJob({ notes: 'Span job', title: 'Span job', startDate: WED, endDate: WED, startTime: '08:00', endTime: '17:00' });
assert.strictEqual(a.eventId, '', 'no whole-job event'); assert.strictEqual(live().length, 0, 'nothing on the calendar yet');
a = setStatus(a.id, 'confirm'); assert.strictEqual(a.eventId, ''); assert.ok(live().every(e => e.title.startsWith('\uD83C\uDFE8')), 'only accommodation (the seeded stay), no job span: ' + live().map(e => e.title).join(' / '));
// an old whole-job event left by an earlier version is removed on the next save
const old = calendar_().createEvent('TENTATIVE: old', new Date(Date.UTC(2099, 10, 1, 8)), new Date(Date.UTC(2099, 10, 1, 17)), {});
const oj = { eventId: old.getId(), calSig: 'x', title: 'old' }; syncJobEvent_(oj); assert.ok(old.deleted && oj.eventId === '' && oj.calSig === '');

// --- what IS on the calendar: leg block, travel, accommodation
let b = createJob({ notes: 'Cal job', title: 'Cal job', startDate: WED, endDate: WED, status: 'confirmed',
  legs: [{ id: 'l1', from: 'EGKB', to: 'LFMN', date: WED, time: '10:00', arrive: '12:00' }] });
b.stays[0].location = 'Nice'; b.stays[0].checkIn = WED; b = saveJob(b);
b.flights[0].depart = WED + 'T06:00'; b.flights[0].arrive = WED + 'T07:30'; b = saveJob(b);
const titles = live().map(e => e.title);
assert.ok(titles.some(t => t.includes('EGKB > LFMN')), 'flight leg block'); assert.ok(titles.some(t => t.includes('Nice')), 'accommodation');
assert.ok(live().some(e => e.title.includes('outbound')), 'travel to the job');
assert.ok(!titles.some(t => t.startsWith('TENTATIVE:') || t.startsWith('CONFIRMED:') || t === 'Cal job'), 'no whole-job event: ' + titles.join(' / '));
const legEv = live().find(e => e.title.includes('EGKB > LFMN')); assert.strictEqual(legEv.start.toISOString(), WED + 'T10:00:00.000Z'); assert.strictEqual(legEv.end.toISOString(), WED + 'T12:00:00.000Z');

// --- commercial flight check-in reminders really are on the event (popups 24 h, 4 h, 2 h; emails 24 h and 2 h), and are put back if missing
const trEv = () => live().find(e => e.title.includes('outbound'));
assert.strictEqual(rem(trEv()), JSON.stringify(['popup:1440', 'popup:240', 'popup:120', 'email:1440', 'email:120']), 'check-in reminders: ' + rem(trEv()));
trEv().reminders = [];                                                     // Google lost them (or an older version never set them)
b = saveJob(b);                                                            // an unchanged save must notice and repair
assert.strictEqual(rem(trEv()), JSON.stringify(['popup:1440', 'popup:240', 'popup:120', 'email:1440', 'email:120']), 'reminders repaired');
flushLog_(); assert.ok(getLog(500).rows.some(r => r[2] === 'calendar reminders missing'), 'repair logged');
const noRem = trEv(), origAdd = noRem.addPopupReminder; noRem.addPopupReminder = () => {}; noRem.sig = 'x'; b.flights[0].ref = 'ABC123'; b = saveJob(b);   // Google refuses to keep them: say so in the log
flushLog_(); assert.ok(getLog(500).rows.some(r => r[2] === 'REMINDERS NOT APPLIED'), 'failure to apply is logged');
b.flights[0].checkedIn = true; b = saveJob(b); assert.strictEqual(rem(trEv()), '[]', 'checked in: no reminders');
b.flights[0].checkedIn = false; trEv().addPopupReminder = origAdd; b = saveJob(b);
assert.strictEqual(rem(trEv()), JSON.stringify(['popup:1440', 'popup:240', 'popup:120', 'email:1440', 'email:120']), 'back to normal after un-ticking');

// --- UK GAR reminders: 4 h and 2.5 h before departure (the deadline event is at 2 h before, so 120 and 30 minutes back from it)
const ukEv = live().find(e => e.title.includes('UK GAR DEADLINE'));
assert.ok(ukEv, 'UK GAR deadline event'); assert.strictEqual(ukEv.start.toISOString(), WED + 'T08:00:00.000Z', 'deadline 2 h before 10:00 departure');
assert.strictEqual(rem(ukEv), JSON.stringify(['popup:120', 'popup:30', 'email:120', 'email:30']));
assert.strictEqual(ukEv.start.getTime() - 120 * 60000, Date.parse(WED + 'T06:00:00Z'), '4 h before departure'); 
assert.strictEqual(ukEv.start.getTime() - 30 * 60000, Date.parse(WED + 'T07:30:00Z'), '2.5 h before departure');
// French GAR keeps its own reminders
const frEv = live().find(e => e.title.includes('GENDEC DEADLINE')); assert.ok(frEv, 'GENDEC deadline event');
assert.strictEqual(rem(frEv), JSON.stringify(['popup:1440', 'popup:360', 'popup:60', 'popup:15', 'email:1440']));

// --- the activity log
flushLog_();
let lg = getLog(500); assert.strictEqual(lg.version, VERSION);
const cal = lg.rows.filter(r => r[2].startsWith('calendar'));
assert.ok(cal.some(r => r[2] === 'calendar created' && r[4].includes('flight leg') && r[4].includes('(London time)')), 'leg block logged with times');
assert.ok(cal.some(r => r[4].includes('accommodation')), 'stay logged'); assert.ok(cal.some(r => r[4].includes('UK GAR deadline reminder (reminders 120/30')), 'GAR reminder logged');
assert.ok(lg.rows.some(r => r[2] === 'calendar removed' && r[4].includes('whole-job event removed')), 'legacy job event removal logged');
assert.ok(lg.rows[0][0] >= lg.rows[lg.rows.length - 1][0], 'newest first');
// through the API: logged, with errors, quiet reads, and no personal details
props.API_PASSCODE = 'pw-12345-long';
const call = (fn, args) => JSON.parse(doPost({ postData: { contents: JSON.stringify({ fn, key: 'pw-12345-long', args }) } }).getContent());
const before = getLog(500).rows.length;
const r1 = call('getAll', []); assert.ok(r1.ok); assert.strictEqual(getLog(500).rows.length, before, 'reads are not logged');
const r2 = call('saveJob', [Object.assign({}, b, { notes: 'edited' })]); assert.ok(r2.ok, JSON.stringify(r2));
let after = getLog(500).rows; assert.ok(after.length > before); assert.ok(after.some(r => r[2] === 'api saveJob' && r[3].includes('Cal job') && r[4].includes('status confirmed')), 'save logged with job and status');
const r3 = call('setStatus', ['nosuchjob', 'confirm']); assert.strictEqual(r3.ok, false);
assert.ok(getLog(500).rows.some(r => r[2] === 'api ERROR setStatus'), 'errors are logged');
// conflict: a save that started from an out-of-date version is refused and the stored job comes back, nothing overwritten
const cj = call('createJob', [{ title: 'Conflict job', status: 'tentative', notes: 'v0' }]).result;
const first = call('saveJob', [Object.assign({}, cj, { notes: 'first device' })]).result; assert.ok(!first.conflict, 'a save from the current version goes through');
const stale = call('saveJob', [Object.assign({}, cj, { notes: 'second device' })]).result;
assert.strictEqual(stale.conflict, true, 'a save from an old version is refused'); assert.strictEqual(stale.server.notes, 'first device', 'the stored job is returned'); assert.strictEqual(stale.server.updated, first.updated);
const mergedJob = call('saveJob', [Object.assign({}, stale.server, { notes: 'merged' })]).result; assert.strictEqual(mergedJob.notes, 'merged', 'a save from the returned version goes through');
assert.ok(getLog(500).rows.some(r => r[2] === 'conflict'), 'conflict logged');
const cs = call('saveJob', [Object.assign({}, mergedJob, { legs: [{ id: 'lc1', from: 'EGKB', to: 'LFMN', date: '2026-12-12', time: '10:00', crewIds: [], crewSet: true }] })]).result;
assert.strictEqual(cs.legs[0].crewSet, true, 'crewSet kept (an empty crew list means nobody)'); assert.deepStrictEqual(cs.legs[0].crewIds, []);
call('logClientError', ['TypeError: x is undefined @2026.12.01']); assert.ok(getLog(500).rows.some(r => r[2] === 'page error' && r[4].includes('TypeError')), 'page errors logged');
assert.ok(!JSON.stringify(getLog(500).rows).includes('Passport'), 'no personal details');
const gs = call('saveGarSettings', [{ contact: 'c', address: 'a', defaultCrewId: 'p123' }]); assert.ok(gs.ok, JSON.stringify(gs)); assert.strictEqual(call('getDirectory', []).result.garSettings.defaultCrewId, 'p123', 'default crew setting saved');
// trimming
for (let i = 0; i < LOG_MAX_ROWS + 300; i++) log_('filler', '', 'x'); flushLog_();
assert.ok(sheets.Log.data.length <= LOG_MAX_ROWS + 201, 'log is trimmed: ' + sheets.Log.data.length);

// --- Drive backup: aircraft / yyyy-mm / yyyy-mm-dd_prefix.ext
const dv = saveToDrive({ prefix: 'UK-GAR_EGKB-LFMN', ext: 'xlsx', base64: Buffer.from('hello').toString('base64'), aircraft: 'G-ABCD', date: '2026-07-01' });
assert.strictEqual(dv.path, 'G-ABCD / 2026-07 / 2026-07-01_UK-GAR_EGKB-LFMN.xlsx');
saveToDrive({ prefix: 'UK-GAR_EGKB-LFMN', ext: 'xlsx', base64: Buffer.from('again').toString('base64'), aircraft: 'G-ABCD', date: '2026-07-01' });
assert.strictEqual(driveFiles.filter(f => !f.trashed).length, 1, 'same name is replaced, not duplicated');
saveToDrive({ prefix: 'Invoice_DW310326', ext: 'pdf', base64: Buffer.from('x').toString('base64'), aircraft: '', date: '2026-03-31' });
assert.ok(driveFiles.some(f => f.path.endsWith('No aircraft/2026-03') && f.name === '2026-03-31_Invoice_DW310326.pdf' && !f.trashed));
assert.throws(() => saveToDrive({ prefix: 'x', ext: 'exe', base64: 'AA==' }), /xlsx/);
// --- Northern Ireland counts as UK territory: flying in from or out to another country needs a UK GAR
(() => { const g = (a, b) => garNeeds_({ from: a, to: b });
  assert.strictEqual(g('LFMN', 'EGAA').uk, true, 'into NI from abroad'); assert.strictEqual(g('EGAA', 'LFMN').uk, true, 'out of NI');
  assert.strictEqual(g('EGKB', 'EGAA').uk, true, 'GB to NI'); assert.strictEqual(g('EGAA', 'EGAC').uk, false, 'within NI'); assert.strictEqual(g('EGKB', 'EGLL').uk, false);
  assert.strictEqual(getAll().version, VERSION, 'getAll reports the script version'); })();

'ALL BACKEND TESTS PASSED';
`;
const result = vm.runInNewContext(fs.readFileSync('Code.gs', 'utf8') + '\n' + test, ctx);
console.log(result);
