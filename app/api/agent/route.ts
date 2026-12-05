import { filterProducts } from '../../products';
import { ollamaStoreTools, parseOllamaStoreSearch } from '../../../src/ollama-store';

export const runtime = 'nodejs';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractToolArguments(payload: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  if (!isRecord(payload) || !Array.isArray(payload.choices) || !isRecord(payload.choices[0])) {
    return { ok: false, error: 'Ollama returned an invalid response.' };
  }
  const message = payload.choices[0].message;
  if (!isRecord(message) || !Array.isArray(message.tool_calls) || !isRecord(message.tool_calls[0])) {
    return { ok: false, error: 'Ollama did not return a product-search tool call.' };
  }
  const toolCall = message.tool_calls[0];
  if (!isRecord(toolCall.function) || toolCall.function.name !== 'search_products' ||
      typeof toolCall.function.arguments !== 'string') {
    return { ok: false, error: 'Ollama returned an invalid product-search tool call.' };
  }
  try {
    const value: unknown = JSON.parse(toolCall.function.arguments);
    return { ok: true, value };
  } catch {
    return { ok: false, error: 'Ollama returned invalid JSON for the product search.' };
  }
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  if (!isRecord(body) || typeof body.goal !== 'string' || !body.goal.trim()) {
    return Response.json({ error: 'Enter a non-empty product goal.' }, { status: 400 });
  }
  if (body.goal.length > 500) {
    return Response.json({ error: 'Keep the goal under 500 characters.' }, { status: 400 });
  }

  const baseUrl = (process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434/v1').replace(/\/+$/, '');
  const model = process.env.OLLAMA_MODEL ?? 'qwen2.5:3b';
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ollama',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'system',
            content: 'Extract the exact product name and requested stock condition from the user goal. Use Any only when no stock condition was requested. Use the supplied tool.'
          },
          { role: 'user', content: body.goal }
        ],
        tools: ollamaStoreTools,
        tool_choice: 'required',
        temperature: 0,
        max_tokens: 192
      }),
      signal: AbortSignal.timeout(45_000)
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown connection error.';
    return Response.json(
      { error: `Could not reach Ollama at ${baseUrl}: ${detail}` },
      { status: 503 }
    );
  }

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    return Response.json(
      { error: `Ollama request failed (${response.status}): ${detail}` },
      { status: 502 }
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return Response.json({ error: 'Ollama returned invalid JSON.' }, { status: 502 });
  }

  const toolArguments = extractToolArguments(payload);
  if (!toolArguments.ok) {
    return Response.json({ error: toolArguments.error }, { status: 502 });
  }
  const parsed = parseOllamaStoreSearch(toolArguments.value);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 502 });
  }

  const { query, expectedStock } = parsed.search;
  const matches = filterProducts(query);
  if (expectedStock === 'No products') {
    if (matches.length === 0) {
      return Response.json({ query, summary: `Verified no products match "${query}".` });
    }
    return Response.json(
      { error: `The search matched ${matches.length} product(s), not an empty result.` },
      { status: 422 }
    );
  }

  const exactMatch = matches.find((product) => product.name.toLowerCase() === query.toLowerCase());
  const product = exactMatch ?? (matches.length === 1 ? matches[0] : undefined);
  if (!product) {
    return Response.json(
      { error: `Could not identify one product for "${query}". Try using its exact name.` },
      { status: 422 }
    );
  }
  if (expectedStock !== 'Any' && product.stock !== expectedStock) {
    return Response.json(
      { error: `Found "${product.name}", but its status is "${product.stock}", not "${expectedStock}".` },
      { status: 422 }
    );
  }

  const summary = expectedStock === 'Any'
    ? `Found "${product.name}": ${product.stock}.`
    : `Verified "${product.name}" is ${product.stock.toLowerCase()}.`;
  return Response.json({ query, summary });
}
