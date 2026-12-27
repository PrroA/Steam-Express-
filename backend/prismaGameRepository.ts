import type { Prisma, PrismaClient } from '@prisma/client';
import type { Game } from '../types/backend';
import type { GameRepository } from './gameRepository';

const include = { variants: { orderBy: { position: 'asc' } } } as const;
type Row = Prisma.GameGetPayload<{ include: typeof include }>;
const dollars = (amount: number) => '$' + (amount / 100).toFixed(2);

function cents(value: string) {
  if (!/^\$?\d+(?:\.\d{1,2})?$/.test(value)) throw new Error('Invalid USD price');
  return Math.round(Number(value.replace('$', '')) * 100);
}

export function decode(row: Row): Game {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    image: row.image,
    isActive: row.isActive,
    price: dollars(row.priceCents),
    variants: row.variants.map(({ id, name, priceCents, stock }) => ({ id, name, stock, price: dollars(priceCents) })),
  };
}

function encode(game: Omit<Game, 'id'>) {
  return {
    name: game.name,
    description: game.description,
    image: game.image,
    isActive: game.isActive ?? true,
    priceCents: cents(game.price),
    variants: {
      create: (game.variants ?? []).map(({ id, name, stock, price }, position) => ({
        id,
        name,
        stock,
        position,
        priceCents: cents(price),
      })),
    },
  };
}

export function createPrismaGameRepository(client: PrismaClient): GameRepository {
  return {
    async list(includeInactive = false, query = '') {
      const rows = await client.game.findMany({
        where: {
          isActive: includeInactive ? undefined : true,
          name: { contains: query.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' },
        },
        orderBy: { id: 'asc' },
        include,
      });
      return rows.map(decode);
    },
    async find(id) {
      const row = await client.game.findFirst({ where: { id, isActive: true }, include });
      return row ? decode(row) : null;
    },
    async create(input) {
      return decode(await client.game.create({ data: encode(input), include }));
    },
    async update(id, edit) {
      return client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM games WHERE id = ${id} FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM game_variants WHERE game_id = ${id} FOR UPDATE`;
        const row = await tx.game.findUnique({ where: { id }, include });
        if (!row) return null;
        const draft = decode(row);
        if (edit(draft) === false) return null;
        const { variants, ...fields } = encode(draft);
        await tx.gameVariant.deleteMany({ where: { gameId: id, id: { notIn: variants.create.map((v) => v.id) } } });
        for (const variant of variants.create) {
          await tx.gameVariant.upsert({
            where: { gameId_id: { gameId: id, id: variant.id } },
            create: { ...variant, gameId: id },
            update: variant,
          });
        }
        return decode(await tx.game.update({ where: { id }, data: fields, include }));
      });
    },
    async remove(id) {
      return client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM games WHERE id = ${id} FOR UPDATE`;
        await tx.gameVariant.deleteMany({ where: { gameId: id } });
        return (await tx.game.deleteMany({ where: { id } })).count === 1;
      });
    },
  };
}
