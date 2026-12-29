import { feedbackByGame, type Choice } from './recommendationFeedback';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import type { JwtUser, UpdateProfileBody } from '../types/backend';

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const fields = {
  id: true, username: true, email: true, registeredAt: true, defaultFullName: true,
  defaultPhone: true, defaultAddress: true, defaultPaymentMethod: true, role: true, isDemo: true,
} as const;

export function createPrismaUserRepository(db: PrismaClient, secret: string) {
  // SQLite tokens must not authorize unrelated accounts with the same numeric id.
  const key = createHmac('sha256', secret).update('postgres-members-v1').digest();
  const authenticate: RequestHandler = async (req, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return res.status(401).json({ message: '請先登入後再繼續。' });
    const expired = () => res.status(403).json({ message: '請重新登入。' });
    let claims;
    try {
      claims = jwt.verify(token, key, { algorithms: ['HS256'] });
    } catch {
      return expired();
    }
    if (typeof claims === 'string' || !Number.isSafeInteger(claims.id)) return expired();
    try {
      const user = await db.user.findUnique({ where: { id: claims.id },
        select: { id: true, username: true, role: true, sessionVersion: true, isDemo: true } });
      if (!user || claims.version !== user.sessionVersion) return expired();
      Object.assign(req, { user });
      next();
    } catch (error) {
      next(error);
    }
  };
  return {
    authenticate,
    sign({ id, username, role, sessionVersion }: JwtUser & { sessionVersion: number }) {
      return jwt.sign({ id, username, role, version: sessionVersion }, key, { expiresIn: '1d' });
    },
    register(username: string, passwordHash: string, email?: string) {
      return db.user.create({ data: { username, passwordHash, email, registeredAt: new Date() }, select: fields });
    },
    login(username: string) {
      return db.user.findUnique({ where: { username }, select: {
        id: true, username: true, role: true, passwordHash: true, sessionVersion: true, isDemo: true,
      } });
    },
    demo(passwordHash: string) {
      return db.user.create({ data: {
        username: 'demo_' + randomUUID(), passwordHash, registeredAt: new Date(), isDemo: true,
        defaultFullName: 'Demo User', defaultPhone: '0912-345-678', defaultAddress: 'Demo checkout address',
        defaultPaymentMethod: 'credit-card',
      }, select: { id: true, username: true, role: true, sessionVersion: true } });
    },
    profile(id: number) {
      return db.user.findUniqueOrThrow({ where: { id }, select: fields });
    },
    update(id: number, input: UpdateProfileBody) {
      return db.user.update({ where: { id }, data: {
        ...input, resetDigest: null, resetExpires: null,
      }, select: fields });
    },
    async issueReset(account: string, token: string) {
      const rows = await db.$queryRaw<{ username: string; email: string | null }[]>`
        UPDATE users SET reset_digest = ${digest(token)}, reset_expires = NOW() + interval '15 minutes'
        WHERE id = (SELECT id FROM users WHERE NOT is_demo AND
          (lower(btrim(username)) = lower(${account}) OR lower(btrim(email)) = lower(${account}))
          ORDER BY (lower(btrim(username)) = lower(${account})) DESC LIMIT 1)
        RETURNING username, email`;
      return rows[0];
    },
    async consumeReset(token: string, passwordHash: string) {
      const result = await db.user.updateMany({
        where: { resetDigest: digest(token), resetExpires: { gt: new Date() }, isDemo: false },
        data: { passwordHash, resetDigest: null, resetExpires: null, sessionVersion: { increment: 1 } },
      });
      return result.count === 1;
    },
    async readMemory(userId: number) {
      return db.assistantMemory.findUnique({ where: { userId }, select: { preference: true, budget: true } });
    },
    async writeMemory(userId: number, value: import('./assistantMemory').Memory | null) {
      if (!value) return db.assistantMemory.deleteMany({ where: { userId } });
      return db.assistantMemory.upsert({ where: { userId }, update: value, create: { userId, ...value } });
    },
    async readFeedback(userId: number) {
      return feedbackByGame(await db.recommendationFeedback.findMany({
        where: { userId }, select: { gameId: true, choice: true },
      }));
    },
    async setFeedback(userId: number, gameId: number, choice: Choice | null) {
      if (!choice) {
        await db.recommendationFeedback.deleteMany({ where: { userId, gameId } });
        return;
      }
      await db.recommendationFeedback.upsert({
        where: { userId_gameId: { userId, gameId } },
        create: { userId, gameId, choice }, update: { choice },
      });
    },
    async wishlist(id: number, gameId?: number, remove = false) {
      if (gameId === undefined) {
        return (await db.user.findUniqueOrThrow({ where: { id }, select: { wishlist: true } })).wishlist;
      }
      const [row] = await db.$queryRaw<{ wishlist: number[] }[]>`
        UPDATE users SET wishlist = CASE
          WHEN ${remove} THEN array_remove(wishlist, ${gameId}::int)
          WHEN ${gameId}::int = ANY(wishlist) THEN wishlist
          ELSE array_append(wishlist, ${gameId}::int) END
        WHERE id = ${id} RETURNING wishlist`;
      return row.wishlist;
    },
  };
}

export type Members = ReturnType<typeof createPrismaUserRepository>;
