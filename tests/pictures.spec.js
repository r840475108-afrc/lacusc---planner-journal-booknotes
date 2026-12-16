// Pictures: picture of the day upload, and nothing ever shows as a broken image.
const path = require('path');
const { test, expect, openApp, go } = require('./helpers');

test('picture of the day: upload, keep after reopening, remove', async ({ page }) => {
  await openApp(page);
  await go(page, 'planner', 'today');
  await page.setInputFiles('#potdFile', path.join(__dirname, 'fixture-photo.jpg'));
  await expect(page.locator('[data-potdoff]')).toHaveCount(1);
  await expect(page.locator('.potd img')).toHaveJSProperty('complete', true);

  await page.waitForTimeout(600);
  await page.reload();
  await page.waitForFunction(() => window.__lpTest);
  await go(page, 'planner', 'today');
  await expect(page.locator('[data-potdoff]')).toHaveCount(1);

  await page.click('[data-potdoff]');
  await expect(page.locator('[data-potdoff]')).toHaveCount(0);
  await expect(page.locator('#potdFile')).toHaveCount(1);
});

test('a picture that cannot load is replaced by one of the app’s own pictures', async ({ page }) => {
  await page.route('https://r840475108-afrc.github.io/**', r => r.abort());
  await openApp(page);
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<img id="bad" src="img/does-not-exist.jpg"><img id="bad2" src="blob:gone">'));
  for (const id of ['#bad', '#bad2']) {
    await expect.poll(() => page.locator(id).evaluate(i => i.complete && i.naturalWidth > 0)).toBe(true);
    expect(await page.locator(id).getAttribute('src')).toMatch(/^img\/[pt]\d\d\.jpg$/);
  }
});
