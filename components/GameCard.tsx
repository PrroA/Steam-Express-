import { FiCheck, FiPlus } from 'react-icons/fi';
import Image from 'next/image';
import Link from 'next/link';
import type { Game } from '../types/domain';

interface GameCardProps {
  game: Game;
  onQuickView?: (game: Game) => void;
  onToggleCompare?: (id: number) => void;
  isCompared?: boolean;
}

export function GameCard({ game, onQuickView, onToggleCompare, isCompared = false }: GameCardProps) {
  return (
    <article className="shop-card">
      <Link href={`/game/${game.id}`}>
        <div className="shop-cover">
          <Image src={game.image || '/vercel.svg'} alt="" fill
            sizes="(max-width: 640px) 50vw, (max-width: 980px) 33vw, 300px" />
        </div>
        <h3>{game.name}</h3>
        <span className="sr-only">查看商品</span>
        <strong>{game.price}</strong>
      </Link>
      {onQuickView && <button onClick={() => onQuickView(game)}>快速瀏覽</button>}
      {onToggleCompare && (
        <button className="shop-compare" aria-pressed={isCompared}
          onClick={() => onToggleCompare(game.id)}>
          {isCompared ? <FiCheck /> : <FiPlus />}
          {isCompared ? '已加入比較' : '加入比較'}
        </button>
      )}
    </article>
  );
}
