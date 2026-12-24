import { GameCard } from '../GameCard';
import type { Game } from '../../types/domain';
import type { AiRecommendationItem } from '../../services/aiRecommendationService';

interface AiRecommendationSectionProps {
  items: AiRecommendationItem[];
  comparedIds: number[];
  onToggleCompare: (id: number) => void;
  onQuickView?: (game: Game) => void;
}

export function AiRecommendationSection({
  items,
  comparedIds,
  onToggleCompare,
  onQuickView,
}: AiRecommendationSectionProps) {
  if (!items.length) return null;

  return (
    <section className="mt-12 border-t border-white/10 pt-8">
      <div className="mb-4">
        <p className="text-xs font-bold tracking-[0.16em] text-[#ffe51e]">AI 推薦</p>
        <h2 className="mt-1 text-2xl font-black text-[#fafafa]">為你挑選</h2>

      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <div key={`ai-recommend-${item.game.id}`} className="space-y-2">
            <GameCard
              game={item.game}
              onQuickView={onQuickView}
              onToggleCompare={onToggleCompare}
              isCompared={comparedIds.includes(item.game.id)}
            />
            <div className="py-2">

              {item.reasons.map((reason) => (
                <p key={reason} className="mt-1 text-xs text-[#ffe51e]">
                  {reason}
                </p>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
