import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { FiArrowUpRight, FiChevronLeft, FiChevronRight, FiStar } from 'react-icons/fi';
import type { Game } from '../types/domain';

const genres: Record<string, string> = {
  'Cyberpunk 2077': '科幻 · 開放世界 · 角色扮演',
  'Elden Ring': '黑暗奇幻 · 開放世界 · 動作冒險',
  'Hogwarts Legacy': '魔法 · 開放世界 · 角色扮演',
  'The Witcher 3': '奇幻 · 開放世界 · 角色扮演',
};

export function Carousel({ games }: { games: Game[] }) {
  const [index, setIndex] = useState(0);
  const slides = games.filter(game => game.image && genres[game.name]).slice(0, 4);
  if (!slides.length) return null;
  const current = index % slides.length;
  const game = slides[current];
  const cyber = game.name === 'Cyberpunk 2077';

  return (
    <section className={cyber ? 'spotlight neon' : 'spotlight'} aria-label="精選遊戲">
      <div className="spot-inner shop-width">
        <div className="spot-art" key={game.id}>
          <Image src={game.image} alt="" fill priority sizes="(max-width: 760px) 100vw, 70vw" />
        </div>
        <div className="spot-copy" aria-live="polite">
          <span className="spot-label"><FiStar /> 本週精選</span>
          <h1>{cyber ? <>Cyberpunk <br />2077</> : game.name}</h1>
          <p>{genres[game.name]}</p>
          <Link href={`/game/${game.id}`} className="spot-buy">
            查看遊戲 <FiArrowUpRight /> <strong>{game.price}</strong>
          </Link>
        </div>
        {slides.length > 1 && (
          <div className="spot-controls">
            <button aria-label="上一款" onClick={() => setIndex((current + slides.length - 1) % slides.length)}><FiChevronLeft /></button>
            <button aria-label="下一款" onClick={() => setIndex((current + 1) % slides.length)}><FiChevronRight /></button>
            {slides.map((item, i) => (
              <button key={item.id} className="spot-tab" aria-label={item.name} aria-pressed={current === i} onClick={() => setIndex(i)} />
            ))}
            <span>0{current + 1} / 0{slides.length}</span>
          </div>
        )}
      </div>
    </section>
  );
}
