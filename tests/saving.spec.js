// Saving: only changed entries are written, the old format upgrades, nothing is lost on reload.
const { test, expect, openApp, go, savedRecords, savedRecord } = require('./helpers');

test('old saved data upgrades to one record per entry', async ({ page }) => {
  await openApp(page, { seed: 50 });
  await expect.poll(() => savedRecords(page)).toEqual({ count: 50, legacy: false, upgraded: true });
});

test('a new task and a tick survive closing and reopening', async ({ page }) => {
  await openApp(page, { seed: 30 });
  await expect.poll(() => savedRecords(page).then(r => r.count)).toBe(30);
  await go(page, 'planner', 'lists');
  await page.fill('#aTitle', 'Persist me friday');
  await page.locator('#addForm').evaluate(f => f.requestSubmit());
  const id = await page.locator('.tick').first().getAttribute('data-tick');
  const before = await page.evaluate(id => window.__lpTest.items.get(id).done, id);
  await page.locator(`[data-tick="${id}"]`).click();
  await expect.poll(async () => (await savedRecord(page, id))?.done).toBe(!before);
  await expect.poll(() => savedRecords(page).then(r => r.count)).toBe(31);

  await page.reload();
  await page.waitForFunction(() => window.__lpTest);
  await go(page, 'planner', 'lists');
  await expect(page.locator('#view')).toContainText('Persist me');
  expect(await page.evaluate(id => window.__lpTest.items.get(id).done, id)).toBe(!before);
});

test('deleting removes the saved record', async ({ page }) => {
  await openApp(page, { seed: 10 });
  await expect.poll(() => savedRecords(page).then(r => r.count)).toBe(10);
  await go(page, 'planner', 'lists');
  const id = await page.locator('#view [data-edit]').first().getAttribute('data-edit');
  await page.locator(`#view [data-edit="${id}"]`).first().click();
  await page.click('#eDel');
  await expect.poll(() => savedRecord(page, id)).toBeNull();
});

test('saving a tick writes one record, not the whole planner', async ({ page }) => {
  await openApp(page, { seed: 300 });
  await expect.poll(() => savedRecords(page).then(r => r.count)).toBe(300);
  await go(page, 'planner', 'lists');
  const written = await page.evaluate(async () => {
    const T = window.__lpTest; const id = document.querySelector('.tick').dataset.tick;
    T.put({ ...T.items.get(id), done: !T.items.get(id).done });
    const tx = IDBObjectStore.prototype.put; let n = 0;
    IDBObjectStore.prototype.put = function (...a) { if (!String(a[1]).startsWith('i:pref-')) n++; return tx.apply(this, a) };
    T.saveNow(); IDBObjectStore.prototype.put = tx; return n;
  });
  expect(written).toBe(1);
});
