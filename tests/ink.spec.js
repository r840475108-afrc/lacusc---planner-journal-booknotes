// Handwriting: Pencil strokes, palm rejection, handwritten tasks, day pop-ups, journal page.
const { test, expect, openApp, go, draw, line, inkPixels } = require('./helpers');

const strokesOf = (page, kind) => page.evaluate(k => [...window.__lpTest.items.values()].filter(i => i.kind === k).reduce((n, i) => n + (i.ink || []).length, 0), kind);

async function openBook(page) {
  await go(page, 'books');
  await page.fill('#bTitle', 'Physics');
  await page.locator('#bookForm').evaluate(f => f.requestSubmit());
  await page.locator('text=Physics').first().click();
  await expect(page.locator('#bkInk')).toBeVisible();
}

test('notes: Pencil strokes appear', async ({ page }) => {
  await openApp(page);
  await go(page, 'planner', 'notes');
  await page.locator('[data-newnote]').first().click();
  await draw(page, '#ink', line(40, 60, 300, 90));
  expect(await inkPixels(page, '#ink')).toBeGreaterThan(200);
});

test('book page: every stroke is kept, including quick ones in a row', async ({ page }) => {
  await openApp(page);
  await openBook(page);
  for (let s = 0; s < 8; s++) await draw(page, '#bkInk', line(40, 60 + s * 40, 260, 70 + s * 40, 10));
  await expect.poll(() => strokesOf(page, 'bookink')).toBe(8);
});

test('book page: a palm resting on the screen never swallows the Pencil stroke', async ({ page }) => {
  await openApp(page);
  await openBook(page);
  for (let s = 0; s < 4; s++) {
    await draw(page, '#bkInk', [[400, 500]], { type: 'touch', id: 9, up: false });    // palm lands first
    await draw(page, '#bkInk', line(40, 60 + s * 50, 240, 80 + s * 50, 10));            // then the Pencil writes
    await draw(page, '#bkInk', [[400, 500]], { type: 'touch', id: 9 });                  // palm lifts
    await page.waitForTimeout(1000);
  }
  await expect.poll(() => strokesOf(page, 'bookink')).toBe(4);
});

test('a palm dragging while writing does not scroll the page or press buttons', async ({ page }) => {
  await openApp(page);
  await openBook(page);
  await draw(page, '#bkInk', line(100, 100, 300, 180, 20), { up: false });
  const y0 = await page.evaluate(() => scrollY);
  await draw(page, '#bkInk', line(300, 500, 300, 300, 10), { type: 'touch', id: 2, scroll: false });
  await draw(page, '#bkInk', line(300, 180, 400, 220, 10), { scroll: false });
  expect(await page.evaluate(() => scrollY)).toBe(y0);
  const pressed = await page.evaluate(() => { let hit = 0; const b = document.querySelector('#secs [data-sec=home]'); b.addEventListener('click', () => hit++, { once: true });
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' })); b.dispatchEvent(new PointerEvent('click', { bubbles: true, cancelable: true, pointerType: 'touch' })); return hit });
  expect(pressed).toBe(0);
  await page.waitForTimeout(1100);
  await page.click('#secs [data-sec=home]');
  await expect(page.locator('#secs [data-sec=home]')).toHaveAttribute('aria-current', 'true');
});

test('planner: a handwritten task stays as handwriting and is sorted by what it says', async ({ page }) => {
  await openApp(page, { native: true });
  await page.evaluate(() => { window.__lines = ['Buy milk tomorrow 5pm'] });
  await go(page, 'planner', 'today');
  for (let w = 0; w < 3; w++) await draw(page, '#qCv', line(20 + w * 60, 20, 60 + w * 60, 40, 8));
  await expect(page.locator('#qStat')).toContainText('Added', { timeout: 8000 });
  const it = await page.evaluate(() => [...window.__lpTest.items.values()].find(i => i.hw));
  expect(it).toMatchObject({ title: 'Buy milk', date: '2026-12-17', time: '17:00', list: 'errands', kind: 'event' });
  expect(it.hw).toMatch(/^data:image\/png/);
});

test('planner: two written lines become two handwritten tasks', async ({ page }) => {
  await openApp(page, { native: true });
  await page.evaluate(() => { window.__lines = ['Dentist 9:30', 'Call mum'] });
  await go(page, 'planner', 'today');
  await draw(page, '#qCv', line(20, 14, 160, 30, 10));
  await draw(page, '#qCv', line(20, 60, 160, 76, 10));
  await expect(page.locator('#qStat')).toContainText('2 handwritten', { timeout: 8000 });
});

test('month: a finger tap on a day opens its pop-up, and writing there adds to that day', async ({ page }) => {
  await openApp(page, { native: true });
  await page.evaluate(() => { window.__lines = ['Dentist 9:30'] });
  await go(page, 'planner', 'month');
  const cell = page.locator('[data-sel]').nth(15);
  const day = await cell.getAttribute('data-sel');
  await cell.dispatchEvent('pointerdown', { pointerType: 'touch', bubbles: true });  // a finger tap (a Pencil tap writes on the calendar instead)
  await cell.dispatchEvent('click');
  await expect(page.locator('#popCv')).toBeVisible();
  await draw(page, '#popCv', line(20, 20, 200, 40, 10));
  await expect.poll(() => page.evaluate(d => [...window.__lpTest.items.values()].filter(i => i.hw && i.date === d).length, day), { timeout: 8000 }).toBe(1);
  await expect(page.locator('.pop img.hwt')).toHaveCount(1);
});

test('journal: the handwritten page keeps its ink through updates and reloads', async ({ page }) => {
  await openApp(page);
  await go(page, 'journal');
  await draw(page, '#jInk', line(30, 40, 300, 80));
  await expect.poll(() => strokesOf(page, 'journalink')).toBe(1);
  const px = await inkPixels(page, '#jInk');
  expect(px).toBeGreaterThan(150);
  await page.evaluate(() => window.__lpTest.render());
  expect(await inkPixels(page, '#jInk')).toBe(px);
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForFunction(() => window.__lpTest);
  await go(page, 'journal');
  await expect.poll(() => inkPixels(page, '#jInk')).toBeGreaterThan(150);
});
