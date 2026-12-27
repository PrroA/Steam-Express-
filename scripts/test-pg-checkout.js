const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { checkoutPostgres, transitionPostgresOrder: transition } = require('../backend-build/prismaCheckout');
const { InventoryConflict } = require('../backend-build/inventory');
const express = require('express');
const { registerPostgresOrders } = require('../backend-build/routes/postgresOrders');
const { registerStoreRoutes } = require('../backend-build/routes/storeRoutes');
const { createPrismaGameRepository } = require('../backend-build/prismaGameRepository');

async function testHttp(db, ids, gameId, stock) {
  const users = (await db.user.findMany({ where: { id: { in: ids } } }))
    .map(user => ({ ...user, password: user.passwordHash }));
  const app = express();
  app.use(express.json());
  const deps = {
    app, state: { users },
    authenticate(req, res, next) {
      req.user = users[Number(req.headers.member || 0)];
      next();
    },
    isAdmin: (_req, res) => res.sendStatus(403),
  };
  registerStoreRoutes(deps, createPrismaGameRepository(db));
  registerPostgresOrders(deps, db);
  const server = app.listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  async function request(path, body, status = 200, member = 0) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
      method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', member: String(member) },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status, path);
    return response.json();
  }
  try {
    assert.ok((await request('/games')).some(g => g.id === gameId));
    assert.equal((await request('/games/' + gameId)).variants[0].stock, 1);
    const { cart } = await request('/cart', { id: gameId }, 201);
    const payload = { checkoutKey: cart[0].checkoutKey, fullName: 'Fixture' };
    await request('/checkout', { checkoutKey: randomUUID() }, 409);
    await db.gameVariant.update({ where: { gameId_id: { gameId, id: 'a' } }, data: { priceCents: 3100 } });
    await request('/checkout', payload, 409);
    assert.equal(await stock(), 1);
    assert.equal((await request('/cart')).length, 1);
    await db.gameVariant.update({ where: { gameId_id: { gameId, id: 'a' } }, data: { priceCents: 3000 } });
    const [a, b] = await Promise.all([request('/checkout', payload), request('/checkout', payload)]);
    assert.equal(a.order.id, b.order.id);
    assert.equal(a.order.total, 35);
    assert.equal(await stock(), 0);
    assert.deepEqual(await request('/cart'), []);
    const path = '/orders/' + a.order.id;
    assert.equal((await request(path)).customerInfo.fullName, 'Fixture');
    assert.ok((await request('/orders')).some(o => o.id === a.order.id));
    await request(path, undefined, 404, 1);
    await request(path + '/cancel', {}, 404, 1);
    await request(path + '/cancel', {});
    await request(path + '/cancel', {});
    assert.equal((await request(path)).status, 'cancelled');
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
    assert.equal(winner.value.totalCents, 3500);
    assert.equal(await stock(), 0);
    assert.equal(await db.order.count({ where: orders }), 1);
    await db.gameVariant.update({ where, data: { stock: 2 } });
    const order = await checkoutPostgres(db, ids[0], [line, line], 'merged');
    assert.equal(order.items.length, 1);
    assert.equal(order.items[0].quantity, 2);
    assert.equal(order.totalCents, 6000);
    assert.equal(await stock(), 0);
    const twice = (id, status) => Promise.all([db, other].map(client => transition(client, ids[0], id, status)));
    await assert.rejects(transition(db, ids[1], order.id, 'cancelled'), InventoryConflict);
    await assert.rejects(transition(db, ids[0], order.id, 'refunded'), InventoryConflict);
    await twice(order.id, 'cancelled');
    assert.equal(await stock(), 2);
    await assert.rejects(transition(db, ids[0], order.id, 'paid'), InventoryConflict);
    const replay = await checkoutPostgres(db, ids[0], [{ ...line, quantity: 2 }], 'merged');
    assert.equal(replay.id, order.id);
    assert.equal(replay.status, 'cancelled');

    const [first, retry] = await Promise.all([db, other].map(client => checkoutPostgres(client, ids[0], [line], 'retry')));
    assert.equal(first.id, retry.id);
    assert.equal(await stock(), 1);
    assert.equal(await db.order.count({ where: orders }), 3);
    await assert.rejects(checkoutPostgres(db, ids[0], [line, line], 'retry'), /購物車內容已變更/);
    const separate = await checkoutPostgres(other, ids[1], [line], 'retry');
    assert.notEqual(first.id, separate.id);
    assert.equal(await stock(), 0);
    await transition(db, ids[0], first.id, 'payment_failed');
    await twice(first.id, 'paid');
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
