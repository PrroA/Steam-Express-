require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import type { JwtUser } from './types/backend';
const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');
const Stripe = require('stripe');
const OpenAI = require('openai');
const state = require('../backend-build/state');
const { hydrateState } = require('../backend-build/persistence');
const { createAuthMiddleware } = require('../backend-build/middleware/auth');
const { registerRoutes } = require('../backend-build/registerRoutes');

const app = express();
const server = http.createServer(app);

const allowedOrigins = [
  'http://localhost:3000',
  'https://gogo-ten-red.vercel.app',
  'https://gogo-amber.vercel.app',
  'https://steam-express.onrender.com',
];

function isAllowedOrigin(origin?: string) {
  if (!origin) return true;
  if (allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) return true;
  if (process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) return true;
  return false;
}

const io = new Server(server, {
  cors: {
    origin: (origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) => {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
  },
});

const stripeClient = Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_dummy');
const secretKey = process.env.SECRET_KEY || 'your_secret_key';
if (process.env.NODE_ENV === 'production') {
  if (!process.env.SECRET_KEY || secretKey === 'your_secret_key') {
    throw new Error('SECRET_KEY must be configured in production.');
  }
  if (!process.env.ADMIN_PASSWORD) {
    throw new Error('ADMIN_PASSWORD must be configured in production.');
  }
}
const openaiClient = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

const { authenticate, isAdmin } = createAuthMiddleware(secretKey);

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = process.env.RATE_LIMIT_MAX ? Number(process.env.RATE_LIMIT_MAX) : 120;
const ipRateMap = new Map<string, { count: number; resetAt: number }>();
const shouldLogRequests =
  process.env.LOG_REQUESTS === '1' ||
  (process.env.LOG_REQUESTS !== '0' && process.env.NODE_ENV !== 'test');

type AppRequest = Request & {
  requestId?: string;
  user?: JwtUser;
};
type ErrorPayload = {
  success?: boolean;
  error?: string | { code?: string; message?: string };
  message?: string;
  code?: string;
  details?: unknown;
  [key: string]: unknown;
};

function isErrorPayload(payload: unknown): payload is ErrorPayload {
  return Boolean(payload && typeof payload === 'object');
}

function normalizeError(status: number, payload: unknown, requestId: string) {
  const errorPayload = isErrorPayload(payload) ? payload : {};
  const nestedError =
    typeof errorPayload.error === 'object' && errorPayload.error ? errorPayload.error : undefined;

  if (errorPayload.success === false && errorPayload.error) {
    return { ...errorPayload, requestId };
  }

  const message =
    nestedError?.message ||
    errorPayload.message ||
    (typeof errorPayload.error === 'string' ? errorPayload.error : undefined) ||
    (status >= 500 ? '目前無法完成操作，請稍後再試。' : '這次操作沒有完成，請再試一次。');

  const code =
    nestedError?.code ||
    errorPayload.code ||
    (status === 401
      ? 'UNAUTHORIZED'
      : status === 403
        ? 'FORBIDDEN'
        : status === 404
          ? 'NOT_FOUND'
          : status === 429
            ? 'RATE_LIMITED'
            : status >= 500
              ? 'INTERNAL_ERROR'
              : 'BAD_REQUEST');

  const passthrough: Record<string, unknown> = {};
  if (isErrorPayload(payload)) {
    Object.keys(payload).forEach((key) => {
      if (!['success', 'error', 'message', 'code', 'details', 'requestId'].includes(key)) {
        passthrough[key] = payload[key];
      }
    });
  }

  return {
    success: false,
    error: {
      code,
      message,
      details: errorPayload.details || null,
    },
    requestId,
    ...passthrough,
  };
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const requestId = req.header('x-request-id') || randomUUID();
  (req as AppRequest).requestId = requestId;
  res.setHeader('x-request-id', requestId);
  next();
});

app.use((req: Request, res: Response, next: NextFunction) => {
  if (process.env.NODE_ENV === 'test') {
    next();
    return;
  }

  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || 'unknown';
  const now = Date.now();
  const current = ipRateMap.get(ip);

  if (!current || now > current.resetAt) {
    ipRateMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    next();
    return;
  }

  current.count += 1;
  if (current.count > RATE_LIMIT_MAX) {
    const remainingMs = Math.max(0, current.resetAt - now);
    res.setHeader('retry-after', Math.ceil(remainingMs / 1000));
    res.status(429).json({ message: '請求過於頻繁，請稍後再試' });
    return;
  }

  next();
});

app.use((req: Request, res: Response, next: NextFunction) => {
  const originalJson = res.json.bind(res);
  res.json = ((payload: unknown) => {
    if (res.statusCode >= 400) {
      const requestId = (req as AppRequest).requestId || 'unknown';
      return originalJson(normalizeError(res.statusCode, payload, requestId));
    }
    return originalJson(payload);
  }) as typeof res.json;
  next();
});

app.use(
  cors({
    origin: (origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) => {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
  })
);
app.use('/stripe/webhook', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '8mb' }));

const uploadDir = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
app.use('/uploads', express.static(uploadDir));

app.use((req: Request, res: Response, next: NextFunction) => {
  if (!shouldLogRequests) {
    next();
    return;
  }

  const startedAt = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    const typedReq = req as AppRequest;
    const userId = typedReq.user?.id || 'guest';
    const requestId = typedReq.requestId || 'unknown';
    const line = JSON.stringify({
      t: new Date().toISOString(),
      requestId,
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      durationMs,
      userId,
      ip: req.ip,
    });
    process.stdout.write(`${line}\n`);
  });
  next();
});

hydrateState(state);

registerRoutes({
  app,
  io,
  state,
  authenticate,
  isAdmin,
  stripeClient,
  secretKey,
  openaiClient,
});

const KEEP_ALIVE_INTERVAL = 1000 * 60 * 10;
let keepAliveTimer: NodeJS.Timeout | null = null;

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  void next;
  const typedError = err as { status?: number; message?: string };
  const status = typedError.status || 500;
  console.error('Global Error:', err);
  res.status(status).json({
    message: typedError.message || '目前無法完成操作，請稍後再試。',
    code: status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
  });
});

function startServer(port = process.env.PORT || 4000) {
  if (!keepAliveTimer) {
    keepAliveTimer = setInterval(() => {
      fetch('https://steam-express.onrender.com/games').catch((err) =>
        console.error('Keep-Alive 失敗:', err)
      );
    }, KEEP_ALIVE_INTERVAL);
  }

  return server.listen(port, () => {
    process.stdout.write(`Server listening on port ${port}\n`);
  });
}

export { app, startServer };
export default app;
