const Database = require('better-sqlite3');
const { PrismaClient } = require('@prisma/client');

function cents(value) {
  const match = /^\$?(\d+)(?:\.(\d{1,2}))?$/.exec(String(value).trim());
  if (!match) throw new Error('Invalid USD price');
  const amount = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  if (amount > 2147483647) throw new Error('Price exceeds database limit');
  return amount;
}

function readSnapshot(filename) {
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    const rows = db.prepare("SELECT key, value FROM app_state WHERE key IN ('users','games')").all();
    const data = Object.fromEntries(rows.map(row => [row.key, JSON.parse(row.value)]));
    if (!Array.isArray(data.users) || !Array.isArray(data.games)) throw new Error('Missing users or games');
    const users = data.users.map(user => {
      if (!/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/.test(user.password)) throw new Error('Invalid password hash');
      return {
        id: user.id, username: user.username, passwordHash: user.password, role: user.role ?? 'user',
        email: user.email, registeredAt: user.registeredAt ? new Date(user.registeredAt) : null,
        defaultFullName: user.defaultFullName, defaultAddress: user.defaultAddress,
        defaultPhone: user.defaultPhone, defaultPaymentMethod: user.defaultPaymentMethod,
      };
    });
    const games = data.games.map(game => ({
      id: game.id, name: game.name, image: game.image, description: game.description,
      priceCents: cents(game.price), isActive: game.isActive ?? true,
    }));
    const variants = data.games.flatMap(game => (game.variants ?? []).map((variant, position) => {
      if (!Number.isInteger(variant.stock) || variant.stock < 0) throw new Error('Invalid stock');
      return { gameId: game.id, id: variant.id, name: variant.name, stock: variant.stock,
        position, priceCents: cents(variant.price) };
    }));
    for (const row of [...users, ...games]) {
      if (!Number.isInteger(row.id) || row.id < 1 || row.id >= 2147483647) throw new Error('Invalid source ID');
    }
    return { users, games, variants };
  } finally {
    db.close();
  }
}

async function importSnapshot(client, { users, games, variants }) {
  await client.$transaction(async tx => {
    await tx.$executeRawUnsafe('LOCK TABLE "users", "games", "game_variants" IN EXCLUSIVE MODE');
    if (await tx.user.count() || await tx.game.count() || await tx.gameVariant.count()) {
      throw new Error('Target tables must be empty');
    }
    await tx.user.createMany({ data: users });
    await tx.game.createMany({ data: games });
    await tx.gameVariant.createMany({ data: variants });
    // RESTART is transactional, unlike setval. Only validated integer IDs enter the SQL.
    const nextId = rows => rows.reduce((next, row) => Math.max(next, row.id + 1), 1);
    await tx.$executeRawUnsafe('ALTER SEQUENCE "users_id_seq" RESTART WITH ' + nextId(users));
    await tx.$executeRawUnsafe('ALTER SEQUENCE "games_id_seq" RESTART WITH ' + nextId(games));
  }, { timeout: 30000 });
}

async function main() {
  require('dotenv').config();
  const snapshot = readSnapshot(process.env.SQLITE_DB_PATH || 'data/gogo.sqlite');
  const counts = Object.entries(snapshot).map(([key, rows]) => key + '=' + rows.length).join(', ');
  if (!process.argv.includes('--apply')) {
    process.stdout.write('Preview only: ' + counts + '\n');
    return;
  }
  const client = new PrismaClient();
  try {
    await importSnapshot(client, snapshot);
    process.stdout.write('Imported: ' + counts + '\n');
  } finally {
    await client.$disconnect();
  }
}

if (require.main === module) main().catch(error => {
  // Prisma errors may contain row contents.
  console.error('Import stopped:', error.constructor === Error ? error.message : error.code || error.name);
  process.exitCode = 1;
});

module.exports = { readSnapshot, importSnapshot };
