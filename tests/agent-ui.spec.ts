import { expect, test } from '@playwright/test';

test('local-agent form applies the verified product search to the storefront', async ({ page }) => {
  await page.route('**/api/agent', async (route) => {
    expect(route.request().method()).toBe('POST');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        query: 'Canvas Daypack',
        summary: 'Verified "Canvas Daypack" is in stock.'
      })
    });
  });
  await page.goto('/');

  await page.getByLabel('Ask the local agent').fill('Is Canvas Daypack in stock?');
  await page.getByRole('button', { name: 'Ask local agent' }).click();

  await expect(page.getByRole('status')).toHaveText('Verified "Canvas Daypack" is in stock.');
  await expect(page.getByPlaceholder('Search products...')).toHaveValue('Canvas Daypack');
  await expect(page.locator('.product:visible')).toHaveCount(1);
});

test('local-agent form displays Ollama connection errors', async ({ page }) => {
  await page.route('**/api/agent', async (route) => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Could not reach Ollama.' })
    });
  });
  await page.goto('/');

  await page.getByLabel('Ask the local agent').fill('Is Canvas Daypack in stock?');
  await page.getByRole('button', { name: 'Ask local agent' }).click();

  await expect(page.locator('p[role="alert"]')).toHaveText('Could not reach Ollama.');
});

test('live Ollama goal updates and verifies the storefront from the UI', async ({ page }, testInfo) => {
  test.skip(process.env.RUN_OLLAMA_UI_EVALS !== '1', 'Set RUN_OLLAMA_UI_EVALS=1 to run the local Ollama UI evaluation.');
  await page.goto('/');

  await page.getByLabel('Ask the local agent').fill('Find Canvas Daypack and verify it is in stock.');
  await page.getByRole('button', { name: 'Ask local agent' }).click();

  await expect(page.getByRole('status')).toContainText('Verified "Canvas Daypack" is in stock.', {
    timeout: 50_000
  });
  await expect(page.getByPlaceholder('Search products...')).toHaveValue('Canvas Daypack');
  await expect(page.locator('.product:visible')).toHaveCount(1);
  await expect(page.locator('.product:visible .stock')).toHaveText('In stock');
  await page.screenshot({ path: testInfo.outputPath('ollama-live-evaluation.png'), fullPage: true });
});
