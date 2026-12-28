import { useState } from 'react';
import type { Game } from '../../types/domain';
import { buildClientPreferenceProfile } from '../../utils/aiPreferenceProfile';
import { generateBrowserBuyingAdvice, type BuyingAdvice } from '../../utils/browserBuyingAdvice';
import { AiSourceBadge } from '../ui/AiSourceBadge';

type Advice = Pick<BuyingAdvice, 'summary' | 'reasons' | 'concerns' | 'evidence'> & {
  source: BuyingAdvice['source'] | 'openai';
  bestEdition?: string;
};

async function getAdvice(game: Game): Promise<Advice> {
  const userProfile = buildClientPreferenceProfile(game);
  const local = await generateBrowserBuyingAdvice(game, userProfile);
  if (local.source === 'browser-ai') return local;
  try {
    const response = await fetch('/api/ai-product-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product: game, userProfile }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return local;
    const data = await response.json();
    if (!data.buyingTip || !Array.isArray(data.fitFor) || !Array.isArray(data.notFor)) return local;
    return {
      source: data.source, summary: data.buyingTip,
      reasons: data.fitFor, concerns: data.notFor,
      evidence: [...(data.highlights ?? []), ...local.evidence],
    };
  } catch {
    return local;
  }
}

export function AiProductSummary({ game }: { game: Game }) {
  return <ProductDecision key={JSON.stringify([game.id, game.price, game.variants, game.description])} game={game} />;
}

function ProductDecision({ game }: { game: Game }) {
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);

  async function toggle() {
    setOpen(!open);
    if (open || advice || loading) return;
    setLoading(true);
    try {
      setAdvice(await getAdvice(game));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section data-testid="ai-product-summary" className="text-zinc-100">
      <button type="button" data-testid="ai-buying-advice-button" aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 text-left font-bold hover:text-yellow-300"
        onClick={toggle}>
        這款遊戲適合我嗎？
        <span className="text-sm font-normal text-sky-300">{open ? '收起' : '查看建議'}</span>
      </button>
      {open && loading && <p className="mt-3 text-sm" role="status">正在整理購買建議…</p>}
      {open && advice && (
        <div data-testid="ai-buying-advice-result" className="mt-3 space-y-3 text-sm leading-6">
          <p>{advice.summary}</p>
          {advice.reasons.length > 0 && <p>適合：{advice.reasons.slice(0, 2).join('、')}</p>}
          {advice.concerns.length > 0 && <p>留意：{advice.concerns[0]}</p>}
          {advice.bestEdition && <p>建議版本：{advice.bestEdition}</p>}
          <details>
            <summary className="cursor-pointer text-zinc-300">判斷依據</summary>
            <ul className="my-2 list-inside list-disc">
              {[...new Set(advice.evidence)].map(item => <li key={item}>{item}</li>)}
            </ul>
            <AiSourceBadge source={advice.source} />
          </details>
        </div>
      )}
    </section>
  );
}
