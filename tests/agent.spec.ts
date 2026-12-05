import { expect, test } from '@playwright/test';
import {
  BrowserAgent,
  type Action,
  type Assertion,
  type BrowserEngine,
  type Extraction,
  type PageFingerprint,
  type PageSnapshot,
  type Target
} from '../src/agent';
import { PlaywrightEngine } from '../src/playwright-engine';

class FakeBrowserEngine implements BrowserEngine {
  readonly name = 'fake';
  readonly calls: string[] = [];

  async goto(url: string): Promise<void> {
    this.calls.push(`goto:${url}`);
  }

  async snapshot(): Promise<PageSnapshot> {
    this.calls.push('snapshot');
    return { url: 'https://example.test', title: 'Example', text: 'Ready', controls: [] };
  }

  async fingerprint(): Promise<PageFingerprint> {
    this.calls.push('fingerprint');
    return { fingerprint: 'stable', cacheable: true };
  }

  async act(_action: Action): Promise<void> {
    this.calls.push('act');
  }

  async assert(_assertion: Assertion): Promise<void> {
    this.calls.push('assert');
  }

  async waitFor(_target: Target, _state?: 'attached' | 'detached' | 'visible' | 'hidden'): Promise<void> {
    this.calls.push('waitFor');
  }

  async extract(_target: Target, _extraction?: Extraction): Promise<string | null> {
    this.calls.push('extract');
    return 'value';
  }

  async canReplay(_action: Action): Promise<boolean> {
    this.calls.push('canReplay');
    return true;
  }
}

test('BrowserAgent delegates its contract to a custom engine implementation', async () => {
  const engine = new FakeBrowserEngine();
  const agent = new BrowserAgent(engine);

  await agent.goto('https://example.test');
  expect((await agent.snapshot()).text).toBe('Ready');
  expect((await agent.fingerprint()).cacheable).toBe(true);
  await agent.act({ type: 'click', target: { by: 'role', role: 'button', name: 'Continue' } });
  await agent.assert({ type: 'visible', target: { by: 'text', value: 'Done' } });
  await agent.waitFor({ by: 'role', role: 'status' });
  expect(await agent.extract({ by: 'role', role: 'textbox' }, 'value')).toBe('value');
  expect(await agent.canReplay({ type: 'fill', target: { by: 'label', value: 'Search' }, value: 'item' })).toBe(true);

  expect(engine.calls).toEqual([
    'goto:https://example.test',
    'snapshot',
    'fingerprint',
    'act',
    'assert',
    'waitFor',
    'extract',
    'canReplay'
  ]);
});

test('acts on accessible elements, waits for a result, and extracts text', async ({ page }) => {
  await page.setContent(`
    <label for="email">Email</label>
    <input id="email" />
    <button onclick="document.querySelector('[role=status]').textContent = 'Submitted'">
      Submit
    </button>
    <output role="status">Ready</output>
  `);

  const agent = new BrowserAgent(new PlaywrightEngine(page));
  await agent.act({
    type: 'fill',
    target: { by: 'label', value: 'Email' },
    value: 'dev@example.com'
  });
  await agent.act({
    type: 'click',
    target: { by: 'role', role: 'button', name: 'Submit' }
  });

  await agent.waitFor({ by: 'role', role: 'status' });
  expect(await agent.extract({ by: 'role', role: 'status' })).toBe('Submitted');
  await agent.assert({
    type: 'text',
    target: { by: 'role', role: 'status' },
    value: 'Submitted'
  });
  await expect(page.getByRole('status')).toBeVisible();
});
