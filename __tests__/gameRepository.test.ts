/** @jest-environment node */
import { createStateGameRepository } from '../backend/gameRepository';
import type { Game } from '../types/backend';

const sample = {
  name: 'Demo_100%',
  image: '/test',
  description: 'Test',
  price: '$4.50',
  isActive: true,
  variants: [{ id: 'standard', name: 'Standard', price: '$4.50', stock: 5 }],
};

test('catalog shares live stock but isolates draft edits and rolls back failed saves', async () => {
  const games: Game[] = [{ ...sample, id: 9 }];
  const save = jest.fn();
  const repo = createStateGameRepository(games, save);
  const game = await repo.create(sample);
  expect(game.id).toBe(10);
  games[1].variants![0].stock--;
  const result = await repo.find(10);
  expect(result?.variants?.[0].stock).toBe(4);
  result!.variants![0].stock = 0;
  expect(games[1].variants![0].stock).toBe(4);
  expect(await repo.update(10, () => false)).toBeNull();
  expect(save).toHaveBeenCalledTimes(1);
  save.mockImplementation(() => {
    throw new Error('write failed');
  });
  await expect(
    repo.update(10, (draft) => {
      draft.variants![0].stock = 1;
    })
  ).rejects.toThrow('write failed');
  await expect(repo.remove(9)).rejects.toThrow('write failed');
  await expect(repo.create(sample)).rejects.toThrow('write failed');
  expect(games.map((item) => item.id)).toEqual([9, 10]);
  expect(games[1].variants![0].stock).toBe(4);
});
