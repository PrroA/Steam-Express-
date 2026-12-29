import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { JwtUser, RegisterRoutesDeps } from '../../types/backend';
import type { Transcript } from '../../types/chatHistory';
import { sqliteHistory } from '../persistence';
import { readContext } from '../shoppingConversation';

function clean(value: unknown, limit: number) {
  return typeof value === 'string' && value.length <= limit ? value.trim() : '';
}

export function registerHistory({ app, authenticate, state }: RegisterRoutesDeps, db?: PrismaClient) {
  const router = Router();
  router.use(authenticate, (req, res, next) => {
    const user = (req as typeof req & { user: JwtUser & { isDemo?: boolean; iat?: number } }).user;
    res.set('Cache-Control', 'private, no-store');
    const member = db ? undefined : state.users.find(row => row.id === user.id);
    // A fresh demo database can reuse an old numeric account ID.
    if (!db && (!member || member.username !== user.username ||
      (member.registeredAt && (!user.iat || user.iat < Math.floor(Date.parse(member.registeredAt) / 1000))))) {
      return res.status(403).json({ message: '請重新登入後再查看對話。' });
    }
    if (user.isDemo || user.username === 'demo_user') {
      return res.status(403).json({ message: '請使用個人帳號查看對話。' });
    }
    res.locals.memberId = user.id;
    next();
  });
  const handle = (fn: RequestHandler): RequestHandler => (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
  const get = (userId: number, id: string) => db
    ? db.chatHistory.findFirst({ where: { id, userId } }) : sqliteHistory.get(userId, id);
  router.get('/', handle(async (_, res) => {
    const userId = res.locals.memberId;
    res.json(db ? await db.chatHistory.findMany({
      where: { userId }, select: { id: true, title: true, version: true }, orderBy: { updatedAt: 'desc' },
    }) : sqliteHistory.list(userId));
  }));
  router.get('/:id', handle(async (req, res) => {
    const row = await get(res.locals.memberId, req.params.id);
    if (!row) return res.sendStatus(404);
    res.json({ id: row.id, title: row.title, version: row.version, ...JSON.parse(row.payload) });
  }));
  router.post(['/', '/:id'], handle(async (req, res) => {
    const userId = res.locals.memberId;
    const body = req.body ?? {};
    const question = clean(body.question, 4000);
    const reply = clean(body.reply, 16000);
    if (!question || !reply) return res.sendStatus(400);
    const id = req.params.id;
    const row = id ? await get(userId, id) : null;
    if (id && !row) return res.sendStatus(404);
    if (row && body.version !== row.version) return res.sendStatus(409);
    const turns: Transcript['turns'] = row ? JSON.parse(row.payload).turns : [];
    if (body.replace) {
      if (turns[turns.length - 1]?.question !== question) return res.sendStatus(409);
      turns.pop();
    }
    turns.push({ question, reply });
    // Only store text and validated follow-up state, never the client auth or action objects.
    const transcript: Transcript = { turns: turns.slice(-50), context: readContext(body.context) };
    if (body.dialogue) transcript.dialogue = { pending: clean(body.dialogue.pending, 24), lastReply: reply.slice(0, 120) };
    const payload = JSON.stringify(transcript);
    const updatedAt = new Date();
    if (!row) {
      const title = Array.from(question.replace(/\s+/g, ' ')).slice(0, 26).join('');
      const data = { id: randomUUID(), userId, title, updatedAt, payload };
      if (db) await db.chatHistory.create({ data });
      else sqliteHistory.create(data);
      return res.status(201).json({ id: data.id, title, version: 1 });
    }
    const changed = db ? (await db.chatHistory.updateMany({
      where: { userId, id, version: row.version }, data: { payload, updatedAt, version: { increment: 1 } },
    })).count : sqliteHistory.update(userId, id, row.version, payload, updatedAt);
    if (!changed) return res.sendStatus(409);
    res.json({ id, title: row.title, version: row.version + 1 });
  }));
  router.delete('/:id', handle(async (req, res) => {
    const userId = res.locals.memberId;
    const id = req.params.id;
    const count = db ? (await db.chatHistory.deleteMany({ where: { userId, id } })).count : sqliteHistory.remove(userId, id);
    res.sendStatus(count ? 204 : 404);
  }));
  app.use('/chat/history', router);
}
