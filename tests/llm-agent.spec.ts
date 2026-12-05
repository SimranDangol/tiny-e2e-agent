import { expect, test, type Page } from '@playwright/test';
import { clearReplayCache, LlmBrowserAgent } from '../src/llm-agent';
import { PlaywrightEngine } from '../src/playwright-engine';

function createLlmBrowserAgent(page: Page): LlmBrowserAgent {
  return new LlmBrowserAgent(new PlaywrightEngine(page));
}

type MockTool = {
  name: string;
  arguments: Record<string, unknown>;
};

function mockOpenAi(
  steps: MockTool[],
  baseUrl = (process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/+$/, ''),
  batchToolCalls = false
): typeof fetch {
  let index = 0;
  return async (input, init) => {
    expect(String(input)).toBe(`${baseUrl}/chat/completions`);
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-key');
    const requestBody: {
      tool_choice?: string;
      tools?: Array<{ function?: { name?: string } }>;
    } = JSON.parse(String(init?.body));
    expect(requestBody.tool_choice).toBe('required');
    const toolNames = requestBody.tools?.map((tool) => tool.function?.name) ?? [];
    expect(toolNames.some((name) => name === 'act' || name === 'fill')).toBe(true);
    expect(toolNames).not.toContain('search_products');
    const currentStep = steps[index];
    const responseSteps: MockTool[] = batchToolCalls
      ? steps
      : currentStep ? [currentStep] : [];
    if (responseSteps.length === 0) {
      throw new Error('Unexpected extra model call.');
    }
    index += batchToolCalls ? steps.length : 1;
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: null,
          tool_calls: responseSteps.map((step, callIndex) => ({
            id: `tool-${index}-${callIndex}`,
            type: 'function',
            function: {
              name: step.name,
              arguments: JSON.stringify(step.arguments)
            }
          }))
        }
      }]
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
}

function searchPlan(searchValue: string, expectedText: string): MockTool[] {
  return [
    { name: 'inspect_page', arguments: {} },
    {
      name: 'act',
      arguments: {
        type: 'fill',
        target: { by: 'label', value: 'Search products' },
        value: searchValue
      }
    },
    {
      name: 'assert',
      arguments: {
        type: 'text',
        target: { by: 'text', value: expectedText },
        value: expectedText
      }
    },
    {
      name: 'finish',
      arguments: { status: 'completed', summary: `Verified: ${expectedText}` }
    }
  ];
}

function localSearchPlan(searchValue: string, expectedText: string): MockTool[] {
  return [
    {
      name: 'fill',
      arguments: {
        by: 'placeholder',
        target: 'Search products...',
        value: searchValue
      }
    },
    {
      name: 'verify_text',
      arguments: {
        by: 'text',
        target: expectedText,
        value: expectedText
      }
    },
    { name: 'finish', arguments: { status: 'completed', summary: `Verified: ${expectedText}` } }
  ];
}

test.beforeEach(() => {
  clearReplayCache();
});

test('completes and verifies an in-stock product search using model tool calls', async ({ page }) => {
  await page.setContent(`
    <label for="search">Search products</label>
    <input id="search" />
    <p>Canvas Daypack - In stock</p>
  `);

  const result = await createLlmBrowserAgent(page).runGoal(
    'Search for Canvas Daypack and confirm it is in stock.',
    { apiKey: 'test-key', fetcher: mockOpenAi(searchPlan('Canvas Daypack', 'Canvas Daypack - In stock')) }
  );

  expect(result).toMatchObject({
    status: 'completed',
    modelCalls: 4,
    toolCalls: 4,
    replayed: false
  });
  await expect(page.getByLabel('Search products')).toHaveValue('Canvas Daypack');
});

test('completes and verifies an empty search result using model tool calls', async ({ page }) => {
  await page.setContent(`
    <label for="search">Search products</label>
    <input id="search" />
    <p>No products match your search.</p>
  `);

  const result = await createLlmBrowserAgent(page).runGoal(
    'Search for a missing product and confirm the empty state.',
    { apiKey: 'test-key', fetcher: mockOpenAi(searchPlan('not-a-product', 'No products match your search.')) }
  );

  expect(result.status).toBe('completed');
  await expect(page.getByLabel('Search products')).toHaveValue('not-a-product');
});

test('returns malformed action arguments to the model for correction', async ({ page }) => {
  await page.setContent(`
    <label for="search">Search products</label>
    <input id="search" />
    <p>Canvas Daypack - In stock</p>
  `);

  const result = await createLlmBrowserAgent(page).runGoal(
    'Search for Canvas Daypack and confirm it is in stock.',
    {
      apiKey: 'test-key',
      fetcher: mockOpenAi([
        { name: 'inspect_page', arguments: {} },
        {
          name: 'act',
          arguments: {
            type: 'fill',
            target: { by: 'label', value: 'Search products' }
          }
        },
        {
          name: 'act',
          arguments: {
            type: 'fill',
            target: { by: 'label', value: 'Search products' },
            value: 'Canvas Daypack'
          }
        },
        {
          name: 'assert',
          arguments: {
            type: 'text',
            target: { by: 'text', value: 'Canvas Daypack - In stock' },
            value: 'Canvas Daypack - In stock'
          }
        },
        { name: 'finish', arguments: { status: 'completed', summary: 'Verified in stock.' } }
      ])
    }
  );

  expect(result).toMatchObject({ status: 'completed', toolCalls: 5 });
  await expect(page.getByLabel('Search products')).toHaveValue('Canvas Daypack');
});

test('resolves a mistaken label target to its exact placeholder', async ({ page }) => {
  await page.setContent(`
    <input placeholder="Search products..." />
    <p>Canvas Daypack - In stock</p>
  `);

  const result = await createLlmBrowserAgent(page).runGoal(
    'Search for Canvas Daypack and confirm it is in stock.',
    {
      apiKey: 'test-key',
      fetcher: mockOpenAi([
        { name: 'inspect_page', arguments: {} },
        {
          name: 'act',
          arguments: {
            type: 'fill',
            target: { by: 'label', value: 'Search products...' },
            value: 'Canvas Daypack'
          }
        },
        {
          name: 'assert',
          arguments: {
            type: 'text',
            target: { by: 'text', value: 'Canvas Daypack - In stock' },
            value: 'Canvas Daypack - In stock'
          }
        },
        { name: 'finish', arguments: { status: 'completed', summary: 'Verified in stock.' } }
      ])
    }
  );

  expect(result.status).toBe('completed');
  await expect(page.getByPlaceholder('Search products...')).toHaveValue('Canvas Daypack');
});

test('uses generic browser tools with a local Ollama endpoint', async ({ page }) => {
  await page.setContent(`
    <label for="search">Search products</label>
    <input id="search" type="search" placeholder="Search products..." />
    <p>Canvas Daypack - In stock</p>
  `);
  const localBaseUrl = 'http://localhost:11434/v1';

  const result = await createLlmBrowserAgent(page).runGoal(
    'Find Canvas Daypack and verify it is in stock.',
    {
      apiKey: 'test-key',
      baseUrl: localBaseUrl,
      model: 'qwen2.5:3b',
      fetcher: mockOpenAi(localSearchPlan('Canvas Daypack', 'Canvas Daypack - In stock'), localBaseUrl)
    }
  );

  expect(result).toMatchObject({
    status: 'completed',
    modelCalls: 3,
    toolCalls: 3,
    replayed: false
  });
  await expect(page.getByLabel('Search products')).toHaveValue('Canvas Daypack');
});

test('generic local Ollama tools verify an empty search result', async ({ page }) => {
  await page.goto('/');
  const localBaseUrl = 'http://127.0.0.1:11434/v1';

  const result = await createLlmBrowserAgent(page).runGoal(
    'Search for a missing product and confirm no products match.',
    {
      apiKey: 'test-key',
      baseUrl: localBaseUrl,
      fetcher: mockOpenAi(localSearchPlan('not-a-product', 'No products match your search.'), localBaseUrl)
    }
  );

  expect(result.status).toBe('completed');
  await expect(page.getByRole('searchbox')).toHaveValue('not-a-product');
});

test('accepts explicit nested locator targets from a local model', async ({ page }) => {
  await page.setContent(`
    <input placeholder="Search products..." />
    <p>Canvas Daypack - In stock</p>
  `);
  const localBaseUrl = 'http://localhost:11434/v1';
  const result = await createLlmBrowserAgent(page).runGoal(
    'Search for Canvas Daypack and verify it is in stock.',
    {
      apiKey: 'test-key',
      baseUrl: localBaseUrl,
      fetcher: mockOpenAi([
        {
          name: 'fill',
          arguments: {
            target: { by: 'placeholder', value: 'Search products...' },
            text: 'Canvas Daypack'
          }
        },
        {
          name: 'verify_text',
          arguments: {
            target: { by: 'text', value: 'Canvas Daypack - In stock' },
            expectedText: 'Canvas Daypack - In stock'
          }
        },
        { name: 'finish', arguments: { status: 'completed', summary: 'Verified in stock.' } }
      ], localBaseUrl)
    }
  );
  expect(result.status).toBe('completed');
  await expect(page.getByPlaceholder('Search products...')).toHaveValue('Canvas Daypack');
});

test('blocks unverified completion and does not cache it', async ({ page }) => {
  await page.setContent('<p>Page is ready</p>');
  const agent = createLlmBrowserAgent(page);

  await expect(agent.runGoal('Verify the page is ready.', {
    apiKey: 'test-key',
    fetcher: mockOpenAi([
      { name: 'finish', arguments: { status: 'completed', summary: 'Done' } }
    ])
  })).rejects.toThrow('before a successful assertion');

  await expect(agent.runGoal('Verify the page is ready.', {
    apiKey: '',
    fetcher: mockOpenAi([])
  })).rejects.toThrow('OPENAI_API_KEY is required');
});

test('replays a verified low-risk plan only when the initial page state matches', async ({ page }) => {
  const markup = `
    <label for="search">Search products</label>
    <input id="search" type="search" />
    <p>Field Notebook - In stock</p>
  `;
  const goal = 'Search for Field Notebook and verify it is in stock.';
  await page.setContent(markup);

  const first = await createLlmBrowserAgent(page).runGoal(goal, {
    apiKey: 'test-key',
    fetcher: mockOpenAi(searchPlan('Field Notebook', 'Field Notebook - In stock'))
  });
  expect(first.replayed).toBe(false);

  await page.setContent(markup);
  const replay = await createLlmBrowserAgent(page).runGoal(goal, {
    apiKey: '',
    fetcher: mockOpenAi([])
  });
  expect(replay).toMatchObject({
    status: 'completed',
    summary: 'Verified: Field Notebook - In stock',
    modelCalls: 0,
    replayed: true
  });
  await expect(page.getByLabel('Search products')).toHaveValue('Field Notebook');
});

test('uses the model again when the initial page no longer matches a cached plan', async ({ page }) => {
  const markup = `
    <label for="search">Search products</label>
    <input id="search" type="search" />
    <p>Field Notebook - In stock</p>
  `;
  const goal = 'Search for Field Notebook and verify it is in stock.';
  await page.setContent(markup);
  const agent = createLlmBrowserAgent(page);

  await agent.runGoal(goal, {
    apiKey: 'test-key',
    fetcher: mockOpenAi(searchPlan('Field Notebook', 'Field Notebook - In stock'))
  });

  await page.setContent(`${markup}<p>Page version changed</p>`);
  const result = await agent.runGoal(goal, {
    apiKey: 'test-key',
    fetcher: mockOpenAi(searchPlan('Field Notebook', 'Field Notebook - In stock'))
  });
  expect(result).toMatchObject({ modelCalls: 4, replayed: false });
});

test('does not replay a fill on an ordinary text field', async ({ page }) => {
  const markup = `
    <label for="message">Message</label>
    <textarea id="message"></textarea>
    <p>Saved</p>
  `;
  const goal = 'Enter a message and verify the saved status.';
  await page.setContent(markup);
  const first = await createLlmBrowserAgent(page).runGoal(goal, {
    apiKey: 'test-key',
    fetcher: mockOpenAi([
      {
        name: 'act',
        arguments: {
          type: 'fill',
          target: { by: 'label', value: 'Message' },
          value: 'Hello'
        }
      },
      {
        name: 'assert',
        arguments: {
          type: 'text',
          target: { by: 'text', value: 'Saved' },
          value: 'Saved'
        }
      },
      { name: 'finish', arguments: { status: 'completed', summary: 'Saved status verified.' } }
    ])
  });
  expect(first.replayed).toBe(false);

  await page.setContent(markup);
  await expect(createLlmBrowserAgent(page).runGoal(goal, {
    apiKey: '',
    fetcher: mockOpenAi([])
  })).rejects.toThrow('OPENAI_API_KEY is required');
});

test('expires cached plans after their time-to-live', async ({ page }) => {
  const markup = `
    <label for="search">Search products</label>
    <input id="search" type="search" />
    <p>Field Notebook - In stock</p>
  `;
  const goal = 'Search for Field Notebook and verify it is in stock.';
  const originalNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    await page.setContent(markup);
    await createLlmBrowserAgent(page).runGoal(goal, {
      apiKey: 'test-key',
      fetcher: mockOpenAi(searchPlan('Field Notebook', 'Field Notebook - In stock'))
    });

    now += 11 * 60 * 1000;
    await page.setContent(markup);
    const result = await createLlmBrowserAgent(page).runGoal(goal, {
      apiKey: 'test-key',
      fetcher: mockOpenAi(searchPlan('Field Notebook', 'Field Notebook - In stock'))
    });
    expect(result).toMatchObject({ replayed: false, modelCalls: 4 });
  } finally {
    Date.now = originalNow;
  }
});

test('includes model and provider in cache identity', async ({ page }) => {
  const markup = `
    <label for="search">Search products</label>
    <input id="search" type="search" placeholder="Search products..." />
    <p>Field Notebook - In stock</p>
  `;
  const goal = 'Search for Field Notebook and verify it is in stock.';
  await page.setContent(markup);
  await createLlmBrowserAgent(page).runGoal(goal, {
    apiKey: 'test-key',
    model: 'model-a',
    fetcher: mockOpenAi(searchPlan('Field Notebook', 'Field Notebook - In stock'))
  });

  await page.setContent(markup);
  const differentModel = await createLlmBrowserAgent(page).runGoal(goal, {
    apiKey: 'test-key',
    model: 'model-b',
    fetcher: mockOpenAi(searchPlan('Field Notebook', 'Field Notebook - In stock'))
  });
  expect(differentModel.replayed).toBe(false);

  await page.setContent(markup);
  const differentProvider = await createLlmBrowserAgent(page).runGoal(goal, {
    apiKey: 'test-key',
    baseUrl: 'http://localhost:11434/v1',
    model: 'model-a',
    fetcher: mockOpenAi(localSearchPlan('Field Notebook', 'Field Notebook - In stock'), 'http://localhost:11434/v1')
  });
  expect(differentProvider.replayed).toBe(false);
});

test('evicts the least-recently-used plan when the replay cache reaches its limit', async ({ page }) => {
  test.setTimeout(180_000);
  const markup = `
    <label for="search">Search products</label>
    <input id="search" type="search" />
    <p>Field Notebook - In stock</p>
  `;
  const enginePlan: MockTool[] = [
    {
      name: 'act',
      arguments: {
        type: 'fill',
        target: { by: 'label', value: 'Search products' },
        value: 'Field Notebook'
      }
    },
    {
      name: 'assert',
      arguments: {
        type: 'text',
        target: { by: 'text', value: 'Field Notebook - In stock' },
        value: 'Field Notebook - In stock'
      }
    },
    { name: 'finish', arguments: { status: 'completed', summary: 'Field Notebook verified.' } }
  ];

  for (let index = 0; index <= 100; index += 1) {
    await page.setContent(markup);
    await createLlmBrowserAgent(page).runGoal(`Verify product search plan ${index}.`, {
      apiKey: 'test-key',
      fetcher: mockOpenAi(enginePlan, undefined, true)
    });
  }

  await page.setContent(markup);
  const newest = await createLlmBrowserAgent(page).runGoal('Verify product search plan 100.', {
    apiKey: '',
    fetcher: mockOpenAi([])
  });
  expect(newest.replayed).toBe(true);

  await page.setContent(markup);
  await expect(createLlmBrowserAgent(page).runGoal('Verify product search plan 0.', {
    apiKey: '',
    fetcher: mockOpenAi([])
  })).rejects.toThrow('OPENAI_API_KEY is required');
});

