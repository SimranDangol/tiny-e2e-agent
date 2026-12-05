export type ExpectedStock = 'In stock' | 'Out of stock' | 'No products' | 'Any';

export interface OllamaStoreSearch {
  query: string;
  expectedStock: ExpectedStock;
}

function isExpectedStock(value: string): value is ExpectedStock {
  return ['In stock', 'Out of stock', 'No products', 'Any'].includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const ollamaStoreTools = [
  {
    type: 'function',
    function: {
      name: 'search_products',
      description: 'Search the demo store for one exact product and verify its stock status. Use Any when the goal asks only to find the product.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Exact product name to search for.' },
          expected_stock: {
            type: 'string',
            enum: ['In stock', 'Out of stock', 'No products', 'Any'],
            description: 'Stock status required by the user goal, or Any if no status was requested.'
          }
        },
        required: ['query', 'expected_stock'],
        additionalProperties: false
      }
    }
  }
];

export function parseOllamaStoreSearch(value: unknown):
  | { ok: true; search: OllamaStoreSearch }
  | { ok: false; error: string } {
  if (!isRecord(value)) {
    return { ok: false, error: 'Search arguments must be an object.' };
  }
  if (typeof value.query !== 'string' || !value.query.trim() ||
      typeof value.expected_stock !== 'string' ||
      !isExpectedStock(value.expected_stock)) {
    return {
      ok: false,
      error: 'Provide a product query and expected_stock of In stock, Out of stock, No products, or Any.'
    };
  }
  return {
    ok: true,
    search: {
      query: value.query.trim(),
      expectedStock: value.expected_stock
    }
  };
}
