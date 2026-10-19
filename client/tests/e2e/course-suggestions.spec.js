import { test, expect } from '@playwright/test';

const pageErrors = new WeakMap();
test.beforeEach(({ page }) => {
  const errors = [];
  pageErrors.set(page, errors);
  page.on('pageerror', error => errors.push(error.message));
});
test.afterEach(({ page }) => { expect(pageErrors.get(page)).toEqual([]); });

const courses = Array.from({ length: 5 }, (_, index) => ({
  id: index + 1,
  title: index === 0 ? 'ReactJS từ cơ bản' : `Khóa gợi ý ${index + 1}`,
  thumbnail: index === 0 ? '/missing-suggestion.png' : '/imgs/course-placeholder.svg',
  price: 250000,
  salePrice: index === 0 ? 0 : null,
}));

async function mockSuggestions(page, respond = () => ({ data: courses })) {
  const requests = [];
  await page.route('**/api/v1/courses?**', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('limit') !== '5') return route.continue();
    requests.push(params);
    const payload = await respond(params, requests.length);
    await route.fulfill({ status: payload.status || 200, json: payload.body || payload }).catch(() => {});
  });
  return requests;
}

async function pauseClock(page) {
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
}

test('threshold, debounce, five DTO rows, zero sale price, image fallback and distinct ARIA IDs', async ({ page }) => {
  const requests = await mockSuggestions(page);
  await page.goto('/');
  await pauseClock(page);
  const input = page.locator('#site-search');
  for (const q of ['R', '  ', '!!']) {
    await input.fill(q);
    await page.clock.fastForward(1000);
    expect(requests).toHaveLength(0);
    await expect(page.getByRole('listbox')).toHaveCount(0);
  }
  await input.fill('Re');
  await page.clock.fastForward(249);
  expect(requests).toHaveLength(0);
  await page.clock.fastForward(1);
  await expect.poll(() => requests.length).toBe(1);
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  const first = page.getByRole('listbox').getByRole('option').first();
  await expect(first).toContainText('ReactJS từ cơ bản');
  await expect(first.locator('strong')).toHaveText(/0\s*₫/);
  await expect(first.locator('del')).toHaveText(/250\.000/);
  await expect(first.locator('img')).toHaveAttribute('src', '/imgs/course-placeholder.svg');
  const navbarList = await input.getAttribute('aria-controls');
  await expect(input).not.toHaveAttribute('aria-activedescendant');
  const hero = page.locator('#hero-search');
  await hero.fill('React');
  await page.clock.fastForward(250);
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  expect(await hero.getAttribute('aria-controls')).not.toBe(navbarList);
  expect(requests.at(-1).get('sort')).toBe('relevance');
});

test('Enter without selecting a row keeps full search at all three forms', async ({ page }) => {
  await mockSuggestions(page);
  for (const [url, selector] of [['/', '#site-search'], ['/', '#hero-search'], ['/courses', '#course-query']]) {
    await page.goto(url);
    const input = page.locator(selector);
    await input.fill('ReactJS');
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
    await input.press('Enter');
    await expect(page).toHaveURL(/(?:search|courses)\?q=ReactJS$/);
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Kết quả cho');
    await expect(page.getByRole('link', { name: 'ReactJS từ cơ bản', exact: true })).toBeVisible();
  }
});

test('manual keyboard selection, detail click, footer Tab and search button semantics', async ({ page }) => {
  await mockSuggestions(page);
  await page.goto('/');
  let input = page.locator('#site-search');
  await input.fill('React');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  await input.press('ArrowDown');
  const selected = page.getByRole('listbox').getByRole('option', { selected: true });
  await expect(selected).toContainText('ReactJS từ cơ bản');
  await expect(input).toBeFocused();
  expect(await input.getAttribute('aria-activedescendant')).toBe(await selected.getAttribute('id'));
  await page.screenshot({ path: 'test-results/course-suggestions-desktop.png', fullPage: true });
  await input.press('Enter');
  await expect(page).toHaveURL(/\/courses\/1$/);
  await expect(page.getByRole('heading', { level: 1, name: 'ReactJS từ cơ bản', exact: true })).toBeVisible();
  await page.goto('/');
  input = page.locator('#hero-search');
  await input.fill('React');
  await page.getByRole('listbox').getByRole('option').first().click();
  await expect(page).toHaveURL(/\/courses\/1$/);
  await page.goto('/');
  input = page.locator('#site-search');
  await input.fill('ReactJS');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  await input.press('ArrowDown');
  await input.press('Tab');
  await expect(page.getByRole('button', { name: 'Xem tất cả kết quả' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/search\?q=ReactJS$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Kết quả cho');
  await input.fill('React');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  await input.press('ArrowUp');
  await input.locator('xpath=ancestor::form').getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=React$/);
  await expect(page.getByRole('listbox')).toHaveCount(0);
});

test('ABA waits for a new debounce, ignores late responses, and clear/Escape cancel immediately', async ({ page }) => {
  // Deliberately ignore AbortSignal in this transport to exercise stale guards as well as cancellation.
  await page.addInitScript(() => {
    const fetchOriginal = window.fetch;
    window.fetch = (url, options) => fetchOriginal(url,
      String(url).includes('limit=5') ? { ...options, signal: undefined } : options);
  });
  let releaseOld;
  const old = new Promise(resolve => { releaseOld = resolve; });
  const requests = await mockSuggestions(page, async (params, count) => {
    if (count === 1) {
      await old;
      return { data: [{ ...courses[0], title: 'Kết quả cũ' }] };
    }
    return { data: [{ ...courses[0], title: params.get('q') }] };
  });
  await page.goto('/');
  await pauseClock(page);
  const input = page.locator('#site-search');
  await input.fill('React');
  await page.clock.fastForward(250);
  await expect.poll(() => requests.length).toBe(1);
  await input.fill('Python');
  await page.clock.fastForward(250);
  await expect(page.getByRole('listbox').getByRole('option')).toContainText('Python');
  await input.fill('React');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0);
  const oldResponse = page.waitForResponse(response => response.url().includes('q=React'));
  releaseOld();
  await oldResponse;
  await page.clock.fastForward(249);
  expect(requests).toHaveLength(2);
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0);
  await page.clock.fastForward(1);
  await expect(page.getByRole('listbox').getByRole('option')).toContainText('React');
  await input.press('ArrowDown');
  await input.fill('R');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(input).not.toHaveAttribute('aria-activedescendant');
  await input.fill('React');
  await page.clock.fastForward(250);
  await expect(page.getByRole('listbox').getByRole('option')).toContainText('React');
  await input.press('Escape');
  await page.clock.fastForward(1000);
  await expect(input).toHaveValue('React');
  await expect(page.getByRole('listbox')).toHaveCount(0);
});

test('late success/error cannot reopen after Escape, navigation or hero unmount', async ({ page }) => {
  await page.addInitScript(() => {
    const fetchOriginal = window.fetch;
    window.fetch = (url, options) => fetchOriginal(url,
      String(url).includes('limit=5') ? { ...options, signal: undefined } : options);
  });
  let release;
  let gate;
  const requests = await mockSuggestions(page, async (params) => {
    await gate;
    return params.get('q') === 'escape'
      ? { status: 503, body: { error: { message: 'late failure' } } }
      : { data: courses };
  });
  for (const [selector, q] of [['#site-search', 'escape'], ['#site-search', 'route'], ['#hero-search', 'unmount']]) {
    await page.goto('/');
    gate = new Promise(resolve => { release = resolve; });
    const count = requests.length;
    const input = page.locator(selector);
    await input.fill(q);
    await expect.poll(() => requests.length).toBe(count + 1);
    await input.press(q === 'escape' ? 'Escape' : 'Enter');
    if (q !== 'escape') await expect(page.getByRole('heading', { level: 1 })).toContainText(`“${q}”`);
    const response = page.waitForResponse(response => {
      const params = new URL(response.url()).searchParams;
      return params.get('limit') === '5' && params.get('q') === q;
    });
    release();
    await (await response).finished();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Xem tất cả kết quả' })).toHaveCount(0);
  }
});

test('composition pauses requests and blocks actual form submit until composition ends', async ({ page }) => {
  const requests = await mockSuggestions(page);
  await page.goto('/');
  await pauseClock(page);
  const input = page.locator('#hero-search');
  await input.focus();
  await input.dispatchEvent('compositionstart');
  await input.fill('lập trình');
  await input.press('Enter');
  await input.evaluate(element => element.form.requestSubmit());
  await page.clock.fastForward(1000);
  expect(new URL(page.url()).pathname).toBe('/');
  expect(requests).toHaveLength(0);
  await expect(input).toHaveValue('lập trình');
  await input.dispatchEvent('compositionend', { data: 'lập trình' });
  await page.clock.fastForward(249);
  expect(requests).toHaveLength(0);
  await page.clock.fastForward(1);
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  expect(requests[0].get('q')).toBe('lập trình');
});

test('list preserves draft and explicit filters; implicit relevance, page reset and POP closes', async ({ page }) => {
  const requests = await mockSuggestions(page);
  await page.goto('/courses');
  const input = page.locator('#course-query');
  await input.fill('React');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  expect(requests.at(-1).get('sort')).toBe('relevance');
  await page.getByLabel('Sắp xếp', { exact: true }).selectOption('price_asc');
  await expect(input).toHaveValue('React');
  await page.getByLabel('Danh mục', { exact: true }).selectOption('1');
  await input.focus();
  await expect.poll(() => requests.at(-1).get('categoryId')).toBe('1');
  expect(requests.at(-1).get('sort')).toBe('price_asc');
  await expect(input).toHaveValue('React');
  // Category-only history navigation is POP and must close even when input stays focused.
  await page.goBack();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(input).toHaveValue('React');
  await input.fill('ReactJS');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  await page.getByRole('button', { name: 'Xem tất cả kết quả' }).click();
  await expect(page).toHaveURL(/sort=price_asc&q=ReactJS$/);
  const url = new URL(page.url());
  expect(url.searchParams.has('limit')).toBe(false);
  expect(url.searchParams.has('page')).toBe(false);
  await page.goto('/search?q=ReactJS&page=2&categoryId=1&sort=price_asc');
  await input.fill('Node');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  await input.press('Enter');
  await expect(page).toHaveURL(/q=Node&categoryId=1&sort=price_asc$/);
  await expect(input).toHaveValue('Node');
});

test('loading, zero, 422, 503 and network are distinct; full search remains available', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await mockSuggestions(page, async (params) => {
    const q = params.get('q');
    if (q === 'loading') await gate;
    if (q === 'broad') return { status: 422, body: { error: { message: 'too broad' } } };
    if (q === 'unavailable') return { status: 503, body: { error: { message: 'down' } } };
    return { data: [] };
  });
  await page.goto('/');
  const input = page.locator('#site-search');
  await input.fill('loading');
  await expect(page.getByRole('status').filter({ hasText: 'Đang tìm khóa học' })).toBeVisible();
  release();
  await expect(page.getByRole('status').filter({ hasText: 'Chưa có khóa học phù hợp.' })).toBeVisible();
  await input.fill('broad');
  await expect(page.getByRole('status').filter({ hasText: 'Từ khóa quá rộng' })).toBeVisible();
  await input.fill('unavailable');
  await expect(page.getByRole('status').filter({ hasText: 'Tạm thời chưa tải được gợi ý' })).toBeVisible();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0);
  await page.route('**/api/v1/courses?**', route => new URL(route.request().url()).searchParams.get('limit') === '5'
    ? route.abort('failed') : route.fallback());
  await input.fill('network');
  await expect(page.getByRole('status').filter({ hasText: 'Tạm thời chưa tải được gợi ý' })).toBeVisible();
  await page.getByRole('button', { name: 'Xem tất cả kết quả' }).click();
  await expect(page).toHaveURL(/\/search\?q=network$/);
});

test('mobile menu visibility, touch selection, scrolling and unclipped hero popup', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await mockSuggestions(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Mở menu điều hướng' }).tap();
  const navbar = page.locator('#site-search');
  await navbar.fill('React');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  await page.getByRole('button', { name: 'Mở menu điều hướng' }).tap();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Mở menu điều hướng' }).tap();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await navbar.tap();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  await page.getByRole('listbox').getByRole('option').first().tap();
  await expect(page).toHaveURL(/\/courses\/1$/);
  await page.goto('/');
  const hero = page.locator('#hero-search');
  await hero.fill('React');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(5);
  const list = page.getByRole('listbox');
  // Drive a real Chromium touch scroll; pointercancel must not prevent scrolling.
  const box = await list.boundingBox();
  const session = await context.newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height - 20 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width / 2, y: box.y + 20 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => list.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await hero.press('ArrowUp');
  await expect(page.getByRole('listbox').getByRole('option', { selected: true })).toContainText('Khóa gợi ý 5');
  const popup = page.locator('.hero-search .course-suggestions');
  const rect = await popup.boundingBox();
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/course-suggestions-mobile.png', fullPage: true });
  await page.getByRole('listbox').getByRole('option').last().tap();
  await expect(page).toHaveURL(/\/courses\/5$/);
  expect(errors).toEqual([]);
  await context.close();
});
