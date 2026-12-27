import { createStateGameRepository } from './gameRepository';
import { PrismaClient } from '@prisma/client';
import { createPrismaGameRepository } from './prismaGameRepository';
import { registerPostgresOrders } from './routes/postgresOrders';
import { persistState } from './persistence';
import type { RegisterRoutesDeps } from '../types/backend';
import { registerAuthRoutes } from './routes/authRoutes';
import { registerStoreRoutes } from './routes/storeRoutes';
import { registerOrderRoutes } from './routes/orderRoutes';
import { registerChatRoutes } from './routes/chatRoutes';

function registerRoutes(deps: RegisterRoutesDeps) {
  registerAuthRoutes(deps);
  const mode = process.env.STORE_DB || 'sqlite';
  if (mode === 'postgres') {
    if (!process.env.DATABASE_URL) throw new Error('STORE_DB=postgres requires DATABASE_URL');
    const db = new PrismaClient();
    const catalog = createPrismaGameRepository(db);
    registerStoreRoutes(deps, catalog);
    registerPostgresOrders(deps, db);
  } else if (mode === 'sqlite') {
    registerStoreRoutes(deps, createStateGameRepository(deps.state.games, () => persistState(deps.state)));
    registerOrderRoutes(deps);
  } else throw new Error('Invalid STORE_DB');
  registerChatRoutes(deps);
}

export { registerRoutes };

