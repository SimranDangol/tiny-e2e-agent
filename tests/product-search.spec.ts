import { expect, test } from '@playwright/test';
import { BrowserAgent } from '../src/agent';
import { PlaywrightEngine } from '../src/playwright-engine';

test('finds an in-stock product from a plain-English goal', async ({ page }, testInfo) => {
  const startedAt = performance.now();
  const agent = new BrowserAgent(new PlaywrightEngine(page));
  const goal = 'Search for a product and confirm it is in stock';

  await agent.goto('/');
  await agent.act({
    type: 'fill',
    target: { by: 'placeholder', value: 'Search products...' },
    value: 'Canvas Daypack'
  });
  await agent.assert({
    type: 'count',
    target: { by: 'css', value: '.product:visible' },
    value: 1
  });
  await agent.assert({
    type: 'text',
    target: { by: 'text', value: 'Canvas Daypack' },
    value: 'Canvas Daypack'
  });
  await agent.assert({
    type: 'text',
    target: { by: 'css', value: '.product:visible .stock' },
    value: 'In stock'
  });

  const elapsedMs = Math.round(performance.now() - startedAt);
  await page.screenshot({ path: testInfo.outputPath('product-search.png'), fullPage: true });
  console.info(JSON.stringify({
    goal,
    result: 'passed',
    elapsedMs,
    modelCalls: 0,
    steps: 5
  }));
});

test('shows a useful empty state when a search has no matches', async ({ page }) => {
  const agent = new BrowserAgent(new PlaywrightEngine(page));
  await agent.goto('/');
  await agent.act({
    type: 'fill',
    target: { by: 'label', value: 'Search products' },
    value: 'no-such-product'
  });
  await agent.assert({
    type: 'text',
    target: { by: 'css', value: '#result-count' },
    value: 'Showing 0 products'
  });
  await agent.assert({
    type: 'visible',
    target: { by: 'text', value: 'No products match your search.' }
  });
});

test('adds in-stock products, updates quantities, and calculates the subtotal', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('#cart')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Canvas Daypack to cart' }).click();
  await expect(page.getByRole('status')).toHaveText('Canvas Daypack added to your cart.');
  await page.getByRole('button', { name: 'Dismiss cart notification' }).click();
  await expect(page.getByRole('status')).toHaveCount(0);

  await page.getByRole('button', { name: 'Add Canvas Daypack to cart' }).click();
  await expect(page.getByRole('status')).toHaveText('Canvas Daypack added to your cart.');
  await expect(page.locator('#cart')).toHaveCount(0);
  await expect(page.locator('.cart-count')).toHaveText('2');
  await page.getByRole('button', { name: 'Shopping cart, 2 items' }).click();

  await expect(page.getByLabel('Quantity of Canvas Daypack')).toHaveText('2');
  await expect(page.locator('.cart-subtotal strong')).toHaveText('$136');

  await page.getByRole('button', { name: 'Decrease quantity for Canvas Daypack' }).click();
  await expect(page.getByLabel('Quantity of Canvas Daypack')).toHaveText('1');
  await expect(page.locator('.cart-subtotal strong')).toHaveText('$68');

  await page.getByRole('button', { name: 'Remove Canvas Daypack from cart' }).click();
  await expect(page.getByText('Your cart is empty.')).toBeVisible();
  await expect(page.locator('.cart-count')).toHaveText('0');
  await page.getByRole('button', { name: 'Continue shopping' }).click();
  await expect(page.locator('#cart')).toHaveCount(0);
});

test('prevents adding an out-of-stock product', async ({ page }) => {
  await page.goto('/');

  await expect(
    page.getByRole('button', { name: 'Add Insulated Bottle to cart' })
  ).toBeDisabled();
  await expect(page.locator('.cart-count')).toHaveText('0');
});
