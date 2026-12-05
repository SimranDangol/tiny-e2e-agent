export type AccessibleRole =
  | 'alert'
  | 'button'
  | 'checkbox'
  | 'combobox'
  | 'dialog'
  | 'heading'
  | 'img'
  | 'link'
  | 'listitem'
  | 'option'
  | 'radio'
  | 'searchbox'
  | 'status'
  | 'tab'
  | 'textbox';

export type Target =
  | {
      by: 'role';
      role: AccessibleRole;
      name?: string;
      exact?: boolean;
    }
  | {
      by: 'label' | 'placeholder' | 'text' | 'testId' | 'css';
      value: string;
      exact?: boolean;
    };

export type Action =
  | { type: 'click'; target: Target }
  | { type: 'fill'; target: Target; value: string }
  | { type: 'press'; target: Target; key: string }
  | { type: 'check' | 'uncheck'; target: Target }
  | { type: 'selectOption'; target: Target; value: string };

export type Assertion =
  | { type: 'visible' | 'hidden'; target: Target }
  | { type: 'text'; target: Target; value: string | RegExp }
  | { type: 'count'; target: Target; value: number }
  | { type: 'url'; value: string | RegExp };

export type Extraction = 'text' | 'value' | { attribute: string };

export interface PageControl {
  tag: string;
  role: string;
  label: string;
  placeholder: string;
  name: string;
  text: string;
  testId: string;
}

export interface PageSnapshot {
  url: string;
  title: string;
  text: string;
  controls: PageControl[];
}

export interface PageFingerprint {
  fingerprint: string;
  cacheable: boolean;
}

export interface BrowserEngine {
  readonly name: string;
  goto(url: string): Promise<void>;
  snapshot(): Promise<PageSnapshot>;
  fingerprint(): Promise<PageFingerprint>;
  act(action: Action): Promise<void>;
  assert(assertion: Assertion): Promise<void>;
  waitFor(target: Target, state?: 'attached' | 'detached' | 'visible' | 'hidden', timeout?: number): Promise<void>;
  extract(target: Target, extraction?: Extraction): Promise<string | null>;
  canReplay(action: Action): Promise<boolean>;
}

export class TargetResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TargetResolutionError';
  }
}

export class BrowserAssertionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrowserAssertionError';
  }
}

export class BrowserAgent {
  constructor(private readonly engine: BrowserEngine) {}

  goto(url: string): Promise<void> {
    return this.engine.goto(url);
  }

  snapshot(): Promise<PageSnapshot> {
    return this.engine.snapshot();
  }

  fingerprint(): Promise<PageFingerprint> {
    return this.engine.fingerprint();
  }

  act(action: Action): Promise<void> {
    return this.engine.act(action);
  }

  assert(assertion: Assertion): Promise<void> {
    return this.engine.assert(assertion);
  }

  waitFor(
    target: Target,
    state: 'attached' | 'detached' | 'visible' | 'hidden' = 'visible',
    timeout?: number
  ): Promise<void> {
    return this.engine.waitFor(target, state, timeout);
  }

  extract(target: Target, extraction: Extraction = 'text'): Promise<string | null> {
    return this.engine.extract(target, extraction);
  }

  canReplay(action: Action): Promise<boolean> {
    return this.engine.canReplay(action);
  }
}
