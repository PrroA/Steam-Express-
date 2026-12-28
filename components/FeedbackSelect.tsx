import { feedbackLabels, type Choice } from '../backend/recommendationFeedback';
import type { FeedbackControls } from '../hooks/useRecommendationFeedback';

export function FeedbackSelect({ gameId, name, controls }: {
  gameId: number;
  name: string;
  controls: FeedbackControls;
}) {
  if (!controls.ready) return null;
  const selected = controls.feedback[gameId];
  return (
    <select
      aria-label={name + ' 的推薦偏好'}
      className="ml-2 mt-2 rounded border border-slate-600 bg-[#101d2a] px-2 py-1 text-xs text-sky-100"
      value={selected || ''}
      disabled={controls.pending}
      onChange={event => controls.change(gameId, (event.target.value || null) as Choice | null)}
    >
      <option value="">{selected ? '取消回饋' : '推薦偏好'}</option>
      {Object.entries(feedbackLabels).map(([value, label]) =>
        <option key={value} value={value}>{label}</option>
      )}
    </select>
  );
}
