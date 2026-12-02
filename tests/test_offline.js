// Browser test of the offline queue and conflict resolution (needs Playwright: NODE_PATH=/opt/npm-tools/node_modules node tests/test_offline.js)
// The page runs against an in-page stand-in for the backend that can go "offline" and can be changed "by another device".
const { chromium } = require('playwright');
const assert = require('assert');
const path = require('path');
const http = require('http'), fs = require('fs');
// file:// pages lose localStorage unpredictably in headless Chromium, so the page is served from a tiny local web server instead
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(fs.readFileSync(path.resolve(__dirname, '..', 'index.html'))); });
let FILE = '';

const MOCK = `
(function () {
  const iid = () => 'i' + Math.random().toString(36).slice(2, 9);
  const base = () => ({ id: 'j1', status: 'tentative', prevStatus: '', title: 'Nice trip', notes: 'start', location: 'EGKB - LFMN', startDate: '2026-12-12', startTime: '', endDate: '2026-12-13', endTime: '',
    flights: [], stays: [], legs: [], tasks: [{ id: 't1', label: 'Send invoice', done: false }, { id: 't2', label: 'Book hotel', done: false }], created: '2026-11-01T00:00:00.000Z', updated: 'v1', eventId: '', calSig: '' });
  let v = 1;
  const state = JSON.parse(localStorage.getItem('mock.srv') || 'null') || { job: base() };
  const persist = () => localStorage.setItem('mock.srv', JSON.stringify(state));
  window.__srv = state; window.__persist = persist;
  window.__offline = localStorage.getItem('mock.off') === '1';
  window.__calls = [];
  window.__other = fn => { fn(state.job); state.job.updated = 'v' + (++v) + 'x'; persist(); };   // a change made on another device
  window.PILOT_MOCK = (fn, args) => new Promise((ok, fail) => {
    if (window.__offline) { const e = new Error('Couldn\\u2019t reach the server.'); e.code = 'network'; return fail(e); }
    window.__calls.push(fn);
    if (fn === 'getAll') return ok({ active: [JSON.parse(JSON.stringify(state.job))], archive: [], appUrl: '', calendarName: 'Pilot Jobs', reminderMinutes: [1440], colours: { tentative: 'orange', confirmed: 'green' }, invoices: [] });
    if (fn === 'getDirectory') return ok({ people: [], aircraft: [], garSettings: { contact: '', address: '' }, clients: [], business: {} });
    if (fn === 'saveJob') {
      const j = args[0];
      if (j.updated && j.updated !== state.job.updated) return ok({ conflict: true, server: JSON.parse(JSON.stringify(state.job)) });
      const saved = JSON.parse(JSON.stringify(j)); saved.updated = 'v' + (++v) + 's'; state.job = saved; persist(); return ok(JSON.parse(JSON.stringify(saved)));
    }
    ok({});
  });
})();`;

(async () => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok)); FILE = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const errs = [];
  async function fresh() {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });   // a clean browser profile for every scenario
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(MOCK);
    return p;
  }
  const open = async p => { await p.goto(FILE); await p.waitForSelector('[data-act=open]'); await p.click('[data-act=open]'); await p.waitForSelector('[data-f=title]'); };
  const T = (p, expr) => p.evaluate(expr);
  const setOffline = (p, on) => p.evaluate(on => { window.__offline = on; localStorage.setItem('mock.off', on ? '1' : '0'); }, on);
  const reset = async p => { await p.evaluate(() => { localStorage.clear(); localStorage.clear(); }); };

  // ---- pure merge tests ----
  let p = await fresh(); await p.goto(FILE);
  const M = await p.evaluate(() => {
    const { mergeJob, compact } = window.PILOT_TEST, o = {};
    const b = { id: 'j', title: 'A', notes: 'n', tasks: [{ id: 't1', label: 'x', done: false }, { id: 't2', label: 'y', done: false }], legs: [{ id: 'l1', time: '10:00', crewIds: ['a'] }] };
    const cp = x => JSON.parse(JSON.stringify(x));
    // 1 different fields merge automatically
    let m = cp(b), t = cp(b); m.title = 'Mine'; t.notes = 'theirs'; let r = mergeJob(b, m, t);
    o.auto = { n: r.conflicts.length, title: r.merged.title, notes: r.merged.notes };
    // 2 same field, different values
    m = cp(b); t = cp(b); m.title = 'Mine'; t.title = 'Theirs'; r = mergeJob(b, m, t); o.clash = { n: r.conflicts.length, path: r.conflicts[0].path, keep: r.merged.title };
    r.conflicts[0].set('Theirs'); o.clashTheirs = r.merged.title;
    // 3 both made the same change: no conflict
    m = cp(b); t = cp(b); m.title = 'Same'; t.title = 'Same'; o.same = mergeJob(b, m, t).conflicts.length;
    // 4 items: I tick t1, they add a task and tick t2
    m = cp(b); t = cp(b); m.tasks[0].done = true; t.tasks[1].done = true; t.tasks.push({ id: 't3', label: 'new', done: false }); r = mergeJob(b, m, t);
    o.items = { n: r.conflicts.length, t1: r.merged.tasks.find(x => x.id === 't1').done, t2: r.merged.tasks.find(x => x.id === 't2').done, t3: !!r.merged.tasks.find(x => x.id === 't3') };
    // 5 I edit an item they deleted -> conflict; keep theirs removes it
    m = cp(b); t = cp(b); m.tasks[0].label = 'edited'; t.tasks = t.tasks.filter(x => x.id !== 't1'); r = mergeJob(b, m, t);
    o.delEdit = { n: r.conflicts.length, theirsGone: r.conflicts[0].theirs === undefined }; r.conflicts[0].set(undefined); compact(r.merged); o.delEditAfter = r.merged.tasks.map(x => x.id);
    // 6 untouched item deleted on the server stays deleted
    m = cp(b); t = cp(b); m.notes = 'mine'; t.tasks = t.tasks.filter(x => x.id !== 't1'); r = mergeJob(b, m, t); o.delClean = { n: r.conflicts.length, ids: r.merged.tasks.map(x => x.id) };
    // 7 server-filled fields never conflict
    m = cp(b); t = cp(b); m.legs[0].blockEventId = 'old'; t.legs[0].blockEventId = 'new'; t.updated = 'x'; m.updated = 'y'; r = mergeJob(b, m, t); o.srvKeys = r.conflicts.length;
    // 8 arrays of plain values are all-or-nothing
    m = cp(b); t = cp(b); m.legs[0].crewIds = ['a', 'b']; t.legs[0].crewIds = ['a', 'c']; r = mergeJob(b, m, t); o.crew = r.conflicts.length;
    // 9 empty values equal (false vs missing)
    m = cp(b); t = cp(b); m.tasks[0].done = false; m.title = 'M'; t.title = 'T'; r = mergeJob(b, m, t); o.empty = r.conflicts.length;
    return o;
  });
  assert.deepStrictEqual(M.auto, { n: 0, title: 'Mine', notes: 'theirs' });
  assert.strictEqual(M.clash.n, 1); assert.deepStrictEqual(M.clash.path, ['title']); assert.strictEqual(M.clash.keep, 'Mine'); assert.strictEqual(M.clashTheirs, 'Theirs');
  assert.strictEqual(M.same, 0);
  assert.deepStrictEqual(M.items, { n: 0, t1: true, t2: true, t3: true });
  assert.strictEqual(M.delEdit.n, 1); assert.ok(M.delEdit.theirsGone); assert.deepStrictEqual(M.delEditAfter, ['t2']);
  assert.deepStrictEqual(M.delClean, { n: 0, ids: ['t2'] });
  assert.strictEqual(M.srvKeys, 0); assert.strictEqual(M.crew, 1); assert.strictEqual(M.empty, 1);
  console.log('merge logic ok');
  await p.close();

  // ---- A: edit offline, reconnect, it uploads ----
  p = await fresh(); await p.goto(FILE); await reset(p); await open(p);
  await setOffline(p, true);
  await p.fill('[data-f=notes]', 'edited offline'); await p.waitForTimeout(1500);
  assert.match(await p.textContent('#chip'), /Offline/);
  assert.match(await p.textContent('#syncbar'), /1 job has changes saved on this device/);
  assert.strictEqual(await T(p, 'Object.keys(PILOT_TEST.getQueue()).length'), 1);
  assert.strictEqual(await T(p, '__srv.job.notes'), 'start', 'server untouched while offline');
  await setOffline(p, false); await p.click('[data-act=sync-retry]'); await p.waitForTimeout(800);
  assert.strictEqual(await T(p, '__srv.job.notes'), 'edited offline');
  assert.strictEqual(await T(p, 'Object.keys(PILOT_TEST.getQueue()).length'), 0);
  assert.strictEqual((await p.textContent('#syncbar')).trim(), '');
  console.log('A offline edit uploads ok'); await p.close();

  // ---- B: close the page while offline, reopen offline, then reconnect ----
  p = await fresh(); await p.goto(FILE); await reset(p); await open(p);
  await setOffline(p, true);
  await p.fill('[data-f=notes]', 'typed in a dead zone'); await p.waitForTimeout(1000);
  await p.reload(); await p.waitForSelector('[data-act=open]');
  assert.match(await p.textContent('#syncbar'), /last saved copy/);
  await p.click('[data-act=open]'); await p.waitForSelector('[data-f=notes]');
  assert.strictEqual(await p.inputValue('[data-f=notes]'), 'typed in a dead zone', 'edit survived the reload');
  await setOffline(p, false); await p.click('[data-act=sync-retry]'); await p.waitForTimeout(1200);
  assert.strictEqual(await T(p, '__srv.job.notes'), 'typed in a dead zone');
  assert.strictEqual(await T(p, 'Object.keys(PILOT_TEST.getQueue()).length'), 0);
  assert.strictEqual(await T(p, 'PILOT_TEST.S.offlineCopy'), '');
  console.log('B reload offline ok'); await p.close();

  // ---- C: other device changed a different field: merges quietly ----
  p = await fresh(); await p.goto(FILE); await reset(p); await open(p);
  await setOffline(p, true);
  await p.fill('[data-f=notes]', 'my notes'); await p.waitForTimeout(800);
  await p.evaluate(() => __other(j => { j.location = 'EGKB - LFMD'; j.tasks[1].done = true; }));
  await setOffline(p, false); await p.click('[data-act=sync-retry]'); await p.waitForTimeout(1200);
  const srvC = await T(p, '__srv.job');
  assert.strictEqual(srvC.notes, 'my notes'); assert.strictEqual(srvC.location, 'EGKB - LFMD'); assert.strictEqual(srvC.tasks[1].done, true);
  assert.strictEqual(await T(p, 'Object.keys(PILOT_TEST.S.conflicts).length'), 0);
  assert.strictEqual(await T(p, 'Object.keys(PILOT_TEST.getQueue()).length'), 0);
  console.log('C quiet merge ok'); await p.close();

  // ---- D: both changed the title: conflict screen, choose, upload ----
  p = await fresh(); await p.goto(FILE); await reset(p); await open(p);
  await setOffline(p, true);
  await p.fill('[data-f=title]', 'MINE TITLE'); await p.fill('[data-f=notes]', 'my notes'); await p.waitForTimeout(800);
  await p.evaluate(() => __other(j => { j.title = 'Their title'; j.location = 'ELSEWHERE'; }));
  await setOffline(p, false); await p.click('[data-act=sync-retry]'); await p.waitForTimeout(1200);
  assert.match(await p.textContent('#syncbar'), /Needs your decision/);
  assert.strictEqual(await T(p, '__srv.job.title'), 'Their title', 'nothing overwritten before the pilot decides');
  assert.match(await p.textContent('#app'), /Title/);
  assert.match(await p.textContent('#app'), /MINE TITLE/); assert.match(await p.textContent('#app'), /Their title/);
  assert.ok(await p.isDisabled('[data-act=cf-apply]'), 'cannot apply before choosing');
  await p.click('[data-act=cf-pick][data-side=m]'); await p.click('[data-act=cf-apply]'); await p.waitForTimeout(1200);
  const srvD = await T(p, '__srv.job');
  assert.strictEqual(srvD.title, 'MINE TITLE'); assert.strictEqual(srvD.notes, 'my notes'); assert.strictEqual(srvD.location, 'ELSEWHERE');
  assert.strictEqual(await T(p, 'Object.keys(PILOT_TEST.getQueue()).length'), 0);
  assert.strictEqual(await T(p, 'Object.keys(PILOT_TEST.S.conflicts).length'), 0);
  console.log('D conflict resolved (keep mine) ok'); await p.close();

  // ---- E: conflict survives a reload, keep theirs ----
  p = await fresh(); await p.goto(FILE); await reset(p); await open(p);
  await setOffline(p, true);
  await p.fill('[data-f=title]', 'MINE TITLE'); await p.waitForTimeout(800);
  await p.evaluate(() => __other(j => { j.title = 'Their title'; }));
  await setOffline(p, false);
  await p.reload(); await p.waitForSelector('#syncbar .bad');
  await p.click('[data-act=cf-open]'); await p.click('[data-act=cf-all][data-side=t]'); await p.click('[data-act=cf-apply]'); await p.waitForTimeout(1200);
  assert.strictEqual(await T(p, '__srv.job.title'), 'Their title');
  assert.strictEqual(await T(p, 'Object.keys(PILOT_TEST.getQueue()).length'), 0);
  console.log('E conflict after reload (keep theirs) ok'); await p.close();

  // ---- F: discard my changes ----
  p = await fresh(); await p.goto(FILE); await reset(p); await open(p);
  await setOffline(p, true);
  await p.fill('[data-f=title]', 'MINE TITLE'); await p.waitForTimeout(800);
  await p.evaluate(() => __other(j => { j.title = 'Their title'; }));
  await setOffline(p, false); await p.click('[data-act=sync-retry]'); await p.waitForTimeout(1000);
  await p.click('[data-act=cf-discard]'); await p.waitForSelector('#confirmDlg[open]'); await p.click('#cfOk'); await p.waitForTimeout(500);
  assert.strictEqual(await T(p, '__srv.job.title'), 'Their title');
  assert.strictEqual(await T(p, 'Object.keys(PILOT_TEST.getQueue()).length'), 0);
  assert.strictEqual((await p.textContent('#syncbar')).trim(), '');
  console.log('F discard ok'); await p.close();

  assert.deepStrictEqual(errs, [], 'page errors: ' + errs.join(' | '));
  await browser.close(); server.close();
  console.log('ALL OFFLINE TESTS PASSED');
})().catch(e => { console.error(e); process.exit(1); });
