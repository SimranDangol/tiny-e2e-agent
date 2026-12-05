import { expect, test, type Page } from '@playwright/test';
import { LlmBrowserAgent } from '../src/llm-agent';
import { PlaywrightEngine } from '../src/playwright-engine';

type EvaluationScenario = {
  name: string;
  goal: string;
  prepare(page: Page): Promise<void>;
  verify(page: Page): Promise<void>;
};

type EvaluationRun = {
  scenario: string;
  repeat: number;
  passed: boolean;
  elapsedMs: number;
  modelCalls: number;
  toolCalls: number;
  inputTokens: number | null;
  outputTokens: number | null;
  error?: string;
};

const scenarios: EvaluationScenario[] = [
  {
    name: 'in-stock-product-search',
    goal: 'Find Canvas Daypack using the product search and verify it is in stock.',
    prepare: async (page) => { await page.goto('/'); },
    verify: async (page) => {
      await expect(page.getByPlaceholder('Search products...')).toHaveValue('Canvas Daypack');
      await expect(page.locator('.product:visible')).toHaveCount(1);
      await expect(page.locator('.product:visible .stock')).toHaveText('In stock');
    }
  },
  {
    name: 'out-of-stock-product-search',
    goal: 'Find Insulated Bottle using the product search and verify it is out of stock.',
    prepare: async (page) => { await page.goto('/'); },
    verify: async (page) => {
      await expect(page.getByPlaceholder('Search products...')).toHaveValue('Insulated Bottle');
      await expect(page.locator('.product:visible')).toHaveCount(1);
      await expect(page.locator('.product:visible .stock')).toHaveText('Out of stock');
    }
  },
  {
    name: 'generic-profile-form',
    goal: 'Enter Alex as the name, save the profile, and verify the success message says Profile saved for Alex.',
    prepare: async (page) => {
      await page.setContent(`
        <form id="profile">
          <label for="name">Name</label>
          <input id="name" />
          <button type="submit">Save profile</button>
        </form>
        <p role="status" aria-live="polite"></p>
        <script>
          document.querySelector('#profile').addEventListener('submit', (event) => {
            event.preventDefault();
            document.querySelector('[role="status"]').textContent = 'Profile saved for Alex.';
          });
        </script>
      `);
    },
    verify: async (page) => {
      await expect(page.getByLabel('Name')).toHaveValue('Alex');
      await expect(page.getByRole('status')).toHaveText('Profile saved for Alex.');
    }
  },
  {
    name: 'empty-search-result',
    goal: 'Search for the exact text product-not-in-catalog and verify the page shows its empty-results message.',
    prepare: async (page) => { await page.goto('/'); },
    verify: async (page) => {
      await expect(page.getByPlaceholder('Search products...')).toHaveValue('product-not-in-catalog');
      await expect(page.locator('#empty-state')).toHaveText('No products match your search.');
    }
  }
];

test('evaluation metrics calculate pass rate, percentiles, usage, and cost', () => {
  const summary = summarizeRuns([
    {
      scenario: 'one',
      repeat: 1,
      passed: true,
      elapsedMs: 100,
      modelCalls: 2,
      toolCalls: 3,
      inputTokens: 100,
      outputTokens: 50
    },
    {
      scenario: 'two',
      repeat: 1,
      passed: false,
      elapsedMs: 500,
      modelCalls: 1,
      toolCalls: 1,
      inputTokens: 200,
      outputTokens: 25
    },
    {
      scenario: 'three',
      repeat: 1,
      passed: true,
      elapsedMs: 300,
      modelCalls: 1,
      toolCalls: 2,
      inputTokens: 50,
      outputTokens: 25
    }
  ], 2, 4);

  expect(summary).toMatchObject({
    passed: 2,
    total: 3,
    passRate: 2 / 3,
    p50ElapsedMs: 300,
    p95ElapsedMs: 500,
    modelCalls: 4,
    toolCalls: 6,
    inputTokens: 350,
    outputTokens: 100,
    estimatedCostUsd: 0.0011
  });
});

test('live browser evaluation suite', async ({ page }) => {
  test.skip(
    process.env.RUN_LLM_EVALS !== '1' || !process.env.OPENAI_API_KEY,
    'Set RUN_LLM_EVALS=1 and configure OPENAI_API_KEY; Ollama accepts a local placeholder key.'
  );

  const selectedScenarios = readSelectedScenarios();
  const repeats = readIntegerSetting('EVAL_REPEATS', 1, 5);
  test.setTimeout(selectedScenarios.length * repeats * 180_000);
  const minimumPassRate = readPassRate();
  const inputPrice = readOptionalPrice('EVAL_INPUT_COST_PER_1M');
  const outputPrice = readOptionalPrice('EVAL_OUTPUT_COST_PER_1M');
  const runs: EvaluationRun[] = [];

  for (const scenario of selectedScenarios) {
    for (let repeat = 1; repeat <= repeats; repeat += 1) {
      const measurement = createMeasurement();
      const startedAt = performance.now();
      let run: EvaluationRun;
      try {
        await scenario.prepare(page);
        const result = await new LlmBrowserAgent(new PlaywrightEngine(page)).runGoal(scenario.goal, {
          maxModelCalls: 8,
          maxToolCalls: 16,
          maxTokens: 256,
          requestTimeoutMs: 90_000,
          fetcher: measurement.fetcher
        });
        await scenario.verify(page);
        run = {
          scenario: scenario.name,
          repeat,
          passed: result.status === 'completed',
          elapsedMs: Math.round(performance.now() - startedAt),
          modelCalls: measurement.modelCalls,
          toolCalls: measurement.toolCalls,
          inputTokens: measurement.inputTokens,
          outputTokens: measurement.outputTokens
        };
      } catch (error) {
        run = {
          scenario: scenario.name,
          repeat,
          passed: false,
          elapsedMs: Math.round(performance.now() - startedAt),
          modelCalls: measurement.modelCalls,
          toolCalls: measurement.toolCalls,
          inputTokens: measurement.inputTokens,
          outputTokens: measurement.outputTokens,
          error: error instanceof Error ? error.message.slice(0, 240) : 'Unknown evaluation failure.'
        };
      }
      runs.push(run);
      console.info(JSON.stringify({ event: 'browser_eval_run', ...run }));
    }
  }

  const summary = summarizeRuns(runs, inputPrice, outputPrice);
  console.info(JSON.stringify({
    event: 'browser_eval_summary',
    model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
    repeats,
    ...summary
  }));
  expect(summary.passRate).toBeGreaterThanOrEqual(minimumPassRate);
});

function createMeasurement(): {
  fetcher: typeof fetch;
  modelCalls: number;
  toolCalls: number;
  inputTokens: number | null;
  outputTokens: number | null;
} {
  const measurement = {
    modelCalls: 0,
    toolCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    usageResponses: 0
  };
  const fetcher: typeof fetch = async (input, init) => {
    measurement.modelCalls += 1;
    const response = await fetch(input, init);
    if (!response.ok) {
      return response;
    }
    const payload: unknown = await response.clone().json();
    if (isRecord(payload)) {
      if (Array.isArray(payload.choices) && isRecord(payload.choices[0])) {
        const message = payload.choices[0].message;
        if (isRecord(message) && Array.isArray(message.tool_calls)) {
          measurement.toolCalls += message.tool_calls.length;
        }
      }
      if (isRecord(payload.usage)) {
        const inputTokens = readTokenCount(payload.usage, ['prompt_tokens', 'input_tokens', 'prompt_eval_count']);
        const outputTokens = readTokenCount(payload.usage, ['completion_tokens', 'output_tokens', 'eval_count']);
        if (inputTokens !== undefined && outputTokens !== undefined) {
          measurement.inputTokens += inputTokens;
          measurement.outputTokens += outputTokens;
          measurement.usageResponses += 1;
        }
      }
    }
    return response;
  };

  return {
    fetcher,
    get modelCalls() { return measurement.modelCalls; },
    get toolCalls() { return measurement.toolCalls; },
    get inputTokens() { return measurement.usageResponses === measurement.modelCalls ? measurement.inputTokens : null; },
    get outputTokens() { return measurement.usageResponses === measurement.modelCalls ? measurement.outputTokens : null; }
  };
}

function summarizeRuns(
  runs: EvaluationRun[],
  inputPricePerMillion?: number,
  outputPricePerMillion?: number
): {
  passed: number;
  total: number;
  passRate: number;
  p50ElapsedMs: number;
  p95ElapsedMs: number;
  modelCalls: number;
  toolCalls: number;
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCostUsd: number | null;
} {
  const passed = runs.filter((run) => run.passed).length;
  const sortedElapsed = runs.map((run) => run.elapsedMs).sort((a, b) => a - b);
  const inputTokenRuns = runs.filter((run) => run.inputTokens !== null);
  const outputTokenRuns = runs.filter((run) => run.outputTokens !== null);
  const inputTokens = inputTokenRuns.length
    ? inputTokenRuns.reduce((total, run) => total + (run.inputTokens ?? 0), 0)
    : null;
  const outputTokens = outputTokenRuns.length
    ? outputTokenRuns.reduce((total, run) => total + (run.outputTokens ?? 0), 0)
    : null;
  const estimatedCostUsd = inputPricePerMillion !== undefined &&
      outputPricePerMillion !== undefined &&
      inputTokenRuns.length === runs.length &&
      outputTokenRuns.length === runs.length &&
      inputTokens !== null &&
      outputTokens !== null
    ? (inputTokens * inputPricePerMillion + outputTokens * outputPricePerMillion) / 1_000_000
    : null;

  return {
    passed,
    total: runs.length,
    passRate: runs.length ? passed / runs.length : 0,
    p50ElapsedMs: percentile(sortedElapsed, 0.5),
    p95ElapsedMs: percentile(sortedElapsed, 0.95),
    modelCalls: runs.reduce((total, run) => total + run.modelCalls, 0),
    toolCalls: runs.reduce((total, run) => total + run.toolCalls, 0),
    inputTokens,
    outputTokens,
    estimatedCostUsd
  };
}

function percentile(sortedValues: number[], fraction: number): number {
  if (sortedValues.length === 0) {
    return 0;
  }
  return sortedValues[Math.max(0, Math.ceil(sortedValues.length * fraction) - 1)];
}

function readIntegerSetting(name: string, defaultValue: number, max: number): number {
  const value = Number(process.env[name] ?? defaultValue);
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}.`);
  }
  return value;
}

function readSelectedScenarios(): EvaluationScenario[] {
  const rawSelection = process.env.EVAL_SCENARIOS;
  if (!rawSelection) {
    return scenarios;
  }
  const selectedNames = rawSelection.split(',').map((name) => name.trim()).filter(Boolean);
  const selected = scenarios.filter((scenario) => selectedNames.includes(scenario.name));
  if (selected.length === 0 || selected.length !== new Set(selectedNames).size) {
    throw new Error(`EVAL_SCENARIOS must contain known scenario names: ${scenarios.map((scenario) => scenario.name).join(', ')}.`);
  }
  return selected;
}

function readPassRate(): number {
  const value = Number(process.env.EVAL_MIN_PASS_RATE ?? 1);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error('EVAL_MIN_PASS_RATE must be a number from 0 to 1.');
  }
  return value;
}

function readOptionalPrice(name: string): number | undefined {
  const rawValue = process.env[name];
  if (rawValue === undefined) {
    return undefined;
  }
  const value = Number(rawValue);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a non-negative number.`);
  }
  return value;
}

function readTokenCount(record: Record<string, unknown>, names: string[]): number | undefined {
  for (const name of names) {
    const value = record[name];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
      return value;
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
