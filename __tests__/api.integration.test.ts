/** @jest-environment node */

const app = require('../server');

describe('API integration', () => {
  let server;
  let baseUrl;

  beforeAll((done) => {
    server = app.listen(0, () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      done();
    });
  });

  afterAll((done) => {
    server.close(done);
  });

  const requestJson = async (path, options = {}) => {
    const { headers, ...restOptions } = options;
    const res = await fetch(`${baseUrl}${path}`, {
      ...restOptions,
      headers: { 'Content-Type': 'application/json', ...(headers || {}) },
    });
    const payload = await res.json().catch(() => ({}));
    return { status: res.status, body: payload };
  };

  test('history isolates members, resumes prompts and rejects stale updates', async () => {
    const path = '/chat/history';
    const member = async suffix => {
      const body = JSON.stringify({ username: 'history_' + suffix + Date.now(), password: 'Password1!' });
      await requestJson('/register', { method: 'POST', body });
      const login = await requestJson('/login', { method: 'POST', body });
      return { Authorization: 'Bearer ' + login.body.token };
    };
    const headers = await member('a');
    const other = await member('b');
    const post = (url, data, auth = headers) => requestJson(url, {
      method: 'POST', headers: auth, body: JSON.stringify(data),
    });
    expect((await requestJson(path)).status).toBe(401);
    const demo = await post('/demo-login', {});
    expect((await requestJson(path, { headers: { Authorization: 'Bearer ' + demo.body.token } })).status).toBe(403);
    const turn = { question: '今天好累', reply: '想放鬆嗎？', dialogue: { pending: 'relax' } };
    expect((await post(path, { question: '還沒回覆' })).status).toBe(400);
    const created = await post(path, { ...turn, owner: 'secret', userId: 1, debug: 'secret' });
    expect(created.status).toBe(201);
    const url = path + '/' + created.body.id;
    expect((await requestJson(path, { headers })).body).toEqual([created.body]);
    expect((await requestJson(path, { headers: other })).body).toEqual([]);
    expect((await requestJson(url, { headers: other })).status).toBe(404);
    expect((await post(url, { ...turn, version: 1 }, other)).status).toBe(404);
    expect((await requestJson(url, { method: 'DELETE', headers: other })).status).toBe(404);
    const restored = (await requestJson(url, { headers })).body;
    expect(JSON.stringify(restored)).not.toContain('secret');
    expect(restored.title).toBe(turn.question);
    const continued = await post('/chat/rag', { message: '好啊', dialogue: restored.dialogue });
    expect(continued.body.shoppingContext.preferences).toContain('輕鬆休閒');
    const next = { question: '好啊', reply: continued.body.reply, context: continued.body.shoppingContext, version: 1 };
    expect((await post(url, next)).body.version).toBe(2);
    expect((await post(url, next)).status).toBe(409);
    expect((await post(url, { ...next, replace: true, version: 2, reply: '換一款' })).body.version).toBe(3);
    const updated = (await requestJson(url, { headers })).body;
    expect(updated.turns).toHaveLength(2);
    expect(updated.turns[1].reply).toBe('換一款');
    expect(updated.context).toEqual(next.context);
    expect((await requestJson(url, { method: 'DELETE', headers })).status).toBe(204);
    expect((await requestJson(url, { headers })).status).toBe(404);
    expect((await post(url, next)).status).toBe(404);
  });

  test('SSE preserves final reply and blocks replay of shopping actions', async () => {
    const ask = async (body, path = '/chat/rag/stream') => {
      const res = await fetch(baseUrl + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(body),
      });
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      const text = await res.text();
      expect(text).toMatch(/^event: done\ndata: /);
      return JSON.parse(text.split('data: ')[1]);
    };
    const body = { message: '推薦一款遊戲' };
    const normal = await requestJson('/chat/rag', { method: 'POST', body: JSON.stringify(body) });
    expect(await ask(body, '/chat/rag')).toEqual(normal.body);
    const replay = await ask({ message: '第一款加入購物車', regenerate: true, shoppingContext: normal.body.shoppingContext });
    expect(replay.mode).toBe('clarification');
    expect(replay.agentPlan).toBeUndefined();
  });

  test('casual conversation varies and never confirms a purchase', async () => {
    const ask = async (message, lastReply) => (await requestJson('/chat/rag', {
      method: 'POST', body: JSON.stringify({ message, dialogue: { lastReply } }),
    })).body;
    const first = await ask('嗨');
    expect(first).toMatchObject({ mode: 'small-talk', sources: [], grounded: false });
    expect((await ask('嗨！', first.reply)).reply).not.toBe(first.reply);
    for (const message of ['謝謝', '你是誰', '拜拜', '算了', '好啊']) {
      expect(await ask(message)).toMatchObject({ mode: 'small-talk', sources: [] });
    }
    expect((await ask('嗨，如何退款？')).mode).not.toBe('small-talk');
  });

  test('short answers resolve the latest question and respect budget', async () => {
    let last = {};
    const ask = async message => {
      last = (await requestJson('/chat/rag', { method: 'POST', body: JSON.stringify({
        message, dialogue: { pending: last.pending }, shoppingContext: last.shoppingContext,
      }) })).body;
      return last;
    };
    expect((await ask('最近不知道玩什麼')).choices).toEqual(['輕鬆休閒', '挑戰操作', '沉浸劇情']);
    expect((await ask('挑戰操作')).sources.length).toBeGreaterThan(0);
    expect((await ask('太難了')).pending).toBe('easy');
    const easy = await ask('好啊');
    expect(easy.sources.length).toBeGreaterThan(0);
    expect(easy.shoppingContext.preferences).toContain('難度可調');
    await ask('先不要');
    expect((await ask('今天好累')).pending).toBe('relax');
    expect((await ask('好啊')).sources.length).toBeGreaterThan(0);
    expect((await ask('太貴了')).pending).toBe('budget');
    const cheaper = await ask('$20');
    expect(cheaper.shoppingContext.preferences).toContain('輕鬆休閒');
    expect(cheaper.sources.length).toBeGreaterThan(0);
    expect(cheaper.sources.every(s => Number(s.price.slice(1)) <= 20)).toBe(true);
  });

  test('assistant memory is opt-in, private, applied to recommendations and removable', async () => {
    const path = '/assistant-memory';
    expect((await requestJson(path)).status).toBe(401);
    const register = async suffix => {
      const body = JSON.stringify({ username: 'mem_' + suffix + Date.now(), password: 'Password1!' });
      await requestJson('/register', { method: 'POST', body });
      const login = await requestJson('/login', { method: 'POST', body });
      return { Authorization: 'Bearer ' + login.body.token };
    };
    const headers = await register('a');
    const other = await register('b');
    const save = value => requestJson(path, { headers, method: 'PUT', body: JSON.stringify(value) });
    const ask = async () => (await requestJson('/chat/rag', {
      headers, method: 'POST', body: JSON.stringify({ message: '推薦一款遊戲' }),
    })).body;
    const suggest = async () => (await requestJson('/chat/rag', {
      headers, method: 'POST', body: JSON.stringify({ message: '我平常喜歡開放世界，不喜歡恐怖遊戲，預算大概 30 美元。' }),
    })).body.memorySuggestion;
    const proposal = await suggest();
    expect(proposal).toEqual({ preference: '開放世界、不要恐怖', budget: 30 });
    expect((await requestJson(path, { headers })).body).toBeNull();
    expect((await save(proposal)).status).toBe(200);
    expect(await suggest()).toBeUndefined();
    expect((await save({ preference: '任意文字', budget: 1 })).status).toBe(400);
    expect((await save({ preference: '', budget: -1 })).status).toBe(400);
    const memory = { preference: '', budget: 1 };
    expect((await save(memory)).status).toBe(200);
    expect((await requestJson(path, { headers })).body).toEqual(memory);
    expect((await requestJson(path, { headers: other })).body).toBeNull();
    const result = await ask();
    expect(result.reply).toContain('預算 $1');
    expect(result.sources).toHaveLength(0);
    expect((await save({ preference: 'RPG', budget: 100 })).status).toBe(200);
    expect((await ask()).shoppingContext.preferences).toContain('RPG');
    expect((await requestJson(path, { headers, method: 'DELETE' })).status).toBe(204);
    expect((await requestJson(path, { headers })).body).toBeNull();
    expect((await ask()).reply).not.toContain('已套用你的偏好');
  });

  test('recommendation quality: feedback is private, changes ranking and can be undone', async () => {
    const path = '/recommendation-feedback';
    expect((await requestJson(path)).status).toBe(401);
    const member = async (suffix) => {
      const body = JSON.stringify({ username: 'pref_' + suffix + Date.now(), password: 'Password1!' });
      await requestJson('/register', { method: 'POST', body });
      const login = await requestJson('/login', { method: 'POST', body });
      return { Authorization: 'Bearer ' + login.body.token };
    };
    const headers = await member('one');
    const another = await member('two');
    const ask = async (auth = headers) => (await requestJson('/chat/rag', {
      method: 'POST', headers: auth, body: JSON.stringify({ message: '推薦一款遊戲' }),
    })).body.sources.map(source => source.gameId);
    const initial = await ask();
    const id = initial[1];
    expect(id).toBeTruthy();
    const set = choice => requestJson(path + '/' + id, {
      method: 'PUT', headers, body: JSON.stringify({ choice }),
    });
    expect((await set('invalid')).status).toBe(400);
    expect((await set('like')).status).toBe(200);
    expect((await ask())[0]).toBe(id);
    await set('less');
    expect((await ask())[0]).not.toBe(id);
    await set('hide');
    expect((await ask())).not.toContain(id);
    expect((await requestJson(path, { headers })).body).toEqual({ [id]: 'hide' });
    expect((await requestJson(path, { headers: another })).body).toEqual({});
    expect(await ask(another)).toEqual(initial);
    await set(null);
    expect(await ask()).toEqual(initial);
  });

  test('recommendation quality: budget and exclusions override likes and survive follow-ups', async () => {
    const body = JSON.stringify({ username: 'quality_' + Date.now(), password: 'Password1!' });
    await requestJson('/register', { method: 'POST', body });
    const login = await requestJson('/login', { method: 'POST', body });
    const headers = { Authorization: 'Bearer ' + login.body.token };
    const rate = async (id, choice) => {
      const result = await requestJson('/recommendation-feedback/' + id, {
        method: 'PUT', headers, body: JSON.stringify({ choice }),
      });
      expect(result.status).toBe(200);
    };
    const ask = async (message, shoppingContext = undefined) => {
      const result = await requestJson('/chat/rag', {
        method: 'POST', headers, body: JSON.stringify({ message, shoppingContext }),
      });
      expect(result.status).toBe(200);
      return result.body;
    };

    // Cyberpunk's cheapest edition in the test catalog costs $59.99.
    await rate(1, 'like');
    const initial = await ask('根據我的遊戲庫推薦 30 美元以下的遊戲');
    expect(initial.sources).toHaveLength(2);
    expect(initial.shoppingContext.gameIds).not.toContain(1);
    const hidden = initial.sources[0].gameId;
    await rate(hidden, 'hide');
    const refined = await ask('預算改成 25 美元', initial.shoppingContext);
    expect(refined.shoppingContext.budget).toBe(25);
    expect(refined.sources.length).toBeGreaterThan(0);
    expect(refined.shoppingContext.gameIds).toEqual(refined.sources.map(source => source.gameId));
    expect(refined.shoppingContext.gameIds).not.toContain(hidden);
    for (const source of refined.sources) {
      expect(Number(source.price.slice(1))).toBeLessThanOrEqual(25);
    }
    const empty = await ask('根據我的遊戲庫推薦 0.01 美元以下的遊戲');
    expect(empty.sources).toEqual([]);
    expect(empty.grounded).toBe(false);
    expect(empty.shoppingContext).toBeUndefined();
  });

  test('demo-login issues a non-admin token that can access member profile', async () => {
    const demoLoginRes = await requestJson('/demo-login', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    expect(demoLoginRes.status).toBe(200);
    expect(demoLoginRes.body.token).toBeTruthy();
    expect(demoLoginRes.body.user).toMatchObject({
      username: 'demo_user',
      role: 'user',
    });

    const profileRes = await requestJson('/profile', {
      method: 'GET',
      headers: { Authorization: `Bearer ${demoLoginRes.body.token}` },
    });
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.username).toBe('demo_user');

    const adminRes = await requestJson('/admin/dashboard', {
      method: 'GET',
      headers: { Authorization: `Bearer ${demoLoginRes.body.token}` },
    });
    expect(adminRes.status).toBe(403);
  });

  test('cart bundles validate all items before modifying the cart', async () => {
    const body = JSON.stringify({ username: 'plan_' + Date.now(), password: 'Password1!' });
    await requestJson('/register', { method: 'POST', body });
    const login = await requestJson('/login', { method: 'POST', body });
    const headers = { Authorization: 'Bearer ' + login.body.token };
    const items = [
      { id: 2, variantId: 'standard', cost: 4999 },
      { id: 4, variantId: 'standard', cost: 2999 },
    ];
    const add = (budget, entries = items) => requestJson('/cart/bundle', {
      method: 'POST', headers, body: JSON.stringify({ budget, items: entries }),
    });
    expect((await add(7997)).status).toBe(400);
    expect((await add(7998, [items[0], { ...items[1], cost: 1 }])).status).toBe(409);
    expect((await requestJson('/cart', { headers })).body).toEqual([]);
    expect((await add(7998)).status).toBe(201);
    expect((await add(7998)).status).toBe(409);
    expect((await requestJson('/cart', { headers })).body.map(i => i.quantity)).toEqual([1, 1]);
  });

  test('forgot-password + confirm-reset-password can reset and login with new password', async () => {
    const username = `reset_user_${Date.now()}`;
    const oldPassword = 'Password1!';
    const newPassword = 'NewPass123!';

    const registerRes = await requestJson('/register', {
      method: 'POST',
      body: JSON.stringify({ username, password: oldPassword }),
    });
    expect(registerRes.status).toBe(201);

    const forgotRes = await requestJson('/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ username }),
    });
    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.resetToken).toBeTruthy();

    const confirmRes = await requestJson('/confirm-reset-password', {
      method: 'POST',
      body: JSON.stringify({ resetToken: forgotRes.body.resetToken, newPassword }),
    });
    expect(confirmRes.status).toBe(200);

    const loginOldPasswordRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password: oldPassword }),
    });
    expect(loginOldPasswordRes.status).toBe(401);

    const loginNewPasswordRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password: newPassword }),
    });
    expect(loginNewPasswordRes.status).toBe(200);
    expect(loginNewPasswordRes.body.token).toBeTruthy();
  });

  test('orders detail endpoint returns current user order and blocks other users', async () => {
    const userA = `order_a_${Date.now()}`;
    const userB = `order_b_${Date.now()}`;
    const password = 'Password1!';

    await requestJson('/register', {
      method: 'POST',
      body: JSON.stringify({ username: userA, password }),
    });
    await requestJson('/register', {
      method: 'POST',
      body: JSON.stringify({ username: userB, password }),
    });

    const loginA = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username: userA, password }),
    });
    const loginB = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username: userB, password }),
    });
    const tokenA = loginA.body.token;
    const tokenB = loginB.body.token;

    const gamesRes = await requestJson('/games', { method: 'GET' });
    expect(gamesRes.status).toBe(200);
    expect(Array.isArray(gamesRes.body)).toBe(true);
    expect(gamesRes.body.length).toBeGreaterThan(0);

    const firstGameId = gamesRes.body[0].id;

    const addToCartRes = await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ id: firstGameId }),
    });
    expect(addToCartRes.status).toBe(201);

    const checkoutRes = await requestJson('/checkout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({}),
    });
    expect(checkoutRes.status).toBe(200);
    expect(checkoutRes.body.order?.id).toBeTruthy();
    const orderId = checkoutRes.body.order.id;

    const ownOrderRes = await requestJson(`/orders/${orderId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(ownOrderRes.status).toBe(200);
    expect(ownOrderRes.body.id).toBe(orderId);

    const otherUserOrderRes = await requestJson(`/orders/${orderId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(otherUserOrderRes.status).toBe(404);
  });

  test('variant inventory blocks over-purchase in cart', async () => {
    const username = `stock_user_${Date.now()}`;
    const password = 'Password1!';

    await requestJson('/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const loginRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const token = loginRes.body.token;

    const gamesRes = await requestJson('/games', { method: 'GET' });
    const gameWithVariants = gamesRes.body.find(
      (game) => Array.isArray(game.variants) && game.variants.length > 0
    );
    expect(gameWithVariants).toBeTruthy();

    const variant = gameWithVariants.variants[0];
    const stock = variant.stock;
    expect(stock).toBeGreaterThan(0);

    const addRes = await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: gameWithVariants.id, variantId: variant.id }),
    });
    expect(addRes.status).toBe(201);

    const overflowRes = await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: gameWithVariants.id, variantId: variant.id }),
    });
    expect(overflowRes.status).toBe(409);
  });

  test('digital games require removing a version before switching editions', async () => {
    const username = `variant_cart_${Date.now()}`;
    const password = 'Password1!';

    await requestJson('/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const loginRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const token = loginRes.body.token;

    const gamesRes = await requestJson('/games', { method: 'GET' });
    const game = gamesRes.body.find((item) => Array.isArray(item.variants) && item.variants.length >= 2);
    expect(game).toBeTruthy();
    const [firstVariant, secondVariant] = game.variants;

    await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: game.id, variantId: firstVariant.id }),
    });
    const duplicate = await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: game.id, variantId: secondVariant.id }),
    });
    expect(duplicate.status).toBe(409);

    const updateSecond = await requestJson(`/cart/${game.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ quantity: 3, variantId: firstVariant.id }),
    });
    expect(updateSecond.status).toBe(409);

    const deleteFirst = await requestJson(`/cart/${game.id}?variantId=${encodeURIComponent(firstVariant.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(deleteFirst.status).toBe(200);
    expect(deleteFirst.body.cart.some((item) => item.variantId === firstVariant.id)).toBe(false);
    const replacement = await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: game.id, variantId: secondVariant.id }),
    });
    expect(replacement.status).toBe(201);
  });
  test('order lifecycle supports failure, retry, payment and refund with timeline', async () => {
    const username = `life_user_${Date.now()}`;
    const password = 'Password1!';

    await requestJson('/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const loginRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const token = loginRes.body.token;

    const gamesRes = await requestJson('/games', { method: 'GET' });
    const game = gamesRes.body.find((item) => item.variants?.length > 0);
    expect(game).toBeTruthy();
    const variant = game.variants[0];
    const initialStock = variant.stock;

    const addRes = await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: game.id, variantId: variant.id }),
    });
    expect(addRes.status).toBe(201);

    const checkoutRes = await requestJson('/checkout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({}),
    });
    expect(checkoutRes.status).toBe(200);
    const orderId = checkoutRes.body.order.id;
    expect(checkoutRes.body.order.status).toBe('pending');
    expect(Array.isArray(checkoutRes.body.order.statusHistory)).toBe(true);
    expect(checkoutRes.body.order.items[0].variantId).toBe(variant.id);
    expect(checkoutRes.body.order.total).toBe(Number(variant.price.replace('$', '')));
    const buyAgain = () => requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: game.id, variantId: variant.id }),
    });
    expect((await buyAgain()).status).toBe(409);
    const recommend = (authenticated = true) => requestJson('/chat/rag', {
      method: 'POST',
      headers: authenticated ? { Authorization: `Bearer ${token}` } : {},
      body: JSON.stringify({
        message: '根據我的遊戲庫推薦下一款遊戲',
        clientProfile: { wishlistIds: [game.id], recentlyViewedIds: [game.id] },
      }),
    });
    expect((await recommend()).body.reply).toContain('遊戲庫還是空的');

    const gameAfterCheckout = (await requestJson('/games', { method: 'GET' })).body.find(
      (item) => item.id === game.id
    );
    const stockAfterCheckout = gameAfterCheckout.variants.find((v) => v.id === variant.id).stock;
    expect(stockAfterCheckout).toBe(initialStock - 1);

    const failPayRes = await requestJson('/pay', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId, simulateFailure: true }),
    });
    expect(failPayRes.status).toBe(400);
    expect(failPayRes.body.order.status).toBe('payment_failed');

    const retryRes = await requestJson(`/orders/${orderId}/retry-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({}),
    });
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.order.status).toBe('pending');

    const payRes = await requestJson('/pay', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId }),
    });
    expect(payRes.status).toBe(200);
    expect(payRes.body.order.status).toBe('paid');
    expect((await buyAgain()).status).toBe(409);
    const picks = (await recommend()).body;
    expect(picks.mode).toBe('personalized-recommendation');
    expect(picks.reply).toContain('略過');
    expect(picks.sources.length).toBeGreaterThan(0);
    expect(picks.sources.map(source => source.gameId)).not.toContain(game.id);
    expect((await recommend(false)).body.reply).toContain('登入後');

    const refundRes = await requestJson(`/orders/${orderId}/refund`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({}),
    });
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.order.status).toBe('refunded');
    expect((await buyAgain()).status).toBe(201);
    const afterRefund = (await recommend()).body;
    expect(afterRefund.reply).toContain('遊戲庫還是空的');
    expect(afterRefund.sources.map(source => source.gameId)).toContain(game.id);

    const detailRes = await requestJson(`/orders/${orderId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(detailRes.status).toBe(200);
    const statusSequence = detailRes.body.statusHistory.map((event) => event.status);
    expect(statusSequence).toEqual(['pending', 'payment_failed', 'pending', 'paid', 'refunded']);

    const gameAfterRefund = (await requestJson('/games', { method: 'GET' })).body.find(
      (item) => item.id === game.id
    );
    const stockAfterRefund = gameAfterRefund.variants.find((v) => v.id === variant.id).stock;
    expect(stockAfterRefund).toBe(initialStock);
  });

  test('admin can inspect payment audit events after demo quick pay', async () => {
    const username = `payment_audit_${Date.now()}`;
    const password = 'Password1!';

    await requestJson('/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const userLoginRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    expect(userLoginRes.status).toBe(200);
    const userToken = userLoginRes.body.token;

    const gamesRes = await requestJson('/games', { method: 'GET' });
    const game = gamesRes.body.find((item) => item.isActive !== false && item.variants?.some((variant) => variant.stock > 0));
    const variant = game.variants.find((item) => item.stock > 0);

    const addRes = await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ id: game.id, variantId: variant.id }),
    });
    expect(addRes.status).toBe(201);

    const checkoutRes = await requestJson('/checkout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({}),
    });
    expect(checkoutRes.status).toBe(200);
    const orderId = checkoutRes.body.order.id;

    const payRes = await requestJson('/pay', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ orderId }),
    });
    expect(payRes.status).toBe(200);

    const forbiddenRes = await requestJson('/admin/payment-audits', {
      method: 'GET',
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(forbiddenRes.status).toBe(403);

    const adminLoginRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'admin', password: 'admin' }),
    });
    expect(adminLoginRes.status).toBe(200);

    const auditRes = await requestJson('/admin/payment-audits?limit=10', {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminLoginRes.body.token}` },
    });
    expect(auditRes.status).toBe(200);
    expect(Array.isArray(auditRes.body.events)).toBe(true);
    expect(auditRes.body.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          provider: 'demo',
          source: 'demo-quick-pay',
          orderId,
          status: 'succeeded',
          reason: 'demo-paid',
        }),
      ])
    );
  });

  test('rag endpoint rejects empty message', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: '' }),
    });

    expect(ragRes.status).toBe(400);
    expect(ragRes.body.error).toBeTruthy();
  });

  test('rag endpoint grounds product questions with catalog sources', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: '推薦便宜的遊戲' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.mode).toBe('product-recommendation');
    expect(typeof ragRes.body.reply).toBe('string');
    expect(ragRes.body.reply.length).toBeGreaterThan(0);
    expect(ragRes.body.reply).toContain('最低');
    expect(Array.isArray(ragRes.body.sources)).toBe(true);
    expect(ragRes.body.sources.some((source) => source.type === 'catalog')).toBe(true);
  });

  test('rag endpoint compares products for decision questions', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: 'My budget is $30 and I want an RPG. Which game should I choose?' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.mode).toBe('product-decision');
    expect(ragRes.body.reply).toContain('首選');
    expect(ragRes.body.reply).toContain('$30.00');
    expect(ragRes.body.sources.some((source) => source.type === 'catalog')).toBe(true);
    expect(ragRes.body.sources[0]).toEqual(
      expect.objectContaining({
        gameId: expect.any(Number),
        price: expect.stringMatching(/^\$\d+\.\d{2}$/),
        href: expect.stringMatching(/^\/game\/\d+$/),
        reason: expect.any(String),
      })
    );
    expect(ragRes.body.sources[0].price).not.toBe('$0.00');
  });

  test('rag endpoint supports natural language product search', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: '我想找 1000 元以下、可以放鬆玩的遊戲，不要恐怖' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.mode).toBe('product-search');
    expect(ragRes.body.sources.some((source) => source.type === 'catalog')).toBe(true);
    expect(ragRes.body.sources[0]).toEqual(
      expect.objectContaining({
        gameId: expect.any(Number),
        price: expect.stringMatching(/^\$\d+\.\d{2}$/),
        href: expect.stringMatching(/^\/game\/\d+$/),
        reason: expect.any(String),
      })
    );
    expect(ragRes.body.sources[0].price).not.toBe('$0.00');
  });

  test('rag endpoint returns a shopping agent plan for assistant tasks', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: '幫我找 30 美元以下的 RPG，並加入比較' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.mode).toBe('shopping-agent');
    expect(Array.isArray(ragRes.body.agentPlan?.steps)).toBe(true);
    expect(ragRes.body.agentPlan.steps.some((step) => step.id === 'open-compare')).toBe(true);
    expect(ragRes.body.agentPlan.nextHref).toMatch(/^\/compare\?ids=/);
    expect(ragRes.body.sources.some((source) => source.type === 'catalog')).toBe(true);
  });

  test('shopping agent can add the top pick to a signed-in cart before checkout', async () => {
    const username = `agent_cart_${Date.now()}`;
    const password = 'Password1!';

    await requestJson('/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const loginRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const token = loginRes.body.token;

    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message: 'assistant recommend an RPG under $30 and checkout' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.mode).toBe('personalized-shopping-agent');
    expect(ragRes.body.agentPlan.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'add-cart',
          status: 'done',
          href: '/cart',
        }),
        expect.objectContaining({
          id: 'checkout-prep',
          status: 'suggested',
          href: '/cart',
        }),
      ])
    );
    expect(ragRes.body.agentPlan.nextHref).toBe('/cart');
    expect(ragRes.body.reply).toContain('不會自動替你建立訂單');

    const cartRes = await requestJson('/cart', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(cartRes.status).toBe(200);
    expect(cartRes.body.length).toBeGreaterThan(0);
    expect(cartRes.body[0]).toEqual(
      expect.objectContaining({
        id: expect.any(Number),
        quantity: expect.any(Number),
      })
    );
  });

  test('rag endpoint uses client preference memory for anonymous recommendations', async () => {
    const gamesRes = await requestJson('/games');
    const targetGame = gamesRes.body.find((game) => game?.id && game?.name) || gamesRes.body[0];

    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({
        message: 'recommend a game',
        clientProfile: {
          recentlyViewedIds: [targetGame.id],
          recentlyViewedNames: [targetGame.name],
          wishlistIds: [targetGame.id],
          cartIds: [targetGame.id],
          interactedGameIds: [targetGame.id],
          topKeywords: String(targetGame.description || targetGame.name).split(/\s+/).slice(0, 2),
          averagePrice: Number(String(targetGame.price || '$0').replace('$', '')) || 0,
          checkoutCreatedCount: 1,
        },
      }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.mode).toBe('personalized-recommendation');
    expect(ragRes.body.reply).toContain('願望清單');
    expect(ragRes.body.reply).toContain('購物車');
    expect(ragRes.body.sources.some((source) => source.type === 'catalog')).toBe(true);
  });

  test('rag endpoint returns structured product comparison for named games', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: 'Elden Ring vs The Witcher 3 哪個適合我？' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.mode).toBe('product-comparison');
    expect(ragRes.body.reply).toContain('我會先選');
    expect(Array.isArray(ragRes.body.comparison)).toBe(true);
    expect(ragRes.body.comparison).toHaveLength(2);
    expect(ragRes.body.comparison.map((row) => row.name)).toEqual(
      expect.arrayContaining(['Elden Ring', 'The Witcher 3'])
    );
    expect(ragRes.body.comparison[0]).toEqual(
      expect.objectContaining({
        gameId: expect.any(Number),
        price: expect.stringMatching(/^\$\d+\.\d{2}$/),
        stock: expect.any(Number),
        fit: expect.any(String),
        tradeoff: expect.any(String),
        href: expect.stringMatching(/^\/game\/\d+$/),
      })
    );
    expect(ragRes.body.comparison.map((row) => row.price)).not.toContain('$0.00');
  });

  test('rag endpoint asks users to log in before reviewing cart', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: '幫我檢查購物車適不適合結帳' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(false);
    expect(ragRes.body.mode).toBe('cart-auth-required');
    expect(ragRes.body.reply).toContain('登入');
    expect(ragRes.body.sources).toEqual([]);
  });

  test('rag endpoint reviews signed-in user cart before checkout', async () => {
    const loginRes = await requestJson('/demo-login', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.token;

    const gamesRes = await requestJson('/games', { method: 'GET' });
    const game = gamesRes.body.find((item) => item.isActive !== false && item.variants?.some((variant) => variant.stock > 0));
    const variant = game.variants.find((item) => item.stock > 0);

    const addRes = await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: game.id, variantId: variant.id }),
    });
    expect(addRes.status).toBe(201);

    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message: '幫我檢查購物車適不適合結帳' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.mode).toBe('cart-review');
    expect(ragRes.body.reply).toContain('購物車');
    expect(ragRes.body.cartReview).toEqual(
      expect.objectContaining({
        total: expect.stringMatching(/^\$\d+\.\d{2}$/),
        itemCount: expect.any(Number),
        verdict: expect.any(String),
        nextStep: expect.any(String),
      })
    );
    expect(ragRes.body.cartReview.items[0]).toEqual(
      expect.objectContaining({
        gameId: game.id,
        name: game.name,
        quantity: expect.any(Number),
        lineTotal: expect.stringMatching(/^\$\d+\.\d{2}$/),
        advice: expect.any(String),
        href: `/game/${game.id}`,
      })
    );
    expect(ragRes.body.sources.some((source) => source.type === 'catalog')).toBe(true);
  });

  test('rag endpoint personalizes recommendations for signed-in users', async () => {
    const loginRes = await requestJson('/demo-login', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.token;

    const gamesRes = await requestJson('/games', { method: 'GET' });
    const game = gamesRes.body.find((item) => item.isActive !== false);

    const wishlistRes = await requestJson('/wishlist', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: game.id }),
    });
    expect(wishlistRes.status).toBe(200);

    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message: '適合我的推薦' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.mode).toBe('personalized-recommendation');
    expect(ragRes.body.reply).toContain('願望清單');
    expect(ragRes.body.reply).toContain(game.name);
    expect(ragRes.body.sources.some((source) => source.type === 'catalog')).toBe(true);
  });

  test('rag endpoint grounds refund and payment questions with service sources', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: '可以退款嗎？付款失敗怎麼辦？' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(typeof ragRes.body.reply).toBe('string');
    expect(ragRes.body.reply.length).toBeGreaterThan(0);
    expect(Array.isArray(ragRes.body.sources)).toBe(true);
    expect(ragRes.body.sources.some((source) => ['faq', 'policy'].includes(source.type))).toBe(true);
  });

  test('rag endpoint returns retriever debug details when requested locally', async () => {
    const ragRes = await requestJson('/chat/rag?debug=1', {
      method: 'POST',
      body: JSON.stringify({ message: '可以退款嗎？' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.debug).toBeTruthy();
    expect(ragRes.body.debug.retriever).toBe('local-hybrid');
    expect(ragRes.body.debug.query).toBe('可以退款嗎？');
    expect(Array.isArray(ragRes.body.debug.matches)).toBe(true);
    expect(ragRes.body.debug.matches.length).toBeGreaterThan(0);
    expect(ragRes.body.debug.matches[0].scoreBreakdown).toEqual(
      expect.objectContaining({
        exact: expect.any(Number),
        title: expect.any(Number),
        content: expect.any(Number),
        tags: expect.any(Number),
        intent: expect.any(Number),
      })
    );
  });

  test('admin can inspect AI usage without changing chat response shape', async () => {
    const userRes = await requestJson('/demo-login', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    expect(userRes.status).toBe(200);
    const userToken = userRes.body.token;

    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ message: 'recommend a game' }),
    });
    expect(ragRes.status).toBe(200);
    expect(ragRes.body).not.toHaveProperty('usageLog');
    expect(ragRes.body.mode).toBeTruthy();

    const forbiddenRes = await requestJson('/admin/ai-usage', {
      method: 'GET',
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(forbiddenRes.status).toBe(403);

    const adminLoginRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'admin', password: 'admin' }),
    });
    expect(adminLoginRes.status).toBe(200);

    const usageRes = await requestJson('/admin/ai-usage?limit=5', {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminLoginRes.body.token}` },
    });
    expect(usageRes.status).toBe(200);
    expect(usageRes.body.summary).toEqual(
      expect.objectContaining({
        total: expect.any(Number),
        grounded: expect.any(Number),
        fallback: expect.any(Number),
        groundedRate: expect.any(Number),
        fallbackRate: expect.any(Number),
        averageDurationMs: expect.any(Number),
        agentRuns: expect.any(Number),
        agentActionCount: expect.any(Number),
        byMode: expect.any(Object),
        byProvider: expect.any(Object),
      })
    );
    expect(usageRes.body.summary.total).toBeGreaterThan(0);
    expect(usageRes.body.summary.groundedRate).toBeGreaterThanOrEqual(0);
    expect(usageRes.body.summary.groundedRate).toBeLessThanOrEqual(1);
    expect(usageRes.body.summary.fallbackRate).toBeGreaterThanOrEqual(0);
    expect(usageRes.body.summary.fallbackRate).toBeLessThanOrEqual(1);
    expect(Array.isArray(usageRes.body.events)).toBe(true);
    expect(usageRes.body.events[0]).toEqual(
      expect.objectContaining({
        mode: ragRes.body.mode,
        grounded: ragRes.body.grounded,
        sourceCount: ragRes.body.sources.length,
        agentActionCount: expect.any(Number),
        messagePreview: 'recommend a game',
      })
    );
  });

  test('rag endpoint keeps unrelated questions inside support scope', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: '請解釋量子力學' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(false);
    expect(ragRes.body.mode).toBe('out-of-scope');
    expect(ragRes.body.reply).toContain('商城');
    expect(ragRes.body.sources).toEqual([]);
  });

  test('uses game guides to rank beginner choices and explain the selected title', async () => {
    const ask = async (message, shoppingContext = undefined) => (await requestJson('/chat/rag', {
      method: 'POST', body: JSON.stringify({ message, shoppingContext }),
    })).body;
    const initial = await ask('推薦 30 美元以下的 RPG');
    const picks = await ask('有適合新手的嗎？', initial.shoppingContext);
    expect(picks.sources[0].title).toBe('The Witcher 3');
    expect(picks.reply).toContain('法印');
    const detail = await ask('第一款能多人玩嗎？', picks.shoppingContext);
    expect(detail.reply).toContain('遊玩模式：單人');
    expect(detail.reply).toContain('建議每次預留');
  });

  test('refines budget and preferences, compares visible games and clears stale selections', async () => {
    let shoppingContext;
    const ask = async (message) => {
      const res = await requestJson('/chat/rag', {
        method: 'POST', body: JSON.stringify({ message, shoppingContext }),
      });
      expect(res.status).toBe(200);
      shoppingContext = res.body.shoppingContext;
      return res.body;
    };
    await ask('我想找 50 美元以下的遊戲');
    await ask('不要恐怖的');
    expect(shoppingContext.budget).toBe(50);
    await ask('預算改成 30 美元');
    const choices = await ask('有適合新手的嗎？');
    expect(shoppingContext.preferences).toEqual(expect.arrayContaining(['新手', '不要恐怖']));
    expect(shoppingContext.budget).toBe(30);
    expect(choices.sources).toHaveLength(2);
    expect(shoppingContext.gameIds).not.toContain(7);
    for (const price of shoppingContext.prices) expect(Number(price.slice(1))).toBeLessThanOrEqual(30);
    const compared = await ask('幫我比較這兩款');
    expect(compared.mode).toBe('product-comparison');
    expect(compared.comparison.map(row => row.gameId).sort()).toEqual(choices.sources.map(s => s.gameId).sort());
    expect((await ask('第二款多少錢？')).sources[0].gameId).toBe(compared.comparison[1].gameId);
    expect((await ask('預算改成 1 美元')).sources).toEqual([]);
    expect((await ask('幫我加入購物車')).mode).toBe('clarification');
    await ask('預算改成 30 美元');
    expect((await ask('改成恐怖遊戲')).sources.map(s => s.gameId)).toEqual([7]);
    expect((await ask('幫我比較這兩款')).mode).toBe('clarification');
  });

  test('shopping follow-ups keep catalog order and add only the selected game', async () => {
    const username = 'conversation_' + Date.now();
    const body = JSON.stringify({ username, password: 'Password1!' });
    await requestJson('/register', { method: 'POST', body });
    const login = await requestJson('/login', { method: 'POST', body });
    const headers = { Authorization: 'Bearer ' + login.body.token };
    const ask = async (message, shoppingContext = undefined, auth = headers) => {
      const response = await requestJson('/chat/rag', {
        method: 'POST', headers: auth, body: JSON.stringify({ message, shoppingContext }),
      });
      expect(response.status).toBe(200);
      return response.body;
    };
    const start = await ask('推薦 30 美元以下的 RPG');
    const context = start.shoppingContext;
    expect(context.budget).toBe(30);
    expect(context.gameIds).toEqual(start.sources.map(source => source.gameId));
    expect(context.gameIds).toHaveLength(2);
    const cheaper = await ask('有沒有更便宜的？', context);
    const ceiling = Math.max(...start.sources.map(source => Number(source.price.slice(1))));
    expect(cheaper.sources.length).toBeGreaterThan(0);
    for (const source of cheaper.sources) {
      expect(Number(source.price.slice(1))).toBeLessThan(ceiling);
      expect([4, 5, 6]).toContain(source.gameId);
    }
    const detail = await ask('第二款適合新手嗎？', context);
    expect(detail.reply).toContain(start.sources[1].title);
    expect(detail.shoppingContext.focusedId).toBe(context.gameIds[1]);
    expect((await ask('怎麼付款？', context)).shoppingContext).toBeUndefined();
    for (const value of [undefined, context, { ...context, gameIds: [99999] }, { gameIds: 'invalid' }]) {
      expect((await ask('幫我加入購物車', value)).mode).toBe('clarification');
    }
    expect((await ask('第三款加入購物車', context)).mode).toBe('clarification');
    expect((await ask('不要幫我加入購物車', context)).mode).toBe('clarification');
    const stale = { ...detail.shoppingContext, prices: ['$1.00', '$1.00'] };
    expect((await ask('幫我加入購物車', stale)).reply).toContain('價格有變動');
    expect((await ask('幫我加入購物車', detail.shoppingContext, {})).reply).toContain('登入');
    expect((await requestJson('/cart', { headers })).body).toEqual([]);
    const added = await ask('幫我加入購物車', detail.shoppingContext);
    expect(added.agentPlan.steps[0].status).toBe('done');
    expect((await requestJson('/cart', { headers })).body).toEqual([
      expect.objectContaining({ id: context.gameIds[1], quantity: 1 }),
    ]);
  });

  test('rag endpoint asks users to log in before checking personal orders', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: '我的訂單狀態' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(false);
    expect(ragRes.body.mode).toBe('order-auth-required');
    expect(ragRes.body.reply).toContain('登入');
    expect(ragRes.body.sources).toEqual([]);
  });

  test('rag endpoint summarizes personal order status for signed-in users', async () => {
    const loginRes = await requestJson('/demo-login', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.token;

    const gamesRes = await requestJson('/games', { method: 'GET' });
    const game = gamesRes.body.find((item) => item.isActive !== false && item.variants?.some((variant) => variant.stock > 0));
    const variant = game.variants.find((item) => item.stock > 0);

    const addRes = await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: game.id, variantId: variant.id }),
    });
    expect(addRes.status).toBe(201);

    const checkoutRes = await requestJson('/checkout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({}),
    });
    expect(checkoutRes.status).toBe(200);

    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message: '我的訂單狀態' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.mode).toBe('order-status');
    expect(ragRes.body.reply).toContain('待付款');
    expect(ragRes.body.reply).toContain(checkoutRes.body.order.id.slice(-6));
    expect(ragRes.body.sources.some((source) => source.type === 'order')).toBe(true);
  });

  test('rag endpoint asks users to log in before order aftercare', async () => {
    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      body: JSON.stringify({ message: '這筆訂單接下來怎麼辦？' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(false);
    expect(ragRes.body.mode).toBe('order-auth-required');
    expect(ragRes.body.reply).toContain('登入');
    expect(ragRes.body.sources).toEqual([]);
  });

  test('rag endpoint gives aftercare next step for signed-in order', async () => {
    const loginRes = await requestJson('/demo-login', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.token;

    const gamesRes = await requestJson('/games', { method: 'GET' });
    const game = gamesRes.body.find((item) => item.isActive !== false && item.variants?.some((variant) => variant.stock > 0));
    const variant = game.variants.find((item) => item.stock > 0);

    const addRes = await requestJson('/cart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: game.id, variantId: variant.id }),
    });
    expect(addRes.status).toBe(201);

    const checkoutRes = await requestJson('/checkout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({}),
    });
    expect(checkoutRes.status).toBe(200);

    const ragRes = await requestJson('/chat/rag', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message: '這筆訂單接下來怎麼辦？' }),
    });

    expect(ragRes.status).toBe(200);
    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.mode).toBe('order-care');
    expect(ragRes.body.reply).toContain(checkoutRes.body.order.id.slice(-6));
    expect(ragRes.body.orderCare).toEqual(
      expect.objectContaining({
        orderId: checkoutRes.body.order.id,
        shortId: checkoutRes.body.order.id.slice(-6),
        status: '待付款',
        total: expect.stringMatching(/^\$\d+\.\d{2}$/),
        items: expect.any(String),
        primaryAction: '前往付款',
        nextStep: expect.any(String),
        canRequestRefund: false,
        href: `/orders/${checkoutRes.body.order.id}`,
      })
    );
    expect(ragRes.body.sources.some((source) => source.type === 'order')).toBe(true);
  });

  test('admin routes enforce permission and allow basic game update for admin', async () => {
    const username = `normal_user_${Date.now()}`;
    const password = 'Password1!';

    const registerRes = await requestJson('/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    expect(registerRes.status).toBe(201);

    const userLoginRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    expect(userLoginRes.status).toBe(200);
    const userToken = userLoginRes.body.token;

    const forbiddenRes = await requestJson('/admin/games', {
      method: 'GET',
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(forbiddenRes.status).toBe(403);

    const adminLoginRes = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'admin', password: 'admin' }),
    });
    expect(adminLoginRes.status).toBe(200);
    const adminToken = adminLoginRes.body.token;

    const addGameRes = await requestJson('/games', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: `admin_game_${Date.now()}`,
        price: '29.99',
        description: 'for admin update test',
        image: '/vercel.svg',
      }),
    });
    expect(addGameRes.status).toBe(201);
    const gameId = addGameRes.body.game.id;

    const patchRes = await requestJson(`/admin/games/${gameId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'admin_game_updated',
        description: 'updated description',
        image: '/new-image.jpg',
        price: '39.99',
      }),
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.game.name).toBe('admin_game_updated');
    expect(String(patchRes.body.game.price)).toContain('39.99');

    const ensureVariantRes = await requestJson(`/admin/games/${gameId}/ensure-variant`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({}),
    });
    expect(ensureVariantRes.status).toBe(200);
    expect(Array.isArray(ensureVariantRes.body.game.variants)).toBe(true);
    expect(ensureVariantRes.body.game.variants.length).toBeGreaterThan(0);
  });
});
