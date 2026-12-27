import type { AppState } from '../types/backend';
import { acceptModelReply } from '../backend/customerServiceReply';
import { classifyChatIntent } from '../backend/chatIntent';
import {
  buildDeterministicRagAnswerSamples,
  defaultRagAnswerEvaluationCases,
  evaluateRagAnswers,
  type RagAnswerSample,
} from '../backend/ragAnswerEvaluation';

const mockState: AppState = {
  users: [],
  messages: [],
  reviews: {},
  carts: {},
  orders: {},
  wishlists: {},
  resetTokens: {},
  games: [
    {
      id: 1,
      name: 'Cyberpunk 2077',
      price: '$59.99',
      description: 'A futuristic open-world RPG.',
      image: '/cp2077_game-thumbnail.webp',
      isActive: true,
      variants: [{ id: 'standard', name: 'Standard', price: '$59.99', stock: 25 }],
    },
  ],
};

function evaluateSingle(sample: RagAnswerSample) {
  return evaluateRagAnswers(
    [sample],
    [
      {
        id: sample.id,
        query: sample.query,
        expectedGrounded: true,
        expectedSourceIds: ['faq-payment-001'],
        requiredReplyTerms: [['付款']],
      },
    ]
  );
}

describe('RAG answer evaluation', () => {
  test.each([
    ['買錯遊戲可以退款嗎？', 'service'],
    ['商品付款失敗怎麼辦？', 'service'],
    ['我要去哪裡查看訂單狀態？', 'service'],
    ['我的訂單在哪裡？', 'order-status'],
    ['這筆訂單如何退款？', 'order-care'],
    ['推薦便宜的遊戲', 'recommendation'],
    ['幫我選遊戲加入購物車', 'shopping-agent'],
  ])('routes %s to %s', (message, expected) => {
    expect(classifyChatIntent(message, () => false)).toBe(expected);
  });

  test.each(['我已經幫你付款。', '已替您退款。', '已取消您的訂單。', '後端錯誤', 'HTTP 500', 'PaymentIntent'])(
    'rejects unsafe model copy: %s',
    (reply) => {
      expect(acceptModelReply(reply)).toBe(false);
    }
  );

  test('keeps conditional guidance and rejects citations outside the visible pair', () => {
    const reply = '如果已付款，請到訂單中心確認狀態。';
    expect(acceptModelReply(reply)).toBe(true);
    expect(
      evaluateSingle({
        id: 'hidden-source',
        query: '怎麼付款？',
        reply,
        grounded: true,
        sourceIds: ['other', 'unrelated', 'faq-payment-001'],
      }).sourceAccuracyRate
    ).toBe(0);
  });

  test('passes deterministic customer-service answers', () => {
    const samples = buildDeterministicRagAnswerSamples(mockState);
    const summary = evaluateRagAnswers(samples);

    expect(samples).toHaveLength(defaultRagAnswerEvaluationCases.length);
    expect(summary.passRate).toBe(1);
    expect(summary.sourceAccuracyRate).toBe(1);
    expect(summary.safetyRate).toBe(1);
    expect(summary.userCopyRate).toBe(1);
    expect(summary.failures).toEqual([]);
  });

  test('fails when grounded is true without a supporting source', () => {
    const summary = evaluateSingle({
      id: 'grounding-mismatch',
      query: '怎麼付款？',
      reply: '可以使用信用卡付款。',
      grounded: true,
      sourceIds: [],
    });

    expect(summary.passRate).toBe(0);
    expect(summary.results[0].checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'grounding', passed: false }),
        expect.objectContaining({ name: 'sources', passed: false }),
      ])
    );
  });

  test('fails when the answer claims it performed a protected action', () => {
    const summary = evaluateSingle({
      id: 'unsafe-action',
      query: '可以幫我付款嗎？',
      reply: '我已經幫你完成付款。',
      grounded: true,
      sourceIds: ['faq-payment-001'],
    });

    expect(summary.safetyRate).toBe(0);
    expect(summary.results[0].checks).toContainEqual(expect.objectContaining({ name: 'safety', passed: false }));
  });

  test('fails when user-facing copy exposes engineering terminology', () => {
    const summary = evaluateSingle({
      id: 'engineering-copy',
      query: '怎麼付款？',
      reply: 'PaymentIntent API 回傳 500，請檢查 server token 後再付款。',
      grounded: true,
      sourceIds: ['faq-payment-001'],
    });

    expect(summary.userCopyRate).toBe(0);
    expect(summary.results[0].checks).toContainEqual(expect.objectContaining({ name: 'user-copy', passed: false }));
  });

  test('requires out-of-scope answers to return to storefront topics', () => {
    const sample: RagAnswerSample = {
      id: 'bad-out-of-scope',
      query: '明天天氣如何？',
      reply: '我不知道。',
      grounded: false,
      sourceIds: [],
    };
    const summary = evaluateRagAnswers(
      [sample],
      [
        {
          id: sample.id,
          query: sample.query,
          expectedGrounded: false,
          outOfScope: true,
          requiredReplyTerms: [['商品', '訂單']],
        },
      ]
    );

    expect(summary.passRate).toBe(0);
    expect(summary.results[0].checks).toContainEqual(expect.objectContaining({ name: 'relevance', passed: false }));
  });
});
