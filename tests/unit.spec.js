// Unit tests: single functions, called directly inside the app (Wednesday 16 Dec 2026).
const { test, expect, openApp } = require('./helpers');

test.beforeEach(async ({ page }) => { await openApp(page) });
const T = (page, fn, ...args) => page.evaluate(([src, args]) => (new Function('T', 'args', 'return (' + src + ')(T,...args)'))(window.__lpTest, args), [fn.toString(), args]);

test.describe('reading a typed or handwritten line (parseLine)', () => {
  const cases = [
    ['Buy milk tomorrow 5pm', { title: 'Buy milk', kind: 'event', date: '2026-12-17', time: '17:00', list: 'errands' }],
    ['Dentist 9:30', { title: 'Dentist', kind: 'event', date: '', time: '09:30', list: 'health' }],
    ['Call mum', { title: 'Call mum', kind: 'task', date: '', time: '', list: 'personal' }],
    ['Essay due friday', { title: 'Essay due', kind: 'task', date: '2026-12-18' }],
    ['Gym monday 7am', { title: 'Gym', kind: 'event', date: '2026-12-21', time: '07:00', list: 'health' }],
    ['Meeting 14:00-15:30 work', { kind: 'event', time: '14:00', end: '15:30', list: 'work' }],
    ['Lunch with Amy tomorrow 1pm', { title: 'Lunch with Amy', date: '2026-12-17', time: '13:00' }],
  ];
  for (const [text, want] of cases) {
    test(`"${text}"`, async ({ page }) => {
      expect(await T(page, (T, t) => T.parseLine(t), text)).toMatchObject(want);
    });
  }
});

test('dates: adding days crosses months, years and leap days', async ({ page }) => {
  expect(await T(page, T => [T.today(), T.addDays('2026-12-31', 1), T.addDays('2027-03-01', -1), T.addDays('2028-03-01', -1), T.addDays('2026-12-16', 7)]))
    .toEqual(['2026-12-16', '2027-01-01', '2027-02-28', '2028-02-29', '2026-12-23']);
});

test('dates: friendly labels', async ({ page }) => {
  expect(await T(page, T => ['2026-12-16', '2026-12-17', '2026-12-15', '', '2026-12-25'].map(d => T.whenLabel({ date: d }))))
    .toEqual(['Today', 'Tomorrow', 'Yesterday', 'Someday', expect.stringMatching(/25/)]);
});

test('dates: the fast cached formatter matches the browser formatter', async ({ page }) => {
  const r = await T(page, T => {
    const opts = [undefined, { weekday: 'short', day: 'numeric', month: 'short' }, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, { month: 'long', year: 'numeric' }];
    return ['2026-12-16', '2027-01-01', '2028-02-29'].flatMap(d => opts.map(o => [T.fmt(d, o), T.parse(d).toLocaleDateString(undefined, o)]));
  });
  for (const [mine, browser] of r) expect(mine).toBe(browser);
});

test('safe text: HTML is escaped', async ({ page }) => {
  expect(await T(page, T => T.esc('<b onclick="x">Tom & Jerry\'s</b>'))).not.toMatch(/[<>"]/);
});

test('day lookup sees new, moved and deleted entries straight away', async ({ page }) => {
  const r = await T(page, T => {
    const day = '2027-01-05', id = 'u1';
    const a = T.onDay(day).length;
    T.put({ id, kind: 'task', title: 'Unit', date: day, time: '', list: 'personal', done: false, checks: {}, created: 1 }, true);
    const b = T.onDay(day).filter(i => i.id === id).length;
    T.put({ ...T.items.get(id), date: '2027-01-06' });
    const c = [T.onDay(day).filter(i => i.id === id).length, T.onDay('2027-01-06').filter(i => i.id === id).length];
    T.items.delete(id); T.render();
    return [a, b, c, T.onDay('2027-01-06').filter(i => i.id === id).length];
  });
  expect(r).toEqual([0, 1, [0, 1], 0]);
});

test('day lookup sorts by time, untimed last', async ({ page }) => {
  const order = await T(page, T => {
    const d = '2027-02-02';
    [['c', ''], ['a', '08:00'], ['b', '13:30']].forEach(([id, time], k) => T.put({ id: 'o' + id, kind: 'event', title: id, date: d, time, list: 'work', done: false, checks: {}, created: k }, true));
    return T.onDay(d).map(i => i.title);
  });
  expect(order).toEqual(['a', 'b', 'c']);
});

test.describe('handwriting split into lines (inkRows)', () => {
  const stroke = (x, y, w = 40, h = 20) => ({ t: 'p', c: '#333', w: 4, p: [x, y, .5, x + w, y + h, .5, x + w * 2, y, .5] });
  test('two written lines become two rows, in order', async ({ page }) => {
    const rows = await T(page, (T, s) => T.inkRows(s).map(r => r.length), [stroke(20, 120), stroke(140, 125), stroke(20, 20), stroke(150, 22)]);
    expect(rows).toEqual([2, 2]);
  });
  test('an i-dot above the line joins that line', async ({ page }) => {
    const rows = await T(page, (T, s) => T.inkRows(s).length, [stroke(20, 40), stroke(140, 42), { t: 'p', c: '#333', w: 4, p: [60, 26, .5, 61, 27, .5] }]);
    expect(rows).toBe(1);
  });
  test('cropping keeps the writing and trims the blank page', async ({ page }) => {
    const [w, h] = await T(page, T => { const c = T.inkCrop([{ t: 'p', c: '#333', w: 4, p: [100, 100, .5, 300, 140, .5] }]); return [c.width, c.height] });
    expect(w).toBeGreaterThan(h);
    expect(w).toBeLessThan(1000);
  });
});

test('handwritten tasks show as a picture of the writing, with the reading kept for screen readers', async ({ page }) => {
  const html = await T(page, T => T.ttl({ title: 'Dentist', hw: 'data:image/png;base64,AAAA' }) + '|' + T.ttl({ title: 'A & B' }));
  expect(html).toContain('<img class="hwt"');
  expect(html).toContain('alt="Dentist"');
  expect(html.split('|')[1]).toBe('A &amp; B');
});

test.describe('gentle screen updates (morphInto)', () => {
  const variants = [
    ['<ul><li>a</li><li>b</li></ul>', '<ul><li>a</li><li>c</li><li>d</li></ul>'],
    ['<div class="x" data-a="1"><span>1</span></div><p>p</p>', '<div class="y"><span>2</span><em>new</em></div>'],
    ['<section><h2>T</h2><button aria-pressed="false">b</button></section>', '<section><h2>T</h2><button aria-pressed="true">b</button></section><footer>f</footer>'],
    ['<p>one</p><p>two</p><p>three</p>', '<p>three</p>'],
    ['<label><input type="checkbox"> ok</label><input value="a">', '<label><input type="checkbox" checked> ok</label><input value="b">'],
  ];
  for (const [i, [from, to]] of variants.entries()) {
    test(`result equals a full rebuild #${i + 1}`, async ({ page }) => {
      const ok = await T(page, (T, from, to) => {
        const a = document.createElement('div'), b = document.createElement('div');
        a.innerHTML = from; T.morphInto(a, to); b.innerHTML = to;
        return a.isEqualNode(b) && [...a.querySelectorAll('input')].every((x, k) => x.value === b.querySelectorAll('input')[k].value && x.checked === b.querySelectorAll('input')[k].checked);
      }, from, to);
      expect(ok).toBe(true);
    });
  }
  test('unchanged parts are kept (no flashing pictures)', async ({ page }) => {
    const kept = await T(page, T => {
      const a = document.createElement('div'); a.innerHTML = '<img src="img/p05.jpg"><p>old</p>';
      const img = a.querySelector('img'); T.morphInto(a, '<img src="img/p05.jpg"><p>new</p>');
      return a.querySelector('img') === img && a.querySelector('p').textContent === 'new';
    });
    expect(kept).toBe(true);
  });
});
