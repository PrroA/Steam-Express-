const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const { readSnapshot } = require('./import-sqlite');
const { createPrismaGameRepository } = require('../backend-build/prismaGameRepository');

async function check() {
  require('dotenv').config();
  const { games, variants } = readSnapshot(process.env.SQLITE_DB_PATH || 'data/gogo.sqlite');
  const client = new PrismaClient();
  const price = (cents) => '$' + (cents / 100).toFixed(2);
  try {
    const rows = await createPrismaGameRepository(client).list(true);
    assert.equal(rows.length, games.length, 'Catalog size differs');
    for (const game of games) {
      const { priceCents, ...fields } = game;
      const expected = {
        ...fields,
        description: fields.description ?? '',
        price: price(priceCents),
        variants: variants
          .filter((v) => v.gameId === game.id)
          .map((v) => ({
            id: v.id,
            name: v.name,
            price: price(v.priceCents),
            stock: v.stock,
          })),
      };
      assert.deepEqual(
        rows.find((row) => row.id === game.id),
        expected,
        'Mismatch for game ' + game.id
      );
    }
    process.stdout.write('Catalog matches: ' + games.length + ' games, ' + variants.length + ' variants\n');
  } finally {
    await client.$disconnect();
  }
}

check().catch((error) => {
  console.error(error instanceof assert.AssertionError ? error.message : 'Could not compare catalogs');
  process.exitCode = 1;
});
