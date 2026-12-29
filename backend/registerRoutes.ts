import { createStateGameRepository } from './gameRepository';
import { PrismaClient } from '@prisma/client';
import { createPrismaUserRepository } from './prismaUserRepository';
import { createPrismaGameRepository } from './prismaGameRepository';
import { registerPostgresOrders } from './routes/postgresOrders';
import { persistState } from './persistence';
import type { RegisterRoutesDeps } from '../types/backend';
import { registerAuthRoutes } from './routes/authRoutes';
import { registerStoreRoutes } from './routes/storeRoutes';
import { registerOrderRoutes } from './routes/orderRoutes';
import { registerHistory } from './routes/chatHistory';
import { registerChatRoutes } from './routes/chatRoutes';

function registerRoutes(deps: RegisterRoutesDeps) {
  const mode = process.env.STORE_DB || 'sqlite';
  if (mode === 'postgres') {
    if (!process.env.DATABASE_URL) throw new Error('STORE_DB=postgres requires DATABASE_URL');
    const db = new PrismaClient();
    const catalog = createPrismaGameRepository(db);
    const members = createPrismaUserRepository(db, deps.secretKey);
    const pg = { ...deps, authenticate: members.authenticate };
    registerAuthRoutes(pg, members);
    registerStoreRoutes(pg, catalog, members);
    registerPostgresOrders(pg, db);
    registerChatRoutes(pg, db);
    registerHistory(pg, db);
  } else if (mode === 'sqlite') {
    registerAuthRoutes(deps);
    registerStoreRoutes(deps, createStateGameRepository(deps.state.games, () => persistState(deps.state)));
    registerOrderRoutes(deps);
    registerChatRoutes(deps);
    registerHistory(deps);
  } else throw new Error('Invalid STORE_DB');
}

export { registerRoutes };

