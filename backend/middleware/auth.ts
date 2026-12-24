import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import type { JwtUser } from '../../types/backend';

type AuthenticatedExpressRequest = Request & { user?: JwtUser };

function isJwtUserPayload(payload: unknown): payload is JwtUser {
  if (!payload || typeof payload !== 'object') return false;
  const candidate = payload as Partial<JwtUser>;
  return typeof candidate.id === 'number' && typeof candidate.username === 'string';
}

export function createAuthMiddleware(secretKey: string) {
  const authenticate = (req: AuthenticatedExpressRequest, res: Response, next: NextFunction) => {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) {
      return res.status(401).json({ message: '請先登入後再繼續。' });
    }

    try {
      const decoded = jwt.verify(token, secretKey);
      if (!isJwtUserPayload(decoded)) {
        return res.status(403).json({ message: '登入狀態已過期，請重新登入。' });
      }
      req.user = decoded;
      next();
    } catch (error) {
      return res.status(403).json({ message: '登入狀態已過期，請重新登入。' });
    }
  };

  const isAdmin = (req: AuthenticatedExpressRequest, res: Response, next: NextFunction) => {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ message: '您無權限執行此操作' });
    }
    return next();
  };

  return { authenticate, isAdmin };
}
