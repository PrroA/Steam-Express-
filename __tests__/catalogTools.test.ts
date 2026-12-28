import { allowedTools, parseSelection, selectCatalogTool } from '../backend/catalogTools';

const query = '推薦一款適合我的遊戲';
const call = (args: unknown, name = 'recommend_games') => ({ function: { name, arguments: args } });

test('accepts native and JSON arguments only when the exact request is preserved', () => {
  for (const args of [{ query }, JSON.stringify({ query })]) {
    expect(parseSelection([call(args)], ['recommend_games'], query)).toBe('recommend_games');
  }
  for (const calls of [
    [], [call({ query }), call({ query })], [call({ query }, 'refund')],
    [call({ query }, 'search_games')], [call({ query, userId: 3 })],
    [call({ query: '改成其他商品' })], [call('{')], [call(null)],
  ]) expect(parseSelection(calls, ['recommend_games'], query)).toBeUndefined();
});

test('protected workflows and unrelated single-title prompts are not tools', () => {
  for (const intent of ['order-status', 'order-care', 'cart-review', 'shopping-agent'] as const) {
    expect(allowedTools(intent, query, 0)).toEqual([]);
  }
  expect(allowedTools('service', 'Elden Ring 如何退款', 1)).toEqual([]);
  expect(allowedTools('recommendation', '推薦類似 Elden Ring 的遊戲', 1)).toEqual([]);
  expect(allowedTools('comparison', '比較兩款', 2)).toEqual(['compare_games']);
  expect(allowedTools('search', '想找 25 美元以下的遊戲', 0)).toEqual(['search_games']);
});

test('OpenAI receives only read-only tools and failures fall back', async () => {
  const previous = process.env.CATALOG_TOOL_PROVIDER;
  const create = jest.fn().mockResolvedValueOnce({
    choices: [{ message: { tool_calls: [call(JSON.stringify({ query }))] } }],
  }).mockRejectedValueOnce(new Error('offline'));
  const client = { chat: { completions: { create } } } as unknown as Parameters<typeof selectCatalogTool>[3];
  try {
    process.env.CATALOG_TOOL_PROVIDER = 'openai';
    expect(await selectCatalogTool('recommendation', query, 0, client)).toEqual({
      name: 'recommend_games', provider: 'openai',
    });
    expect(create.mock.calls[0][0].tools.map(t => t.function.name)).toEqual(['search_games', 'recommend_games']);
    expect(await selectCatalogTool('recommendation', query, 0, client)).toBeUndefined();
    process.env.CATALOG_TOOL_PROVIDER = 'off';
    expect(await selectCatalogTool('recommendation', query, 0, client)).toBeUndefined();
    expect(create).toHaveBeenCalledTimes(2);
  } finally {
    if (previous === undefined) delete process.env.CATALOG_TOOL_PROVIDER;
    else process.env.CATALOG_TOOL_PROVIDER = previous;
  }
});
