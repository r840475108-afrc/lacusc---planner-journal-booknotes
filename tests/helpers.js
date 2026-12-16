// Shared helpers for the lacusc test suite.
const path = require('path');
const base = require('@playwright/test');

const APP = 'file://' + path.resolve(__dirname, '..', 'index.html');
// Tests run on a fixed day so "tomorrow", "friday" etc. always mean the same date: Wednesday 16 Dec 2026, 10:00.
const TODAY = '2026-12-16';
const FIXED = new Date('2026-12-16T10:00:00');

// Every test fails if the app throws an error, without needing to check it by hand.
const test = base.test.extend({
  errors: [async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await use(errors);
    base.expect(errors, 'the app threw an error').toEqual([]);
  }, { auto: true }],
});
const { expect } = base;

/* A stand-in for the iPhone/iPad native layer: handwriting reading returns whatever the test sets in
   window.__lines (one entry per call), everything is unlocked, iCloud is off. */
const NATIVE_MOCK = `window.Capacitor={isNativePlatform:()=>true,Plugins:{LittleNative:{
  readText:async()=>{const L=window.__lines||['Buy milk tomorrow 5pm'];const k=(window.__k=(window.__k||0)+1)-1;return {lines:[{text:L[k]||L[L.length-1],confidence:1}]}},
  isUnlocked:async()=>({unlocked:true}),product:async()=>({found:false}),addListener:()=>{},
  cloudAvailable:async()=>({available:false}),setIcon:async()=>({})}}};
  try{localStorage.setItem('cutePlanner.unlocked','1')}catch(e){}`;

/** Open the app. Options: native (fake iPhone/iPad layer), pen (a Pencil has been used before), seed (number of sample entries). */
async function openApp(page, { native = false, pen = true, seed = 0, hash = '' } = {}) {
  await page.clock.install({ time: FIXED });
  await page.clock.resume();
  await page.addInitScript(`window.__LP_TEST__=1;${pen ? "try{localStorage.setItem('cutePlanner.pen','1')}catch(e){}" : ''}`);
  if (native) await page.addInitScript(NATIVE_MOCK);
  await page.goto(APP + hash);
  await page.waitForFunction(() => window.__lpTest && document.querySelector('#view').children.length > 0);
  if (seed) {
    await page.evaluate(seedEntries, seed);
    await page.reload();
    await page.waitForFunction(() => window.__lpTest && document.querySelector('#view').children.length > 0);
  }
  return page;
}

/** Writes n sample entries in the app's old storage format (so loading also tests the upgrade). */
async function seedEntries(n) {
  const day = o => { const d = new Date(); d.setDate(d.getDate() + o); return d.toISOString().slice(0, 10) };
  const L = ['personal', 'work', 'school', 'health', 'errands'], arr = [];
  for (let i = 0; i < n; i++) {
    const k = i % 10;
    arr.push({ id: 't' + i, kind: k < 6 ? 'task' : 'event', title: 'Entry number ' + i, date: day((i % 120) - 60),
      time: k >= 6 ? String(8 + i % 12).padStart(2, '0') + ':00' : '', end: '', list: L[i % 5], note: '', done: i % 3 === 0, checks: {}, created: Date.now() - i });
  }
  await new Promise((res, rej) => {
    const r = indexedDB.open('littleplanner', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put(arr, 'items'); tx.objectStore('kv').delete('fmt'); tx.oncomplete = () => { r.result.close(); res() }; tx.onerror = rej };
  });
}

/** Go to a section (home | planner | journal | books) and optionally a planner tab (today | week | month | lists | habits | notes). */
async function go(page, section, tab) {
  await page.click(`#secs [data-sec=${section}]`);
  if (tab) await page.evaluate(v => document.querySelector(`#tabs [data-v=${v}]`).click(), tab);
  await page.waitForTimeout(150);
}

/** Simulates Pencil (or finger/palm) input on a canvas. points: [[x,y],...] relative to the canvas. */
async function draw(page, selector, points, { type = 'pen', id = 1, up = true, scroll = true } = {}) {
  return page.evaluate(async ({ selector, points, type, id, up, scroll }) => {
    const cv = document.querySelector(selector);
    if (scroll) cv.scrollIntoView({ block: 'center' });
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const R = cv.getBoundingClientRect();
    const ev = (t, [x, y]) => cv.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerType: type, pointerId: id, clientX: R.left + x, clientY: R.top + y, pressure: .5 }));
    ev('pointerdown', points[0]);
    for (const p of points.slice(1)) ev('pointermove', p);
    if (up) ev('pointerup', points[points.length - 1]);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, { selector, points, type, id, up, scroll });
}
const line = (x0, y0, x1, y1, n = 12) => Array.from({ length: n }, (_, i) => [x0 + (x1 - x0) * i / (n - 1), y0 + (y1 - y0) * i / (n - 1)]);

/** Number of painted pixels on a canvas. */
const inkPixels = (page, selector) => page.evaluate(sel => {
  const c = document.querySelector(sel); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n;
}, selector);

/** Saved records in the app's database: { count, legacy, upgraded } */
const savedRecords = page => page.evaluate(() => new Promise(r => {
  const q = indexedDB.open('littleplanner', 1);
  q.onsuccess = () => { const k = q.result.transaction('kv').objectStore('kv').getAllKeys(); k.onsuccess = () => { const ks = k.result.map(String); r({ count: ks.filter(x => x.startsWith('i:') && !x.startsWith('i:pref-')).length, legacy: ks.includes('items'), upgraded: ks.includes('fmt') }); q.result.close() } };
}));
const savedRecord = (page, id) => page.evaluate(id => new Promise(r => {
  const q = indexedDB.open('littleplanner', 1);
  q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get('i:' + id); g.onsuccess = () => { r(g.result || null); q.result.close() } };
}), id);

/** Press something the way the device would: a finger tap on touch screens, a click elsewhere. */
async function press(page, locator) {
  const touch = await page.evaluate(() => matchMedia('(hover: none)').matches && 'ontouchstart' in window);
  return touch ? locator.tap() : locator.click();
}

module.exports = { test, expect, APP, TODAY, openApp, go, press, draw, line, inkPixels, savedRecords, savedRecord };
