import { getJourneyEvents, trackJourneyEvent } from '../utils/journeyTracker';
import { memberStorageKey } from '../utils/authToken';

test('shopping history is scoped to member and store, never the old shared key', () => {
  const login = (id: number, version?: number) =>
    localStorage.setItem('token', 'header.' + btoa(JSON.stringify({ id, version })) + '.signature');
  localStorage.clear();
  localStorage.setItem('journeyTimelineEvents', '[{"title":"shared"}]');
  login(1);
  expect(getJourneyEvents()).toEqual([]);
  trackJourneyEvent({ type: 'view_game', title: 'Portal 2' });
  const key = memberStorageKey('recentlyViewedGames');
  login(2);
  expect(getJourneyEvents()).toEqual([]);
  expect(memberStorageKey('recentlyViewedGames')).not.toBe(key);
  login(1, 0);
  expect(getJourneyEvents()).toEqual([]);
  localStorage.removeItem('token');
  expect(getJourneyEvents()).toEqual([]);
  login(1);
  expect(getJourneyEvents()[0].title).toBe('Portal 2');
  localStorage.clear();
});
