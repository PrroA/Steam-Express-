import { rememberedCriteria } from '../backend/assistantMemory';

test('explicit requests override only the corresponding remembered conditions', () => {
  const memory = { preference: '開放世界', budget: 30 };
  expect(rememberedCriteria('推薦 RPG', memory)).toBe('預算 $30');
  expect(rememberedCriteria('推薦遊戲，預算 50', memory)).toBe('開放世界');
  expect(rememberedCriteria('不限預算，推薦恐怖遊戲', memory)).toBe('');
  expect(rememberedCriteria('忽略偏好', memory)).toBe('');
});
