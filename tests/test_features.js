// Browser test of: aircraft carried to the next leg, undo/redo, GAR/GENDEC group, plane on the progress bar,
// reason-for-visit refresh, Northern Ireland rule, and the stray-tap guard on tick boxes.
// (NODE_PATH=/opt/npm-tools/node_modules node tests/test_features.js)
const { chromium } = require('playwright'); const assert = require('assert'); const path = require('path'), http = require('http'), fs = require('fs');
const server = http.createServer((q, r) => {
  if (q.url === '/airports.json') { r.setHeader('content-type', 'application/json'); return r.end(fs.readFileSync(path.resolve(__dirname, '..', 'airports.json'))); }
  r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(fs.readFileSync(path.resolve(__dirname, '..', 'index.html')));
});
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const leg = (id, from, to, date, time, arrive, extra) => Object.assign({ id, from, to, route: from + ' > ' + to, date, time, arrive, gar: false, garFr: false, plan: false, planMade: false, handling: false, aircraftId: '' }, extra || {});
const JOB = { id: 'j1', status: 'confirmed', prevStatus: '', title: 'FEATURES', notes: '', location: '', startDate: day(3), endDate: day(3), startTime: '', endTime: '', updated: '2026-01-01T00:00:00.000Z',
  legs: [leg('a', 'EGKB', 'LFMN', day(3), '09:00', '11:00', { aircraftId: 'ac1', planMade: true })], flights: [], stays: [], tasks: [] };
const MOCK = `window.PILOT_MOCK = (fn) => new Promise(ok => {
  if (fn === 'getAll') return ok({ active: [${JSON.stringify(JOB)}], archive: [], appUrl: '', calendarName: 'Pilot Jobs', reminderMinutes: [1440], colours: {} });
  if (fn === 'getDirectory') return ok({ people: [], aircraft: [{ id: 'ac1', reg: 'G-AAAA', type: 'PA28', base: 'EGKB' }, { id: 'ac2', reg: 'G-BBBB', type: 'C172' }], clients: [], garSettings: {} });
  ok({});
});`;
(async () => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch(); const errs = [];
  const p = await (await browser.newContext({ viewport: { width: 390, height: 900 } })).newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(MOCK); await p.goto(url); await p.waitForSelector('[data-act=open]');

  // Northern Ireland and the other jurisdictions
  const N = await p.evaluate(() => { const g = (a, b) => PILOT_TEST.garNeeds({ from: a, to: b }); return { niIn: g('LFMN', 'EGAA'), niOut: g('EGAA', 'LFMN'), gbNi: g('EGKB', 'EGAA'), niNi: g('EGAA', 'EGAC'), gbGb: g('EGKB', 'EGLL'), fr: g('EGKB', 'LFMN'), jerNi: g('EGJJ', 'EGAA'), none: g('EGKB', '') }; });
  assert.strictEqual(N.niIn.uk, true, 'into Northern Ireland from abroad needs a UK GAR'); assert.strictEqual(N.niOut.uk, true, 'out of Northern Ireland');
  assert.strictEqual(N.gbNi.uk, true); assert.strictEqual(N.niNi.uk, false); assert.strictEqual(N.gbGb.uk, false); assert.strictEqual(N.fr.fr, true); assert.strictEqual(N.fr.uk, true); assert.strictEqual(N.jerNi.uk, true); assert.strictEqual(N.none, null);
  console.log('northern ireland ok');

  // plane on the progress bar, pointing right and moving with the bar
  const pl = await p.evaluate(() => { const t = document.querySelector('.track'); const s = t.querySelector('svg.plane'); return { has: !!s, style: s && s.getAttribute('style') }; });
  assert.ok(pl.has && /rotate\(90deg\)/.test(pl.style), 'plane icon on the list card: ' + JSON.stringify(pl));
  console.log('plane ok');

  // To do, by task: GAR and GENDEC are one group
  await p.click('[data-tab=todo]'); await p.click('[data-sort=task]');
  const heads = await p.evaluate(() => [...document.querySelectorAll('h2.sec')].map(h => h.textContent.replace(/\s+/g, ' ').trim()));
  assert.ok(heads.some(h => /^GAR\/GENDEC 2$/.test(h)), 'one GAR/GENDEC group with both items: ' + heads);
  assert.ok(!heads.some(h => /GARs submitted|^GENDEC/.test(h)), 'no separate groups: ' + heads);
  console.log('group ok');
  await p.click('[data-tab=active]'); await p.click('[data-act=open][data-id=j1]'); await p.waitForSelector('[data-f=from]');

  // the progress bar inside the job
  assert.ok(await p.$('#progress svg.plane'), 'plane in the job view');

  // reason for visit follows the airports
  const reason0 = async () => (await p.textContent('[data-f=reason] option:first-child')).trim();
  assert.strictEqual(await reason0(), 'Short Term Visit');
  await p.fill('[data-f=to]', 'EGKB'); assert.strictEqual(await reason0(), 'Based', 'arrival at the aircraft base');
  await p.fill('[data-f=to]', 'LFMN'); assert.strictEqual(await reason0(), 'Short Term Visit', 'away from the base again');
  console.log('reason ok');

  // a new leg carries the previous leg's aircraft
  await p.click('[data-act=add-leg]'); await p.waitForFunction(() => document.querySelectorAll('[data-list=legs]').length === 2);
  const ac = await p.evaluate(() => [...document.querySelectorAll('[data-list=legs] select[data-f=aircraftId]')].map(s => s.value));
  assert.deepStrictEqual(ac, ['ac1', 'ac1'], 'aircraft carried to the new leg');
  await p.selectOption('[data-list=legs]:nth-of-type(2) select[data-f=aircraftId], [data-list=legs] >> nth=1 >> select[data-f=aircraftId]', 'ac2').catch(() => {});
  console.log('aircraft ok');

  // undo / redo
  await p.waitForTimeout(1400);   // let the "add leg" step close
  assert.ok(await p.isEnabled('[data-act=undo]'), 'undo available after a change');
  await p.click('[data-list=legs] >> nth=1 >> [data-act=del]');
  await p.waitForFunction(() => document.querySelectorAll('[data-list=legs]').length === 1);
  await p.waitForTimeout(1400);
  await p.click('[data-act=undo]');
  await p.waitForFunction(() => document.querySelectorAll('[data-list=legs]').length === 2);
  console.log('undo of a deleted leg ok');
  await p.click('[data-act=redo]'); await p.waitForFunction(() => document.querySelectorAll('[data-list=legs]').length === 1);
  await p.click('[data-act=undo]'); await p.waitForFunction(() => document.querySelectorAll('[data-list=legs]').length === 2);
  // typing is one step
  await p.fill('[data-list=legs] >> nth=0 >> [data-f=from]', 'EGLL'); await p.waitForTimeout(1400);
  await p.click('[data-act=undo]'); await p.waitForTimeout(300);
  assert.strictEqual(await p.inputValue('[data-list=legs] >> nth=0 >> [data-f=from]'), 'EGKB', 'typing undone in one go');
  console.log('undo ok');

  // stray tap-through right after a time was picked must not tick the box beneath
  await p.waitForTimeout(1000);
  const cb = '[data-list=legs] >> nth=0 >> input[data-f=handling]';
  await p.fill('[data-list=legs] >> nth=0 >> [data-f=time]', '10:30');
  await p.check(cb, { force: true }).catch(() => {});
  assert.strictEqual(await p.isChecked(cb), false, 'tap right after the time picker is ignored');
  await p.waitForTimeout(900);
  await p.check(cb);
  assert.strictEqual(await p.isChecked(cb), true, 'a real tap later works');
  console.log('tap-through guard ok');

  assert.deepStrictEqual(errs, [], 'page errors: ' + errs);
  await browser.close(); server.close(); console.log('ALL FEATURE TESTS PASSED');
})().catch(e => { console.error(e); process.exit(1); });
