// Browser test of the job list sections and the always-available GAR buttons
// (NODE_PATH=/opt/npm-tools/node_modules node tests/test_list.js)
const { chromium } = require('playwright'); const assert = require('assert'); const path = require('path'), http = require('http'), fs = require('fs');
const server = http.createServer((q, r) => {
  if (q.url === '/airports.json') { r.setHeader('content-type', 'application/json'); return r.end(fs.readFileSync(path.resolve(__dirname, '..', 'airports.json'))); }
  r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(fs.readFileSync(path.resolve(__dirname, '..', 'index.html')));
});
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const job = (id, title, status, legs, extra) => Object.assign({ id, status, prevStatus: '', title, notes: '', location: '', startDate: legs[0] ? legs[0].date : '', startTime: '', endDate: legs.length ? legs[legs.length - 1].date : '', endTime: '', flights: [], stays: [], legs, tasks: [{ id: 't' + id, label: 'Send invoice', done: false }], created: '2026-01-01T00:00:00.000Z', updated: 'v1', eventId: '', calSig: '' }, extra || {});
const leg = (id, from, to, date, time, arrive) => ({ id, from, to, route: from + ' > ' + to, date, time, arrive, gar: false, garFr: false, plan: false, planMade: false, handling: false });
const JOBS = [
  job('up1', 'UPCOMING SOON', 'confirmed', [leg('a', 'EGKB', 'LFMN', day(3), '09:00', '11:00')]),
  job('up2', 'UPCOMING LATER', 'confirmed', [leg('b', 'EGKB', 'LFMN', day(10), '09:00', '11:00')]),
  job('multi', 'MULTI LEG STILL FLYING', 'confirmed', [leg('c', 'EGKB', 'LFMN', day(-2), '09:00', '11:00'), leg('d', 'LFMN', 'EGKB', day(2), '09:00', '11:00')]),
  job('done1', 'FLOWN LAST WEEK', 'confirmed', [leg('e', 'EGKB', 'LFMN', day(-7), '09:00', '11:00')]),
  job('done2', 'FLOWN YESTERDAY', 'confirmed', [leg('f', 'EGKB', 'LFMN', day(-1), '09:00', '11:00')]),
  job('done3', 'FLOWN NO LEGS', 'confirmed', [], { startDate: day(-5), endDate: day(-4) }),
  job('nodate', 'NO DATES YET', 'confirmed', []),
  job('tent1', 'TENTATIVE ONE', 'tentative', [leg('g', 'EGKB', 'LFMN', day(5), '09:00', '11:00')]),
  job('tent2', 'TENTATIVE OLD', 'tentative', [leg('h', 'EGKB', 'LFMN', day(-9), '09:00', '11:00')]),
  job('overnight', 'OVERNIGHT LEG', 'confirmed', [leg('i', 'EGKB', 'LFMN', day(-1), '23:00', '01:00')]),
];
const MOCK = `window.PILOT_MOCK = (fn) => new Promise(ok => {
  if (fn === 'getAll') return ok({ active: ${JSON.stringify(JOBS)}, archive: [], appUrl: '', calendarName: 'Pilot Jobs', reminderMinutes: [1440], colours: { tentative: 'orange', confirmed: 'green' }, invoices: [] });
  if (fn === 'getDirectory') return ok({ people: [], aircraft: [], garSettings: { contact: '', address: '' }, clients: [], business: {} });
  ok({});
});`;
(async () => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch(); const errs = [];
  const p = await (await browser.newContext({ viewport: { width: 390, height: 900 } })).newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(MOCK); await p.goto(url); await p.waitForSelector('[data-act=open]');

  // sections and their order
  const sections = await p.evaluate(() => [...document.querySelectorAll('main h2.sec')].map(h => ({ name: h.childNodes[1].textContent.trim(), n: h.querySelector('small').textContent, titles: (() => { const out = []; let e = h.nextElementSibling; while (e && !(e.tagName === 'H2')) { if (e.matches('article')) out.push(e.querySelector('.t').textContent); e = e.nextElementSibling; } return out; })() })));
  const names = sections.map(s => s.name);
  assert.deepStrictEqual(names, ['Confirmed upcoming flights', 'Tentative flights', 'Completed flights'], 'section order: ' + names);
  const by = n => sections.find(s => s.name === n).titles;
  console.log(JSON.stringify(sections.map(s => [s.name, s.titles])));
  assert.deepStrictEqual(by('Confirmed upcoming flights').slice().sort(), ['MULTI LEG STILL FLYING', 'NO DATES YET', 'UPCOMING LATER', 'UPCOMING SOON'].sort());
  assert.deepStrictEqual(by('Tentative flights').slice().sort(), ['TENTATIVE OLD', 'TENTATIVE ONE']);
  assert.deepStrictEqual(new Set(by('Completed flights')), new Set(['FLOWN YESTERDAY', 'OVERNIGHT LEG', 'FLOWN NO LEGS', 'FLOWN LAST WEEK']));
  assert.strictEqual(by('Completed flights').at(-1), 'FLOWN LAST WEEK', 'completed: most recent first, oldest last');
  assert.ok(by('Confirmed upcoming flights').indexOf('UPCOMING SOON') < by('Confirmed upcoming flights').indexOf('UPCOMING LATER'), 'upcoming: soonest first');
  assert.match(await p.textContent('.tabs .tab.on'), /Active \(10\)/);
  console.log('list sections ok');


  // airport names next to ICAO codes (from airports.json), kept for offline use
  await p.waitForFunction(() => PILOT_TEST.airportName('EGKB'), null, { timeout: 5000 });
  const N = await p.evaluate(() => { const T = window.PILOT_TEST; return { a: T.airportName('EGKB'), b: T.airportName('lfmn'), none: T.airportName('ZZZZ'), r: T.routeNamed({ from: 'EGKB', to: 'LFMN' }), half: T.routeNamed({ from: 'EGKB', to: '' }), old: T.routeNamed({ route: 'old text' }), cached: !!localStorage.getItem('pilotjobs.airports.v1') }; });
  assert.strictEqual(N.a, 'London Biggin Hill'); assert.match(N.b, /^Nice/); assert.strictEqual(N.none, '');
  assert.match(N.r, /^EGKB London Biggin Hill \u2192 LFMN Nice/); assert.strictEqual(N.half, 'EGKB London Biggin Hill'); assert.strictEqual(N.old, 'old text'); assert.ok(N.cached, 'kept on the device');
  await p.click('[data-act=open][data-id=up2]'); await p.waitForSelector('[data-f=from]');
  assert.strictEqual((await p.textContent('[data-aname=from]')).trim(), 'London Biggin Hill', 'name beside From');
  assert.match(await p.textContent('[data-aname=to]'), /Nice/);
  await p.fill('[data-f=to]', 'EGLL'); assert.strictEqual((await p.textContent('[data-aname=to]')).trim(), 'London Heathrow', 'name follows typing');
  await p.fill('[data-f=to]', 'ZZZZ'); assert.strictEqual((await p.textContent('[data-aname=to]')).trim(), '', 'unknown code: no name');
  assert.match(await p.textContent('[data-sum]'), /EGKB London Biggin Hill/, 'name in the leg summary');
  const gd = await p.evaluate(() => { const T = window.PILOT_TEST; const j = T.S.active.find(x => x.id === 'up2'); return T.frGarData(j, { from: 'EGKB', to: 'LFMN', date: '2026-12-12', time: '10:00', arrive: '12:00' }, { people: [], aircraft: [], garSettings: {} }).data; });
  assert.strictEqual(gd.fromName, 'London Biggin Hill'); assert.match(gd.frName, /^Nice/); assert.strictEqual(gd.frEnd, 'LFMN');
  console.log('airport names ok');
  await p.click('[data-act=back]'); await p.waitForSelector('[data-act=open]');

  // ticked items are not struck through
  const strike = await p.evaluate(() => [...document.styleSheets].flatMap(s => [...s.cssRules]).filter(r => /line-through/.test(r.cssText)).length);
  assert.strictEqual(strike, 0, 'no strike-through rule left');
  console.log('no strike-through ok');

  // helper edge cases
  const E = await p.evaluate(() => { const T = window.PILOT_TEST, now = Date.parse('2026-12-10T12:00:00Z'), L = (date, time, arrive) => ({ date, time, arrive });
    return { before: T.isFlown({ legs: [L('2026-12-10', '13:00', '14:00')] }, now), during: T.isFlown({ legs: [L('2026-12-10', '11:00', '13:00')] }, now), after: T.isFlown({ legs: [L('2026-12-10', '09:00', '11:00')] }, now),
      night: T.isFlown({ legs: [L('2026-12-09', '23:00', '01:00')] }, now), nightNot: T.isFlown({ legs: [L('2026-12-10', '23:00', '01:00')] }, now),
      noArr: T.isFlown({ legs: [L('2026-12-10', '09:00', '')] }, now), none: T.isFlown({ legs: [] }, now), endDay: T.isFlown({ legs: [], endDate: '2026-12-10' }, now), endPast: T.isFlown({ legs: [], endDate: '2026-12-09' }, now) }; });
  assert.deepStrictEqual(E, { before: false, during: false, after: true, night: true, nightNot: false, noArr: true, none: false, endDay: false, endPast: true });
  console.log('flown rule ok');

  // GAR buttons always there, even for a flight that needs neither
  await p.evaluate(() => { const j = PILOT_TEST.S.active.find(x => x.id === 'up1'); j.legs[0].from = 'EDDM'; j.legs[0].to = 'LOWW'; });
  await p.click('[data-act=open][data-id=up1]'); await p.waitForSelector('[data-act=make-gar]', { timeout: 5000 });
  assert.ok(await p.$('[data-act=make-gar-fr]'), 'GENDEC button present for a flight that needs neither');
  assert.match(await p.textContent('[data-act=make-gar-fr]'), /Create GENDEC \(PDF\)/);
  assert.match(await p.textContent('[data-act=make-gar]'), /Create UK GAR/);
  assert.ok(!/French GAR/.test(await p.textContent('#app')), 'no "French GAR" left on the page');
  const miss = await p.evaluate(() => { const T = window.PILOT_TEST; const j = T.S.active.find(x => x.id === 'up1'); return T.frGarData(j, j.legs[0], { people: [], aircraft: [], garSettings: {} }).missing.join('|'); });
  assert.ok(!/only needed/.test(miss), 'no "not needed" block: ' + miss);
  console.log('buttons ok');
  assert.deepStrictEqual(errs, [], 'page errors: ' + errs.join(' | '));
  await browser.close(); server.close(); console.log('ALL LIST TESTS PASSED');
})().catch(e => { console.error(e); process.exit(1); });
