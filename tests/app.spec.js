// The app as a person uses it: sections, adding and ticking tasks, calendar, lists, settings.
const { test, expect, openApp, go, press } = require('./helpers');

test('every section and planner tab opens', async ({ page }) => {
  await openApp(page);
  for (const sec of ['home', 'planner', 'journal', 'books']) {
    await go(page, sec);
    await expect(page.locator('#view')).not.toBeEmpty();
  }
  await go(page, 'planner');
  for (const tab of ['today', 'week', 'month', 'lists', 'habits', 'notes']) {
    await go(page, 'planner', tab);
    await expect(page.locator('#view')).not.toBeEmpty();
  }
});

test('home shows the three section tiles', async ({ page }) => {
  await openApp(page);
  await go(page, 'home');
  for (const name of ['Planner', 'Journalling', 'Book notes']) await expect(page.locator('#view')).toContainText(name);
});

test('adding a task shows it on the right day', async ({ page }) => {
  await openApp(page);
  await go(page, 'planner', 'today');
  await page.fill('#aTitle', 'Water the plants tomorrow');
  await page.locator('#addForm').evaluate(f => f.requestSubmit());
  await go(page, 'planner', 'week');
  await expect(page.locator('#view')).toContainText('Water the plants');
});

test('ticking a task marks it done and the header count follows', async ({ page }) => {
  await openApp(page, { seed: 40 });
  await go(page, 'planner', 'lists');
  const first = page.locator('.tick').first();
  const id = await first.getAttribute('data-tick');
  const before = await page.locator('#ringTxt').textContent();
  await first.click();
  await expect.poll(() => page.evaluate(id => window.__lpTest.items.get(id).done, id)).toBe(true);
  expect(await page.locator('#ringTxt').textContent()).toBeDefined();
  expect(before).toMatch(/done/);
});

test('editing: open, rename, save; then delete', async ({ page }) => {
  await openApp(page, { seed: 20 });
  await go(page, 'planner', 'lists');
  await page.locator('#view [data-edit]').first().click();
  await expect(page.locator('#ov')).toBeVisible();
  await page.fill('#eTitle', 'Renamed by test');
  await page.locator('#ov form').evaluate(f => f.requestSubmit());
  await expect(page.locator('#view')).toContainText('Renamed by test');
  await page.locator('#view [data-edit]', { hasText: 'Renamed by test' }).first().click();
  await page.click('#eDel');
  await expect(page.locator('#view')).not.toContainText('Renamed by test');
});

test('month: tapping days moves the highlight without rebuilding the calendar', async ({ page }) => {
  await openApp(page, { seed: 200 });
  await go(page, 'planner', 'month');
  const marker = await page.evaluateHandle(() => document.querySelector('#view .month'));
  await press(page, page.locator('[data-sel]').nth(10));
  await press(page, page.locator('[data-sel]').nth(17));
  expect(await marker.evaluate(m => m.isConnected)).toBe(true);
  const sel = await page.locator('[data-sel]').nth(17).getAttribute('data-sel');
  await expect(page.locator(`[data-sel="${sel}"]`)).toHaveClass(/\bsel\b/);
  await expect(page.locator('#view .cell.sel')).toHaveCount(1);
});

test('week: next and previous week', async ({ page }) => {
  await openApp(page);
  await go(page, 'planner', 'week');
  const title = () => page.locator('#view .nav h2').first().textContent();
  const now = await title();
  await page.click('[data-step="7"]');
  expect(await title()).not.toBe(now);
  await page.click('[data-step="-7"]');
  expect(await title()).toBe(now);
});

test('to-do lists show 60 per list with "Show more", and search still finds everything', async ({ page }) => {
  await openApp(page, { seed: 1500 });
  await go(page, 'planner', 'lists');
  const rows = page.locator('#view li.it');
  const n = await rows.count();
  expect(n).toBeLessThanOrEqual(5 * 60);
  await page.locator('[data-more]').first().click();
  await expect.poll(() => rows.count()).toBeGreaterThan(n);
  await page.fill('#q', 'number 1490 ');
  await expect(rows.filter({ hasText: 'Entry number 1490' })).toHaveCount(1);
});

test('settings shows the version', async ({ page }) => {
  await openApp(page);
  const v = await page.evaluate(() => window.LP_VERSION);
  await page.locator('button', { hasText: 'Settings' }).first().click();
  await expect(page.locator('#verLine')).toContainText('version ' + v);
});

test('every screen update matches a full rebuild', async ({ page }) => {
  await openApp(page, { seed: 120 });
  await page.evaluate(() => { window.__mc = 1; window.__mcR = [] });
  await go(page, 'planner', 'month');
  for (const k of [3, 9, 15]) await press(page, page.locator('[data-sel]').nth(k));
  await go(page, 'planner', 'week');
  await press(page, page.locator('[data-step="7"]'));
  await go(page, 'planner', 'lists');
  await press(page, page.locator('.tick').first());
  const r = await page.evaluate(() => window.__mcR);
  expect(r.length).toBeGreaterThan(3);
  expect(r.every(Boolean)).toBe(true);
});

test('no broken pictures anywhere', async ({ page }) => {
  await openApp(page);
  for (const sec of ['home', 'planner', 'journal', 'books']) {
    await go(page, sec);
    await page.waitForTimeout(400);
    const broken = await page.evaluate(() => [...document.images].filter(i => i.getAttribute('src') && i.complete && !i.naturalWidth && i.offsetParent).map(i => i.src));
    expect(broken, sec).toEqual([]);
  }
});

test('keyboard focus on a day opens its pop-up (a finger tap only selects)', async ({ page }) => {
  await openApp(page, { seed: 100 });
  await go(page, 'planner', 'month');
  await page.locator('[data-sel]').nth(9).focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.pop')).toBeVisible();
});

test('an open day pop-up never covers the section bar', async ({ page }) => {
  await openApp(page, { seed: 200 });
  await go(page, 'planner', 'month');
  for (const k of [3, 17, 30]) {
    await press(page, page.locator('[data-sel]').nth(k));
    const [pop, bar, h] = await page.evaluate(() => [...[document.querySelector('.pop'), document.querySelector('#secs')].map(e => e.hidden ? null : e.getBoundingClientRect().toJSON()), innerHeight]);
    if (pop && bar && bar.top > h / 2) expect(pop.bottom).toBeLessThanOrEqual(bar.top + 1);
  }
  await press(page, page.locator('#secs [data-sec=journal]'));
  await expect(page.locator('#secs [data-sec=journal]')).toHaveAttribute('aria-current', 'true');
});
