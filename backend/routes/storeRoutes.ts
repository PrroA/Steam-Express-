import type { GameRepository } from '../gameRepository';
import type { NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import express from 'express';
import type { Request, Response } from 'express';
import type { RouteDeps } from './types';
import { persistState, readAssistantMemory, writeAssistantMemory } from '../persistence';
import { parseMemory } from '../assistantMemory';
import type {
  AddGameBody,
  AddWishlistBody,
  CreateReviewBody,
  GameIdParam,
  GamesQuery,
  IdParam,
  TypedAuthenticatedRequest,
} from '../../types/backend';

type TypedRequest<TBody = unknown, TParams extends object = Record<string, string>, TQuery = unknown> = Request & {
  body: TBody;
  params: TParams;
  query: TQuery;
};
type TypedAuthRequest<
  TBody = unknown,
  TParams extends object = Record<string, string>,
  TQuery = unknown,
> = TypedAuthenticatedRequest<TBody, TParams, TQuery>;

function handle<T extends Request>(handler: (req: T, res: Response) => Promise<unknown>) {
  return (req: T, res: Response, next: NextFunction) => {
    handler(req, res).catch(next);
  };
}

export function registerStoreRoutes({ app, state, authenticate, isAdmin }: RouteDeps, catalog: GameRepository,
  members?: import('../prismaUserRepository').Members) {
  const { reviews, wishlists } = state;
  const normalizePrice = (rawPrice: string) => {
    const trimmed = String(rawPrice || '').trim();
    return trimmed.startsWith('$') ? trimmed : `$${trimmed}`;
  };
  const ensureDefaultVariant = (game: {
    variants?: Array<{ id: string; name: string; price: string; stock: number }>;
    price: string;
  }) => {
    if (Array.isArray(game.variants) && game.variants.length > 0) {
      return game.variants;
    }
    game.variants = [
      {
        id: 'standard',
        name: 'Standard',
        price: game.price,
        stock: 50,
      },
    ];
    return game.variants;
  };
  const uploadMimeToExt: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
  };
  const isValidImageSignature = (buffer: Buffer, contentType: string) => {
    if (contentType === 'image/jpeg') {
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (contentType === 'image/png') {
      return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    }
    if (contentType === 'image/gif') {
      const signature = buffer.subarray(0, 6).toString('ascii');
      return signature === 'GIF87a' || signature === 'GIF89a';
    }
    if (contentType === 'image/webp') {
      return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    }
    if (contentType === 'image/avif') {
      return buffer.subarray(4, 12).toString('ascii').includes('ftypavif');
    }
    return false;
  };

  app.get(
    '/games',
    handle(async (req: TypedRequest<unknown, Record<string, string>, GamesQuery>, res: Response) => {
      const { query } = req.query;
      return res.json(await catalog.list(false, typeof query === 'string' ? query : ''));
    })
  );

  app.get(
    '/games/:id',
    handle(async (req: TypedRequest<unknown, IdParam>, res: Response) => {
      const gameId = parseInt(req.params.id, 10);
      const game = await catalog.find(gameId);
      if (!game || game.isActive === false) {
        return res.status(404).json({ message: '遊戲未找到' });
      }
      return res.json(game);
    })
  );

  app.post(
    '/games',
    authenticate,
    isAdmin,
    handle(async (req: TypedAuthRequest<AddGameBody>, res: Response) => {
      const { name, price, description, image } = req.body;

      if (!name || !price || !description) {
        return res.status(400).json({ message: '請提供完整的遊戲信息' });
      }
      const normalizedPrice = normalizePrice(price);
      const variantId = 'standard';
      const newGame = await catalog.create({
        name,
        price: normalizedPrice,
        description,
        image,
        isActive: true,
        variants: [
          {
            id: variantId,
            name: 'Standard',
            price: normalizedPrice,
            stock: 50,
          },
        ],
      });
      return res.status(201).json({ message: '遊戲已添加', game: newGame });
    })
  );

  app.delete(
    '/games/:id',
    authenticate,
    isAdmin,
    handle(async (req: TypedAuthRequest<unknown, IdParam>, res: Response) => {
      const gameId = parseInt(req.params.id, 10);
      if (!(await catalog.remove(gameId))) {
        return res.status(404).json({ message: '遊戲未找到' });
      }
      return res.status(200).json({ message: '遊戲已刪除' });
    })
  );

  app.get(
    '/admin/games',
    authenticate,
    isAdmin,
    handle(async (req: TypedAuthRequest, res: Response) => {
      return res.status(200).json(await catalog.list(true));
    })
  );

  app.patch(
    '/admin/games/:id/status',
    authenticate,
    isAdmin,
    handle(async (req: TypedAuthRequest<{ isActive: boolean }, IdParam>, res: Response) => {
      const gameId = parseInt(req.params.id, 10);
      const game = await catalog.update(gameId, (game) => {
        game.isActive = Boolean(req.body.isActive);
      });
      if (!game) {
        return res.status(404).json({ message: '遊戲未找到' });
      }
      return res.status(200).json({ message: game.isActive ? '商品已上架' : '商品已下架', game });
    })
  );

  app.post(
    '/admin/upload-image',
    authenticate,
    isAdmin,
    express.raw({ type: 'image/*', limit: '8mb' }),
    (req: TypedAuthRequest, res: Response) => {
      const contentType = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const ext = uploadMimeToExt[contentType];
      if (!ext) {
        return res.status(400).json({ message: '僅支援 jpg/png/webp/gif/avif 圖片格式' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ message: '未收到圖片內容' });
      }

      if (!isValidImageSignature(req.body, contentType)) {
        return res.status(400).json({ message: '圖片內容與檔案格式不符' });
      }

      const uploadDir = path.join(process.cwd(), 'uploads');
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const fileName = `${unique}.${ext}`;
      const filePath = path.join(uploadDir, fileName);
      fs.writeFileSync(filePath, req.body);

      const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
        .split(',')[0]
        .trim();
      const protocol = forwardedProto || (req as unknown as Request).protocol || 'http';
      const hostHeader = req.headers.host || 'localhost:4000';
      const host = String(hostHeader);
      const imageUrl = `${protocol}://${host}/uploads/${fileName}`;
      return res.status(201).json({ message: '圖片上傳成功', imageUrl });
    }
  );

  app.patch(
    '/admin/games/:id',
    authenticate,
    isAdmin,
    handle(
      async (
        req: TypedAuthRequest<{ name?: string; description?: string; image?: string; price?: string }, IdParam>,
        res: Response
      ) => {
        const gameId = parseInt(req.params.id, 10);
        const game = await catalog.update(gameId, (game) => {
          if (typeof req.body.name === 'string' && req.body.name.trim()) {
            game.name = req.body.name.trim();
          }
          if (typeof req.body.description === 'string' && req.body.description.trim()) {
            game.description = req.body.description.trim();
          }
          if (typeof req.body.image === 'string' && req.body.image.trim()) {
            game.image = req.body.image.trim();
          }
          if (typeof req.body.price === 'string' && req.body.price.trim()) {
            game.price = normalizePrice(req.body.price.trim());
            const standardVariant = game.variants?.find((variant) => variant.id === 'standard');
            if (standardVariant) {
              standardVariant.price = game.price;
            }
          }
        });
        if (!game) {
          return res.status(404).json({ message: '遊戲未找到' });
        }
        return res.status(200).json({ message: '商品資料已更新', game });
      }
    )
  );

  app.post(
    '/admin/games/:id/ensure-variant',
    authenticate,
    isAdmin,
    handle(async (req: TypedAuthRequest<unknown, IdParam>, res: Response) => {
      const gameId = parseInt(req.params.id, 10);
      const game = await catalog.update(gameId, (game) => {
        ensureDefaultVariant(game);
      });
      if (!game) {
        return res.status(404).json({ message: '遊戲未找到' });
      }
      return res.status(200).json({ message: '已建立預設版本', game });
    })
  );

  app.patch(
    '/admin/games/:id/variants/:variantId',
    authenticate,
    isAdmin,
    handle(
      async (
        req: TypedAuthRequest<{ name?: string; stock?: number; price?: string }, { id: string; variantId: string }>,
        res: Response
      ) => {
        const gameId = parseInt(req.params.id, 10);
        const game = await catalog.update(gameId, (game) => {
          const variant = game.variants?.find((v) => v.id === req.params.variantId);
          if (!variant) return false;

          if (typeof req.body.name === 'string' && req.body.name.trim()) {
            variant.name = req.body.name.trim();
          }
          if (typeof req.body.price === 'string' && req.body.price.trim()) {
            variant.price = req.body.price.trim().startsWith('$') ? req.body.price.trim() : `$${req.body.price.trim()}`;
          }
          if (typeof req.body.stock === 'number' && req.body.stock >= 0) {
            variant.stock = Math.floor(req.body.stock);
          }
        });
        if (!game) {
          return res.status(404).json({ message: '商品或版本不存在' });
        }
        return res.status(200).json({ message: '版本資料已更新', game });
      }
    )
  );

  app.use('/assistant-memory', authenticate, (req, res, next) => {
    if ((req as TypedAuthRequest).user.username === 'demo_user')
      return res.status(403).json({ message: '請使用個人帳號儲存偏好。' });
    next();
  });

  app.get('/assistant-memory', handle(async (req: TypedAuthRequest, res) => {
    const id = req.user.id;
    res.set('Cache-Control', 'no-store');
    return res.json(members ? await members.readMemory(id) : readAssistantMemory(id));
  }));

  app.put('/assistant-memory', handle(async (req: TypedAuthRequest, res) => {
    const id = req.user.id;
    const memory = parseMemory(req.body);
    if (!memory) return res.status(400).json({ message: '請確認類型或預算。' });
    if (members) await members.writeMemory(id, memory);
    else writeAssistantMemory(id, memory);
    return res.json(memory);
  }));

  app.delete('/assistant-memory', handle(async (req: TypedAuthRequest, res) => {
    const id = req.user.id;
    if (members) await members.writeMemory(id, null);
    else writeAssistantMemory(id, null);
    return res.sendStatus(204);
  }));

  app.get('/recommendation-feedback', authenticate, handle(async (req: TypedAuthRequest, res) => {
    const id = req.user.id;
    return res.json(members ? await members.readFeedback(id) : state.feedback[id] || {});
  }));

  app.put('/recommendation-feedback/:id', authenticate, handle(async (
    req: TypedAuthRequest<{ choice?: unknown }, IdParam>, res
  ) => {
    const userId = req.user.id;
    const gameId = Number(req.params.id);
    const raw = req.body?.choice;
    const choice = raw === 'like' || raw === 'less' || raw === 'hide' ? raw : null;
    if (!Number.isInteger(gameId) || gameId < 1 || gameId > 2147483647 ||
        (choice === null && raw !== null)) {
      return res.status(400).json({ message: '請重新選擇推薦偏好。' });
    }
    if (choice && !(await catalog.find(gameId))) return res.status(404).json({ message: '找不到商品。' });
    if (members) {
      await members.setFeedback(userId, gameId, choice);
    } else {
      const next = { ...state.feedback[userId] };
      if (choice) next[gameId] = choice;
      else delete next[gameId];
      persistState({ ...state, feedback: { ...state.feedback, [userId]: next } });
      state.feedback[userId] = next;
    }
    return res.json({ gameId, choice });
  }));

  app.post('/wishlist', authenticate, handle(async (req: TypedAuthRequest<AddWishlistBody>, res: Response) => {
    const userId = req.user.id;
    const { id } = req.body;

    if (members) {
      if (!Number.isInteger(id) || !(await catalog.find(id))) return res.status(400).json({ message: '找不到商品。' });
      return res.json({ message: '已加入收藏', wishlist: await members.wishlist(userId, id) });
    }
    if (!wishlists[userId]) {
      wishlists[userId] = [];
    }
    if (!wishlists[userId].includes(id)) {
      wishlists[userId].push(id);
    }
    persistState(state);
    return res.status(200).json({ message: '已添加到收藏清單', wishlist: wishlists[userId] });
  }));

  app.get(
    '/wishlist',
    authenticate,
    handle(async (req: TypedAuthRequest, res: Response) => {
      const userId = req.user.id;
      const games = await catalog.list(true);
      const gamesInWishlist = (members ? await members.wishlist(userId) : wishlists[userId] || [])
        .map((gameId) => games.find((game) => game.id === gameId))
        .filter(Boolean);
      return res.status(200).json(gamesInWishlist);
    })
  );

  app.delete('/wishlist/:id', authenticate, handle(async (req: TypedAuthRequest<unknown, IdParam>, res: Response) => {
    const userId = req.user.id;
    const gameId = parseInt(req.params.id, 10);
    if (members) {
      if (!Number.isInteger(gameId)) return res.status(400).json({ message: '找不到商品。' });
      return res.json({ message: '已移除收藏', wishlist: await members.wishlist(userId, gameId, true) });
    }
    if (wishlists[userId]) {
      wishlists[userId] = wishlists[userId].filter((id) => id !== gameId);
    }
    persistState(state);
    return res.status(200).json({ message: '已移除收藏', wishlist: wishlists[userId] });
  }));

  app.get('/reviews/:gameId', (req: TypedRequest<unknown, GameIdParam>, res: Response) => {
    const { gameId } = req.params;
    return res.json(reviews[gameId] || []);
  });

  app.post('/reviews', authenticate, (req: TypedAuthRequest<CreateReviewBody>, res: Response) => {
    const { gameId, content } = req.body;
    if (!gameId || !content) {
      return res.status(400).json({ message: '缺少必要資訊' });
    }

    if (!reviews[gameId]) {
      reviews[gameId] = [];
    }

    const newReview = {
      content,
      createdAt: new Date().toISOString(),
      username: req.user.username,
    };
    reviews[gameId].push(newReview);
    persistState(state);
    return res.status(201).json(newReview);
  });
}
