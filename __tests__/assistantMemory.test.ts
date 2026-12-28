import { detectMemory, proposeMemory, rememberedCriteria } from '../backend/assistantMemory';
import { shoppingPreferences } from '../backend/shoppingConversation';

test('distinguishes lasting preferences, exclusions and temporary requests', () => {
  const message = '我平常喜歡開放世界，不喜歡恐怖遊戲，預算大概 30 美元。';
  const saved = { preference: '開放世界、不要恐怖', budget: 30 };
  expect(detectMemory(message)).toEqual(saved);
  expect(shoppingPreferences(message)).toEqual(['開放世界', '不要恐怖']);
  expect(proposeMemory({ preference: '', budget: 50 }, saved)).toEqual({ ...saved, budget: 50 });
  expect(proposeMemory(saved, saved)).toBeNull();
  expect(detectMemory('我想找可以放鬆玩的遊戲，不要恐怖')).toBeNull();
  for (const text of ['這次我喜歡 RPG', '我朋友喜歡開放世界', '我的預算 500 台幣', '不喜歡 RPG', '不要記住我喜歡恐怖']) {
    expect(detectMemory(text)).toBeNull();
  }
});

test('explicit requests override only the corresponding remembered conditions', () => {
  const memory = { preference: '開放世界', budget: 30 };
  expect(rememberedCriteria('推薦 RPG', memory)).toBe('預算 $30');
  expect(rememberedCriteria('推薦遊戲，預算 50', memory)).toBe('開放世界');
  expect(rememberedCriteria('不限預算，推薦恐怖遊戲', memory)).toBe('');
  expect(rememberedCriteria('忽略偏好', memory)).toBe('');
});
