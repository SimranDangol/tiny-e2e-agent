import { createHash } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { BrowserAssertionError, TargetResolutionError } from './agent';
import type {
  Action,
  Assertion,
  BrowserEngine,
  Extraction,
  PageControl,
  PageFingerprint,
  PageSnapshot,
  Target
} from './agent';

export class PlaywrightEngine implements BrowserEngine {
  readonly name = 'playwright';

  constructor(private readonly page: Page) {}

  async goto(url: string): Promise<void> {
    await this.page.goto(url);
  }

  async snapshot(): Promise<PageSnapshot> {
    const text = (await this.page.locator('body').innerText())
      .replace('Open Next.js Dev Tools', '')
      .slice(0, 12000);
    const controls = await this.page
      .locator('input,button,select,textarea,a,[role="button"],[role="link"]')
      .evaluateAll((elements): PageControl[] => elements
        .filter((element) => !element.hasAttribute('data-nextjs-dev-tools-button'))
        .slice(0, 60)
        .map((element) => ({
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute('role') ?? '',
        label: element.getAttribute('aria-label') ?? '',
        placeholder: element.getAttribute('placeholder') ?? '',
        name: element.getAttribute('name') ?? '',
        text: (element.textContent ?? '').trim().slice(0, 160),
        testId: element.getAttribute('data-testid') ?? ''
        })));
    return {
      url: this.page.url(),
      title: await this.page.title(),
      text,
      controls
    };
  }

  async fingerprint(): Promise<PageFingerprint> {
    const body = await this.page.locator('body').innerText();
    const controls = await this.snapshot().then((snapshot) => snapshot.controls);
    const fields = await this.page.locator('input,textarea,select').evaluateAll((elements) =>
      elements.map((element) => {
        const field = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const password = element instanceof HTMLInputElement && element.type === 'password';
        return {
          tag: element.tagName,
          type: element instanceof HTMLInputElement ? element.type : '',
          name: element.getAttribute('name') ?? '',
          value: password ? '' : field.value,
          checked: element instanceof HTMLInputElement ? element.checked : false,
          password
        };
      })
    );
    return {
      cacheable: fields.every((field) => !field.password),
      fingerprint: createHash('sha256')
        .update(JSON.stringify({ url: this.page.url(), body, controls, fields }))
        .digest('hex')
    };
  }

  async act(action: Action): Promise<void> {
    const target = await this.resolveLabelTarget(action.target);
    const locator = this.locator(target);
    const count = await locator.count();
    if (count !== 1) {
      throw new TargetResolutionError(`The action target matched ${count} elements; choose one matching element.`);
    }
    switch (action.type) {
      case 'click':
        await locator.click();
        return;
      case 'fill':
        await locator.fill(action.value);
        return;
      case 'press':
        await locator.press(action.key);
        return;
      case 'check':
        await locator.check();
        return;
      case 'uncheck':
        await locator.uncheck();
        return;
      case 'selectOption':
        await locator.selectOption(action.value);
        return;
    }
  }

  async assert(assertion: Assertion): Promise<void> {
    try {
      switch (assertion.type) {
        case 'visible':
          await expect(this.locator(assertion.target)).toBeVisible();
          return;
        case 'hidden':
          await expect(this.locator(assertion.target)).toBeHidden();
          return;
        case 'text':
          await expect(this.locator(assertion.target)).toContainText(assertion.value);
          return;
        case 'count':
          await expect(this.locator(assertion.target)).toHaveCount(assertion.value);
          return;
        case 'url':
          await expect(this.page).toHaveURL(assertion.value);
          return;
      }
    } catch (error) {
      if (error instanceof Error) {
        throw new BrowserAssertionError(error.message);
      }
      throw error;
    }
  }

  async waitFor(
    target: Target,
    state: 'attached' | 'detached' | 'visible' | 'hidden' = 'visible',
    timeout?: number
  ): Promise<void> {
    await this.locator(target).waitFor({ state, timeout });
  }

  async extract(target: Target, extraction: Extraction = 'text'): Promise<string | null> {
    const locator = this.locator(target);
    if (extraction === 'text') {
      return locator.innerText();
    }
    if (extraction === 'value') {
      return locator.inputValue();
    }
    return locator.getAttribute(extraction.attribute);
  }

  async canReplay(action: Action): Promise<boolean> {
    if (action.type !== 'fill') {
      return false;
    }
    const target = await this.resolveLabelTarget(action.target);
    const locator = this.locator(target);
    if (await locator.count() !== 1) {
      return false;
    }
    return locator.evaluate((element) =>
      element instanceof HTMLInputElement
        ? element.type === 'search' || element.dataset.e2eReplaySafe === 'true'
        : element instanceof HTMLTextAreaElement && element.dataset.e2eReplaySafe === 'true'
    );
  }

  private async resolveLabelTarget(target: Target): Promise<Target> {
    if (target.by !== 'label') {
      return target;
    }
    const labelCount = await this.page.getByLabel(target.value, { exact: target.exact }).count();
    if (labelCount === 1) {
      return target;
    }
    if (labelCount > 1) {
      throw new TargetResolutionError(`The label target matched ${labelCount} elements; choose a more specific target.`);
    }
    const placeholderCount = await this.page.getByPlaceholder(target.value, { exact: true }).count();
    if (placeholderCount === 1) {
      return { by: 'placeholder', value: target.value, exact: true };
    }
    throw new TargetResolutionError('No associated label or exact placeholder matched that target.');
  }

  private locator(target: Target): Locator {
    switch (target.by) {
      case 'role':
        return this.page.getByRole(target.role, { name: target.name, exact: target.exact });
      case 'label':
        return this.page.getByLabel(target.value, { exact: target.exact });
      case 'placeholder':
        return this.page.getByPlaceholder(target.value, { exact: target.exact });
      case 'text':
        return this.page.getByText(target.value, { exact: target.exact });
      case 'testId':
        return this.page.getByTestId(target.value);
      case 'css':
        return this.page.locator(target.value);
    }
  }
}
