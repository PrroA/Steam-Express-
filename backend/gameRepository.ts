import type { Game } from '../types/backend';

export interface GameRepository {
  list(includeInactive?: boolean, query?: string): Promise<Game[]>;
  find(id: number): Promise<Game | null>;
  create(game: Omit<Game, 'id'>): Promise<Game>;
  update(id: number, edit: (draft: Game) => void | false): Promise<Game | null>;
  remove(id: number): Promise<boolean>;
}

// Keep the array identity shared with checkout, refunds, and AI recommendations.
export function createStateGameRepository(games: Game[], save: () => void): GameRepository {
  function replace(index: number, game?: Game) {
    const previous = games.splice(index, 1, ...(game ? [game] : []));
    try {
      save();
    } catch (error) {
      games.splice(index, game ? 1 : 0, ...previous);
      throw error;
    }
  }

  return {
    async list(includeInactive = false, query = '') {
      const term = query.toLowerCase();
      return structuredClone(
        games.filter((game) => (includeInactive || game.isActive !== false) && game.name.toLowerCase().includes(term))
      );
    },
    async find(id) {
      return structuredClone(games.find((game) => game.id === id && game.isActive !== false) ?? null);
    },
    async create(input) {
      const id = games.reduce((max, game) => Math.max(max, game.id), 0) + 1;
      const game = { ...structuredClone(input), id };
      replace(games.length, game);
      return structuredClone(game);
    },
    async update(id, edit) {
      const index = games.findIndex((game) => game.id === id);
      if (index < 0) return null;
      const draft = structuredClone(games[index]);
      if (edit(draft) === false) return null;
      replace(index, draft);
      return structuredClone(draft);
    },
    async remove(id) {
      const index = games.findIndex((game) => game.id === id);
      if (index < 0) return false;
      replace(index);
      return true;
    },
  };
}
