import fs from 'fs';
import { missingGames } from './popularGames';
import path from 'path';
import type { AppState } from '../types/backend';
import { configureAiUsageStorage } from './aiUsageLog';
import type { AiUsageEvent, AiUsageStorage } from './aiUsageLog';
import { configurePaymentAuditStorage } from './paymentAudit';
import type { PaymentAuditEvent, PaymentAuditStorage } from './paymentAudit';

const BetterSqlite3 = require('better-sqlite3');

type PersistKey = keyof AppState;

const PERSIST_KEYS: PersistKey[] = [
  'users',
  'reviews',
  'carts',
  'orders',
  'wishlists',
  'feedback',
  'resetTokens',
  'games',
];

const dbFilePath =
  process.env.SQLITE_DB_PATH ||
  (process.env.NODE_ENV === 'test' ? ':memory:' : path.join(process.cwd(), 'data', 'gogo.sqlite'));
if (dbFilePath !== ':memory:') {
  const dbDir = path.dirname(dbFilePath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
}

const db = new BetterSqlite3(dbFilePath);
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS chat_history (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, payload TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS chat_owner_time ON chat_history(user_id, updated_at);

  CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_usage_events (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    payload TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS payment_audit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    provider TEXT NOT NULL,
    source TEXT NOT NULL,
    provider_payment_id TEXT,
    order_id TEXT,
    user_id INTEGER,
    status TEXT NOT NULL,
    reason TEXT NOT NULL,
    payload TEXT NOT NULL
  );
`);

export const sqliteHistory = {
  list(userId: number) {
    return db.prepare('SELECT id, title, version FROM chat_history WHERE user_id = ? ORDER BY updated_at DESC').all(userId);
  },
  get(userId: number, id: string) {
    return db.prepare('SELECT id, title, version, payload FROM chat_history WHERE user_id = ? AND id = ?').get(userId, id);
  },
  create(row: { id: string; userId: number; title: string; updatedAt: Date; payload: string }) {
    db.prepare('INSERT INTO chat_history(id, user_id, title, updated_at, payload) VALUES (?, ?, ?, ?, ?)')
      .run(row.id, row.userId, row.title, row.updatedAt.toISOString(), row.payload);
  },
  update(userId: number, id: string, version: number, payload: string, updatedAt: Date) {
    return db.prepare('UPDATE chat_history SET payload = ?, updated_at = ?, version = version + 1 WHERE user_id = ? AND id = ? AND version = ?')
      .run(payload, updatedAt.toISOString(), userId, id, version).changes;
  },
  remove(userId: number, id: string) {
    return db.prepare('DELETE FROM chat_history WHERE user_id = ? AND id = ?').run(userId, id).changes;
  },
};

const readStmt = db.prepare('SELECT value FROM app_state WHERE key = ?');
const clearMemory = db.prepare('DELETE FROM app_state WHERE key = ?');

export function readAssistantMemory(id: number) {
  const row = readStmt.get('assistant:' + id) as { value: string } | undefined;
  return row ? JSON.parse(row.value) : null;
}

export function writeAssistantMemory(id: number, value: import('./assistantMemory').Memory | null) {
  if (value) upsertStmt.run('assistant:' + id, JSON.stringify(value));
  else clearMemory.run('assistant:' + id);
}
const upsertStmt = db.prepare(`
  INSERT INTO app_state (key, value)
  VALUES (?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value
`);
const readAiUsageStmt = db.prepare(`
  SELECT payload
  FROM ai_usage_events
  ORDER BY created_at DESC
  LIMIT ?
`);
const clearAiUsageStmt = db.prepare('DELETE FROM ai_usage_events');
const insertAiUsageStmt = db.prepare(`
  INSERT INTO ai_usage_events (id, created_at, payload)
  VALUES (?, ?, ?)
`);
const insertPaymentAuditStmt = db.prepare(`
  INSERT INTO payment_audit_events (
    created_at,
    provider,
    source,
    provider_payment_id,
    order_id,
    user_id,
    status,
    reason,
    payload
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const readPaymentAuditStmt = db.prepare(`
  SELECT payload
  FROM payment_audit_events
  ORDER BY id DESC
  LIMIT ?
`);
const clearPaymentAuditStmt = db.prepare('DELETE FROM payment_audit_events');

function replaceStateValue(state: AppState, key: PersistKey, value: unknown) {
  if (Array.isArray(state[key]) && Array.isArray(value)) {
    const target = state[key] as unknown as unknown[];
    target.splice(0, target.length, ...value);
    return;
  }

  if (
    state[key] &&
    typeof state[key] === 'object' &&
    !Array.isArray(state[key]) &&
    value &&
    typeof value === 'object' &&
    !Array.isArray(value)
  ) {
    const target = state[key] as Record<string, unknown>;
    Object.keys(target).forEach((objKey) => delete target[objKey]);
    Object.assign(target, value as Record<string, unknown>);
    return;
  }

  (state as Record<PersistKey, unknown>)[key] = value;
}

export function hydrateState(state: AppState) {
  PERSIST_KEYS.forEach((key) => {
    const row = readStmt.get(key) as { value?: string } | undefined;
    if (!row?.value) {
      upsertStmt.run(key, JSON.stringify(state[key]));
      return;
    }

    try {
      const parsed = JSON.parse(row.value);
      replaceStateValue(state, key, parsed);
    } catch (error) {
      console.error(`[persistence] 無法解析 key=${key}，將使用預設值`, error);
      upsertStmt.run(key, JSON.stringify(state[key]));
    }
  });
  if (process.env.STORE_DB !== 'postgres' && process.env.SEED_POPULAR_GAMES !== 'false') {
    db.transaction(() => {
      const marker = 'catalog_popular_v1';
      if (readStmt.get(marker)) return;
      const additions = missingGames(state.games);
      upsertStmt.run('games', JSON.stringify([...state.games, ...additions]));
      upsertStmt.run(marker, 'true');
      state.games.push(...additions);
    })();
  }
}

export function persistState(state: AppState) {
  const writeAll = db.transaction((payload: AppState) => {
    PERSIST_KEYS.forEach((key) => {
      upsertStmt.run(key, JSON.stringify(payload[key]));
    });
  });

  writeAll(state);
}

const aiUsageStorage: AiUsageStorage = {
  load(limit: number) {
    const rows = readAiUsageStmt.all(Math.max(1, Math.min(80, Number(limit) || 30))) as Array<{ payload: string }>;
    return rows
      .map((row) => {
        try {
          return JSON.parse(row.payload) as AiUsageEvent;
        } catch {
          return null;
        }
      })
      .filter(Boolean) as AiUsageEvent[];
  },
  save(items: AiUsageEvent[]) {
    const writeAll = db.transaction((payload: AiUsageEvent[]) => {
      clearAiUsageStmt.run();
      payload.forEach((event) => {
        insertAiUsageStmt.run(event.id, event.createdAt, JSON.stringify(event));
      });
    });

    writeAll(items);
  },
  clear() {
    clearAiUsageStmt.run();
  },
};

configureAiUsageStorage(aiUsageStorage);

const paymentAuditStorage: PaymentAuditStorage = {
  save(event: PaymentAuditEvent) {
    insertPaymentAuditStmt.run(
      event.createdAt,
      event.provider,
      event.source,
      event.providerPaymentId,
      event.orderId,
      event.userId,
      event.status,
      event.reason,
      JSON.stringify(event)
    );
  },
  list(limit: number) {
    const rows = readPaymentAuditStmt.all(Math.max(1, Math.min(100, Number(limit) || 30))) as Array<{
      payload: string;
    }>;
    return rows
      .map((row) => {
        try {
          return JSON.parse(row.payload) as PaymentAuditEvent;
        } catch {
          return null;
        }
      })
      .filter(Boolean) as PaymentAuditEvent[];
  },
  clear() {
    clearPaymentAuditStmt.run();
  },
};

configurePaymentAuditStorage(paymentAuditStorage);

export function closePersistenceForTests() {
  if (process.env.NODE_ENV === 'test') {
    db.close();
  }
}
