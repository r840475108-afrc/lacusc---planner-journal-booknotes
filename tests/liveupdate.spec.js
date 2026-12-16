// The live updater: the installed app downloads a newer index.html from GitHub Pages and uses it on next launch.
const fs = require('fs');
const path = require('path');
const { test, expect, APP } = require('./helpers');

const SITE = 'https://r840475108-afrc.github.io/lacusc---planner-journal-booknotes/**';
const current = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const version = Number(current.match(/window\.LP_VERSION=(\d+);/)[1]);
const NATIVE = 'window.Capacitor={isNativePlatform:()=>true,Plugins:{}};';
const serve = html => route => route.fulfill({ status: 200, body: html, headers: { 'Content-Type': 'text/html', 'Access-Control-Allow-Origin': '*' } });

test('the page declares a version number', () => {
  expect(version).toBeGreaterThan(0);
});

test('a newer version is downloaded, then used on the next launch, keeping all data', async ({ page, context }) => {
  const newer = current.replace(`window.LP_VERSION=${version};`, `window.LP_VERSION=${version + 1};`).replace('<title>lacusc</title>', '<title>NEWER</title>');
  await context.route(SITE, serve(newer));
  await context.addInitScript(NATIVE);
  await page.goto(APP);
  await page.click('#secs [data-sec=planner]');
  await page.fill('#aTitle', 'Keep me');
  await page.locator('#addForm').evaluate(f => f.requestSubmit());
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lp.live.v')), { timeout: 10_000 }).toBe(String(version + 1));

  await page.reload();
  await expect(page).toHaveTitle('NEWER');
  expect(await page.evaluate(() => window.__LP_LIVE)).toBe(1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lp.boot'))).toBe('ok');
  await page.click('#secs [data-sec=planner]');
  await expect(page.locator('#view')).toContainText('Keep me');
});

test('an older or broken download is ignored', async ({ page, context }) => {
  const older = current.replace(`window.LP_VERSION=${version};`, `window.LP_VERSION=${version - 1};`);
  await context.route(SITE, serve(older));
  await context.addInitScript(NATIVE);
  await page.goto(APP);
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => localStorage.getItem('lp.live.v'))).toBeNull();

  await context.unroute(SITE);
  await context.route(SITE, serve('<html>oops</html>'));
  await page.reload();
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => localStorage.getItem('lp.live.v'))).toBeNull();
});

test('an update that crashes on start is thrown away automatically', async ({ page, context, errors }) => {
  const crashing = current.replace(`window.LP_VERSION=${version};`, `window.LP_VERSION=${version + 1};`)
    .replace('<script>\n{\nconst LISTS', '<script>\n{throw new Error("broken update");\nconst LISTS');
  expect(crashing).toContain('broken update');
  await context.route(SITE, serve(crashing));
  await context.addInitScript(NATIVE);
  await page.goto(APP);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lp.live.v')), { timeout: 10_000 }).toBe(String(version + 1));
  await page.reload();                      // the bad update fails to start
  await page.waitForTimeout(1500);
  await context.unroute(SITE);
  await context.route(SITE, r => r.abort());
  await page.reload();                      // next launch notices and goes back to the built-in version
  await expect(page).toHaveTitle('lacusc');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lp.live.html'))).toBeNull();
  await expect(page.locator('#view')).not.toBeEmpty();
  expect(errors.every(e => e.includes('broken update'))).toBe(true);
  errors.length = 0;                        // the only errors were from the deliberately broken update
});
