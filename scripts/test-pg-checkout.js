const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { checkoutPostgres, transitionPostgresOrder: transition } = require('../backend-build/prismaCheckout');
const { InventoryConflict } = require('../backend-build/inventory');
const express = require('express');
const { createPrismaUserRepository } = require('../backend-build/prismaUserRepository');
const { registerAuthRoutes } = require('../backend-build/routes/authRoutes');
const { registerChatRoutes } = require('../backend-build/routes/chatRoutes');
const { createAuthMiddleware } = require('../backend-build/middleware/auth');
const { registerPostgresOrders } = require('../backend-build/routes/postgresOrders');
const { registerStoreRoutes } = require('../backend-build/routes/storeRoutes');
const { createPrismaGameRepository } = require('../backend-build/prismaGameRepository');

async function testHttp(db, ids, gameId, stock) {
  process.env.NODE_ENV = 'test';
  delete process.env.SMTP_HOST;
  const secretKey = randomUUID();
  const members = createPrismaUserRepository(db, secretKey);
  const tokens = [];
  const app = express();
  app.use(express.json());
  const deps = {
    app, state: {}, secretKey, authenticate: members.authenticate,
    isAdmin: createAuthMiddleware(secretKey).isAdmin,
  };
  registerAuthRoutes(deps, members);
  registerStoreRoutes(deps, createPrismaGameRepository(db), members);
  registerPostgresOrders(deps, db);
  registerChatRoutes({ ...deps, openaiClient: null }, db);
  const server = app.listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  async function request(path, body, status = 200, member = 0, method = body ? 'POST' : 'GET') {
    const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
      method, headers: { 'content-type': 'application/json',
        ...(tokens[member] ? { authorization: 'Bearer ' + tokens[member] } : {}) },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status, path);
    return response.json();
  }
  try {
    await request('/profile', undefined, 401);
    const username = 'member_' + randomUUID();
    const email = username + '@example.invalid';
    const password = randomUUID();
    const account = { username, email, password };
    const registered = await request('/register', account, 201);
    ids.push(registered.user.id);
    await request('/register', { ...account, username: randomUUID(), email: email.toUpperCase() }, 400);
    await request('/register', { ...account, username: username.toUpperCase(), email: undefined }, 400);
    tokens[0] = (await request('/login', account)).token;
    const demo = await request('/demo-login', {});
    ids.push(demo.user.id);
    tokens[1] = demo.token;
    tokens[2] = require('jsonwebtoken').sign({ id: registered.user.id, username, role: 'admin' }, secretKey);
    await request('/profile', undefined, 403, 2);
    await request('/admin/orders', undefined, 403);
    const updated = await request('/profile', { defaultFullName: 'Fixture', role: 'admin' }, 200, 0, 'PUT');
    assert.equal(updated.user.role, 'user');
    assert.equal(updated.user.passwordHash, undefined);
    assert.equal((await request('/profile')).defaultFullName, 'Fixture');
    const { resetToken } = await request('/forgot-password', { email: email.toUpperCase() });
    assert.ok(resetToken);
    const reset = { resetToken, newPassword: randomUUID() };
    await request('/confirm-reset-password', reset);
    await request('/reset-password', reset, 400);
    await request('/profile', undefined, 403);
    await request('/login', account, 401);
    tokens[0] = (await request('/login', { username, password: reset.newPassword })).token;
    const ask = (message, member = 0, status = 200) =>
      request('/chat/rag', { message, userId: registered.user.id }, status, member);
    assert.equal((await ask('我的訂單狀態', 3)).mode, 'order-auth-required');
    await ask('我的訂單狀態', 2, 403);
    await request('/wishlist', { id: gameId });
    const picks = await ask('適合我的推薦');
    assert.equal(picks.mode, 'personalized-recommendation');
    assert.equal(picks.sources[0].gameId, gameId);
    assert.match(picks.reply, /願望清單/);
    const feedback = '/recommendation-feedback';
    const rate = choice => request(feedback + '/' + gameId, { choice }, 200, 0, 'PUT');
    await rate('like');
    await rate('hide');
    assert.deepEqual(await request(feedback), { [gameId]: 'hide' });
    assert.deepEqual(await request(feedback, undefined, 200, 1), {});
    assert.ok(!(await ask('適合我的推薦')).sources.some(item => item.gameId === gameId));
    await rate(null);
    assert.deepEqual(await request(feedback), {});
    assert.equal((await request('/wishlist'))[0].id, gameId);
    assert.deepEqual(await request('/wishlist', undefined, 200, 1), []);
    await request('/wishlist/' + gameId, undefined, 200, 0, 'DELETE');
    assert.deepEqual(await request('/wishlist'), []);
    assert.ok((await request('/games')).some(g => g.id === gameId));
    assert.equal((await request('/games/' + gameId)).variants[0].stock, 1);
    const quote = 'Checkout fixture 價格和庫存';
    assert.equal((await ask(quote, 3)).sources[0].price, '$30.00');
    assert.equal((await ask(quote)).mode, 'product-detail');
    assert.deepEqual(await request('/cart'), []);
    const action = await ask('assistant recommend a game under $30 and checkout');
    assert.ok(action.agentPlan.steps.some(step => step.id === 'add-cart' && step.status === 'done'));
    const cart = await request('/cart');
    assert.equal((await ask('幫我檢查購物車適不適合結帳')).cartReview.itemCount, 1);
    assert.equal((await ask('幫我檢查購物車適不適合結帳', 1)).cartReview.itemCount, 0);
    const payload = { checkoutKey: cart[0].checkoutKey, contactEmail: 'fixture@example.com', shippingAddress: 'ignored' };
    await request('/checkout', { checkoutKey: randomUUID() }, 409);
    await db.gameVariant.update({ where: { gameId_id: { gameId, id: 'a' } }, data: { priceCents: 3100 } });
    assert.equal((await ask(quote)).sources[0].price, '$31.00');
    await request('/checkout', payload, 409);
    assert.equal(await stock(), 1);
    assert.equal((await request('/cart')).length, 1);
    await db.gameVariant.update({ where: { gameId_id: { gameId, id: 'a' } }, data: { priceCents: 3000 } });
    const [a, b] = await Promise.all([request('/checkout', payload), request('/checkout', payload)]);
    assert.equal(a.order.id, b.order.id);
    assert.equal(a.order.total, 30);
    assert.equal(await stock(), 0);
    assert.deepEqual(await request('/cart'), []);
    const path = '/orders/' + a.order.id;
    assert.match((await ask(quote)).reply, /售完/);
    assert.equal((await ask('我的訂單狀態')).sources[0].id, a.order.id);
    assert.deepEqual((await ask('我的訂單狀態', 1)).sources, []);
    assert.deepEqual((await request(path)).customerInfo, { contactEmail: 'fixture@example.com' });
    assert.ok((await request('/orders')).some(o => o.id === a.order.id));
    await request(path, undefined, 404, 1);
    await request(path + '/cancel', {}, 404, 1);
    await request(path + '/cancel', {});
    await request(path + '/cancel', {});
    assert.equal((await request(path)).status, 'cancelled');
    assert.match((await ask('我的訂單狀態')).reply, /取消/);
    assert.equal((await ask(quote)).sources[0].price, '$30.00');
    assert.equal(await stock(), 1);
    process.stdout.write('PostgreSQL HTTP cart, rollback, checkout replay, ownership and cancellation passed\n');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function run() {
  const datasourceUrl = process.env.TEST_DATABASE_URL;
  if (!datasourceUrl || datasourceUrl === process.env.DATABASE_URL) throw new Error('Set a separate TEST_DATABASE_URL');
  const db = new PrismaClient({ datasourceUrl });
  const other = new PrismaClient({ datasourceUrl });
  const ids = [];
  let gameId;
  try {
    for (let i = 0; i < 2; i++) {
      const user = await db.user.create({ data: { username: randomUUID(), passwordHash: 'disabled' } });
      ids.push(user.id);
    }
    const game = await db.game.create({ data: {
      name: 'Checkout fixture', image: '', priceCents: 3000,
      variants: { create: [
        { id: 'a', name: 'Base', stock: 1, priceCents: 3000, position: 0 },
        { id: 'b', name: 'Extra', stock: 0, priceCents: 4000, position: 1 },
      ] },
    } });
    gameId = game.id;
    const line = { gameId, variantId: 'a', quantity: 1 };
    const where = { gameId_id: { gameId, id: 'a' } };
    const stock = async () => (await db.gameVariant.findUniqueOrThrow({ where })).stock;
    const orders = { userId: { in: ids } };
    await assert.rejects(checkoutPostgres(db, ids[0], [{ ...line, variantId: 'b' }, line], 'rollback'), InventoryConflict);
    assert.equal(await stock(), 1);
    assert.equal(await db.order.count({ where: orders }), 0);
    await other.$connect();
    const results = await Promise.allSettled([checkoutPostgres(db, ids[0], [line], 'race'), checkoutPostgres(other, ids[1], [line], 'race')]);
    const winner = results.find(r => r.status === 'fulfilled');
    assert.ok(winner);
    assert.ok(results.some(r => r.status === 'rejected' && r.reason instanceof InventoryConflict));
    assert.equal(winner.value.totalCents, 3000);
    assert.equal(await stock(), 0);
    assert.equal(await db.order.count({ where: orders }), 1);
    await transition(db, winner.value.userId, winner.value.id, 'cancelled');
    await db.gameVariant.update({ where, data: { stock: 2 } });
    await assert.rejects(checkoutPostgres(db, ids[0], [line, line], 'merged'), InventoryConflict);
    const order = await checkoutPostgres(db, ids[0], [line], 'single');
    assert.equal(order.totalCents, 3000);
    assert.equal(await stock(), 1);
    await assert.rejects(checkoutPostgres(db, ids[0], [line], 'duplicate'), InventoryConflict);
    const twice = (id, status) => Promise.all([db, other].map(client => transition(client, ids[0], id, status)));
    await assert.rejects(transition(db, ids[1], order.id, 'cancelled'), InventoryConflict);
    await assert.rejects(transition(db, ids[0], order.id, 'refunded'), InventoryConflict);
    await twice(order.id, 'cancelled');
    assert.equal(await stock(), 2);
    await assert.rejects(transition(db, ids[0], order.id, 'paid'), InventoryConflict);
    const replay = await checkoutPostgres(db, ids[0], [line], 'single');
    assert.equal(replay.id, order.id);
    assert.equal(replay.status, 'cancelled');

    const [first, retry] = await Promise.all([db, other].map(client => checkoutPostgres(client, ids[0], [line], 'retry')));
    assert.equal(first.id, retry.id);
    assert.equal(await stock(), 1);
    assert.equal(await db.order.count({ where: orders }), 3);
    await assert.rejects(checkoutPostgres(db, ids[0], [{ ...line, variantId: 'b' }], 'retry'), /購物車內容已變更/);
    const separate = await checkoutPostgres(other, ids[1], [line], 'retry');
    assert.notEqual(first.id, separate.id);
    assert.equal(await stock(), 0);
    await transition(db, ids[0], first.id, 'payment_failed');
    await twice(first.id, 'paid');
    await assert.rejects(checkoutPostgres(db, ids[0], [line], 'paid-duplicate'), InventoryConflict);
    await assert.rejects(transition(db, ids[0], first.id, 'cancelled'), InventoryConflict);
    await twice(first.id, 'refunded');
    assert.equal(await stock(), 1);
    await assert.rejects(transition(db, ids[0], first.id, 'paid'), InventoryConflict);
    await testHttp(db, ids, gameId, stock);
    process.stdout.write('PostgreSQL checkout: rollback, race, totals, retries, cancellation and refunds passed\n');
  } finally {
    try {
      await db.$transaction(async tx => {
        await tx.order.deleteMany({ where: { userId: { in: ids } } });
        if (gameId) {
          await tx.gameVariant.deleteMany({ where: { gameId } });
          await tx.game.delete({ where: { id: gameId } });
        }
        await tx.user.deleteMany({ where: { id: { in: ids } } });
      });
    } finally {
      await Promise.all([db.$disconnect(), other.$disconnect()]);
    }
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
