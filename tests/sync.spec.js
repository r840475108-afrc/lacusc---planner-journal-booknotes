// Syncing between devices through a private GitHub repository.
// GitHub is replaced by a small pretend server here, so no real account or network is needed.
const { test, expect, openApp, go } = require('./helpers');

const REPO = 'rita/lacusc-data';
const TOKEN = 'github_pat_test_0123456789abcdefghij';

/** A tiny stand-in for GitHub's file API: files with versions, conflicts, and "nothing changed" answers. */
function fakeGitHub({ isPrivate = true, browser } = {}) {
  const can304 = !browser || browser.browserType().name() !== 'webkit';  // Playwright's WebKit can't fake a "nothing changed" (304) reply
  const files = new Map(); let n = 0; const log = [];
  const handler = async route => {
    const req = route.request(); const url = new URL(req.url()); const m = req.method();
    const auth = req.headers()['authorization'];
    if (auth !== 'Bearer ' + TOKEN) return route.fulfill({ status: 401, body: '{}' });
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', 'Content-Type': 'application/json' };
    if (url.pathname === `/repos/${REPO}`) return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ private: isPrivate, permissions: { push: true } }) });
    const path = decodeURIComponent(url.pathname.replace(`/repos/${REPO}/contents/`, ''));
    const f = files.get(path); log.push(m + ' ' + path);
    if (m === 'GET' || m === 'HEAD') {
      if (!f) return route.fulfill({ status: 404, headers: cors, body: '{}' });
      if (can304 && req.headers()['if-none-match'] === `"${f.sha}"`) return route.fulfill({ status: 304, headers: cors, body: '' });
      if ((req.headers()['accept'] || '').includes('raw')) return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'text/plain' }, body: f.text });
      const big = f.text.length > 1e6;
      return route.fulfill({ status: 200, headers: { ...cors, ETag: `"${f.sha}"` }, body: m === 'HEAD' ? '' : JSON.stringify({ sha: f.sha, size: f.text.length, encoding: big ? 'none' : 'base64', content: big ? '' : Buffer.from(f.text).toString('base64') }) });
    }
    if (m === 'PUT') {
      const body = JSON.parse(req.postData());
      if (f && body.sha !== f.sha) return route.fulfill({ status: 409, headers: cors, body: '{"message":"conflict"}' });
      if (!f && body.sha) return route.fulfill({ status: 422, headers: cors, body: '{}' });
      const sha = 'sha' + (++n); files.set(path, { sha, text: Buffer.from(body.content, 'base64').toString('utf8') });
      return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ content: { sha } }) });
    }
    return route.fulfill({ status: 405, headers: cors, body: '{}' });
  };
  return { files, log, handler };
}

async function device(browser, server) {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, locale: 'en-GB', timezoneId: 'Europe/London' });
  await context.route('https://api.github.com/**', server.handler);
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await openApp(page);
  return { page, context, errors };
}

async function connect(page, { repo = REPO, token = TOKEN } = {}) {
  await page.locator('button', { hasText: 'Settings' }).first().click();
  await page.click('#ghBtn');
  await page.fill('#ghRepo', repo);
  await page.fill('#ghTok', token);
  await page.click('#ghSave');
}
const titles = page => page.evaluate(() => [...window.__lpTest.items.values()].filter(i => !i.demo && (i.kind === 'task' || i.kind === 'event')).map(i => i.title).sort());
const sync = page => page.evaluate(() => window.__lpTest.sync());
const addTask = (page, title, extra = {}) => page.evaluate(([title, extra]) => window.__lpTest.put({ id: window.__lpTest.uid(), kind: 'task', title, date: '2026-12-18', time: '', end: '', list: 'personal', note: '', done: false, checks: {}, created: Date.now(), ...extra }, true), [title, extra]);

test('two devices share entries, edits, deletions and handwriting', async ({ browser }) => {
  const server = fakeGitHub({ browser });
  const ipad = await device(browser, server), iphone = await device(browser, server);

  await connect(ipad.page);
  await expect(ipad.page.locator('#ghStat')).toContainText('Synced', { timeout: 10_000 });
  await addTask(ipad.page, 'Written on iPad');
  const hw = await ipad.page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 90; const x = c.getContext('2d'); for (let i = 0; i < 300; i++) { x.fillStyle = `hsl(${i},60%,40%)`; x.fillRect(i, 40 + Math.sin(i / 7) * 30, 3, 3) } return c.toDataURL('image/png') });
  expect(hw.length).toBeGreaterThan(2000);
  await addTask(ipad.page, 'Handwritten', { hw });
  await sync(ipad.page);
  expect([...server.files.keys()].some(k => k.startsWith('blobs/')), 'handwriting stored once as its own file').toBe(true);
  expect(server.files.get('planner.json').text).not.toContain('data:image');

  await connect(iphone.page);
  await expect.poll(() => titles(iphone.page), { timeout: 10_000 }).toEqual(['Handwritten', 'Written on iPad']);
  expect(await iphone.page.evaluate(() => [...window.__lpTest.items.values()].find(i => i.title === 'Handwritten').hw)).toBe(hw);

  // edit on iPhone, delete on iPhone, add on iPhone → all reach the iPad
  await iphone.page.evaluate(() => { const T = window.__lpTest; const it = [...T.items.values()].find(i => i.title === 'Written on iPad'); T.put({ ...it, title: 'Edited on iPhone', updated: Date.now() }) });
  await iphone.page.evaluate(() => { const T = window.__lpTest; const it = [...T.items.values()].find(i => i.title === 'Handwritten'); T.items.delete(it.id); T.render(); T.saveNow() });
  await addTask(iphone.page, 'Added on iPhone');
  await sync(iphone.page);
  await sync(ipad.page);
  await expect.poll(() => titles(ipad.page)).toEqual(['Added on iPhone', 'Edited on iPhone']);

  // both add something before syncing: nothing is lost
  await addTask(ipad.page, 'Offline iPad note');
  await addTask(iphone.page, 'Offline iPhone note');
  await sync(ipad.page); await sync(iphone.page); await sync(ipad.page);
  for (const d of [ipad, iphone]) await expect.poll(() => titles(d.page)).toEqual(['Added on iPhone', 'Edited on iPhone', 'Offline iPad note', 'Offline iPhone note']);

  // after a reload the connection is remembered
  await iphone.page.reload(); await iphone.page.waitForFunction(() => window.__lpTest);
  await expect.poll(() => titles(iphone.page)).toContain('Offline iPad note');
  await expect(iphone.page.locator('#ghStat')).toContainText(/Synced|Connected/, { timeout: 10_000 });

  expect(ipad.errors).toEqual([]); expect(iphone.errors).toEqual([]);
});

test('a public repository is refused (the planner must stay private)', async ({ browser }) => {
  const server = fakeGitHub({ isPrivate: false, browser });
  const d = await device(browser, server);
  await connect(d.page);
  await expect(d.page.locator('#ghMsg')).toContainText('public');
  expect(await d.page.evaluate(() => localStorage.getItem('lp.gh'))).toBeNull();
});

test('a wrong token is refused and not saved', async ({ browser }) => {
  const server = fakeGitHub({ browser });
  const d = await device(browser, server);
  await connect(d.page, { token: 'github_pat_wrong_000000000000000' });
  await expect(d.page.locator('#ghMsg')).toContainText('didn’t accept');
  expect(await d.page.evaluate(() => localStorage.getItem('lp.gh'))).toBeNull();
});

test('the token is never put in the planner data or backups', async ({ browser }) => {
  const server = fakeGitHub({ browser });
  const d = await device(browser, server);
  await connect(d.page);
  await expect(d.page.locator('#ghStat')).toContainText('Synced', { timeout: 10_000 });
  await addTask(d.page, 'Secret check'); await sync(d.page);
  for (const f of server.files.values()) expect(f.text).not.toContain(TOKEN);
});

test('disconnecting stops syncing', async ({ browser }) => {
  const server = fakeGitHub({ browser });
  const d = await device(browser, server);
  await connect(d.page);
  await expect(d.page.locator('#ghStat')).toContainText('Synced', { timeout: 10_000 });
  await d.page.click('#ghBtn');
  await expect(d.page.locator('#ghStat')).toContainText('Not connected');
  const before = server.log.length;
  await addTask(d.page, 'Local only'); await d.page.waitForTimeout(2500);
  expect(server.log.length).toBe(before);
});
