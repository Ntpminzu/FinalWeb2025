import { test, expect } from '@playwright/test';

test('real typo policy serves suggestions and full search, including a two-edit fallback and price sort', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const input = page.locator('#site-search');
  for (const [q, title] of [
    ['pyhton', 'Python nhập môn'], ['javascrip', 'JavaScript thực hành'],
    ['lap trih', 'Python nhập môn'], ['recat', 'ReactJS từ cơ bản'],
    ['javxscropt', 'JavaScript thực hành'],
  ]) {
    await input.fill(q);
    await expect(page.getByRole('listbox').getByRole('option').filter({ hasText: title })).toBeVisible();
    await input.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`“${q}”`);
    await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
    await expect(page.getByRole('listbox')).toHaveCount(0);
  }
  await page.goto('/search?q=lap+trih&categoryId=1&sort=price_asc');
  await page.locator('#course-query').focus();
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText('Python nhập môn');
  await page.getByRole('button', { name: 'Xem tất cả kết quả' }).click();
  await expect(page.locator('.course-card .card-title a').first()).toHaveText('Python nhập môn');
  for (const q of ['jx', 'jxvxscr']) {
    const response = await request.get(`/api/v1/courses?q=${q}`);
    expect(response.status()).toBe(200);
    expect((await response.json()).pagination.total).toBe(0);
  }
  expect(errors).toEqual([]);
});

test('real engine suggestions at all three inputs: prefix, accents, typo, detail and filtered full search', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.locator('#site-search').fill('React');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await page.getByRole('option', { name: /ReactJS từ cơ bản/ }).click();
  await expect(page).toHaveURL(/\/courses\/1$/);
  await expect(page.getByRole('heading', { level: 1, name: 'ReactJS từ cơ bản', exact: true })).toBeVisible();
  await page.goto('/');
  await page.locator('#hero-search').fill('lap trinh');
  await expect(page.getByRole('listbox').getByRole('option', { name: /Python nhập môn/ })).toBeVisible();
  await page.locator('#hero-search').press('Enter');
  await expect(page).toHaveURL(/\/search\?q=lap%20trinh$/);
  const input = page.locator('#course-query');
  await input.fill('pyhton');
  const python = page.getByRole('listbox').getByRole('option');
  await expect(python).toHaveCount(1);
  await expect(python).toContainText('Python nhập môn');
  await expect(python.locator('strong')).toHaveText(/0\s*₫/);
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/courses\/3$/);
  await page.goto('/search?q=lap%20trinh&categoryId=1&sort=price_asc&page=2');
  await input.focus();
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText('Python nhập môn');
  await page.getByRole('button', { name: 'Xem tất cả kết quả' }).click();
  await expect(page).toHaveURL(/q=lap\+trinh&categoryId=1&sort=price_asc$/);
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(page.locator('.course-card .card-title a').first()).toHaveText('Python nhập môn');
  expect(errors).toEqual([]);
});

test('real search from navbar/home/list: prefix, accents, typo, URL, sort and retry', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByLabel('Tìm kiếm khóa học', { exact: true }).fill('React');
  await page.getByLabel('Tìm kiếm khóa học', { exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/search\?q=React$/);
  await expect(page.getByLabel('Từ khóa', { exact: true })).toHaveValue('React');
  await expect(page.getByRole('link', { name: 'ReactJS từ cơ bản', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Từ khóa', { exact: true })).toHaveValue('React');
  await page.getByLabel('Từ khóa', { exact: true }).fill('pyhton');
  await page.getByLabel('Từ khóa', { exact: true }).press('Enter');
  await expect(page).toHaveURL(/q=pyhton/);
  await expect(page.getByRole('link', { name: 'Python nhập môn', exact: true })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Tìm khóa học', { exact: true }).fill('lap trinh');
  await page.getByLabel('Tìm khóa học', { exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/search\?q=lap%20trinh$/);
  await expect(page.getByLabel('Từ khóa', { exact: true })).toHaveValue('lap trinh');
  await expect(page.getByRole('link', { name: 'Python nhập môn', exact: true })).toBeVisible();
  await page.getByLabel('Sắp xếp', { exact: true }).selectOption('price_asc');
  await expect(page).toHaveURL(/sort=price_asc/);
  await page.getByLabel('Danh mục', { exact: true }).selectOption('1');
  await expect(page).toHaveURL(/categoryId=1/);
  const response = await request.get('/api/v1/courses?q=lap%20trinh&sort=price_asc&categoryId=1');
  expect(response.status()).toBe(200);
  expect((await response.json()).data[0].title).toBe('Python nhập môn');
  // UI failure/retry is simulated; actual missing-engine/alias behavior is covered by engine integration.
  await page.route('**/api/v1/courses?**', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'SEARCH_UNAVAILABLE', status: 503, message: 'Tìm kiếm đang tạm gián đoạn. Vui lòng thử lại.' } }) }), { times: 1 });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Tìm kiếm đang tạm gián đoạn');
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Python nhập môn', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
