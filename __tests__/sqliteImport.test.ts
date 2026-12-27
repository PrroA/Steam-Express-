/** @jest-environment node */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const Database = require('better-sqlite3');
const { readSnapshot } = require('../scripts/import-sqlite');

test('imports cents, inactive products, ordered variants and password hashes without editing SQLite', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gogo-import-'));
  const filename = path.join(dir, 'snapshot.sqlite');
  const db = new Database(filename);
  try {
    db.exec('CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT)');
    const save = db.prepare('INSERT OR REPLACE INTO app_state VALUES (?, ?)');
    const password = '$2b$10$' + 'a'.repeat(53);
    save.run('users', JSON.stringify([{ id: 1, username: 'demo', password }]));
    const variant = { id: 'standard', name: 'Standard', stock: 0, price: '$0.29' };
    const game = { id: 7, name: 'Test', price: '$19.9', isActive: false, variants: [variant, { ...variant, id: 'plus' }] };
    save.run('games', JSON.stringify([game]));
    const before = fs.readFileSync(filename);
    const data = readSnapshot(filename);
    expect(data.users[0]).toMatchObject({ passwordHash: password, role: 'user' });
    expect(data.users[0]).not.toHaveProperty('password');
    expect(data.games[0]).toMatchObject({ priceCents: 1990, isActive: false });
    expect(data.variants[1]).toMatchObject({ gameId: 7, priceCents: 29, position: 1, stock: 0 });
    expect(fs.readFileSync(filename).equals(before)).toBe(true);
    save.run('games', JSON.stringify([{ ...game, price: '19.999' }]));
    expect(() => readSnapshot(filename)).toThrow('Invalid USD price');
    save.run('games', JSON.stringify([{ ...game, variants: [{ ...variant, stock: -1 }] }]));
    expect(() => readSnapshot(filename)).toThrow('Invalid stock');
  } finally {
    db.close();
    fs.unlinkSync(filename);
    fs.rmdirSync(dir);
  }
});
