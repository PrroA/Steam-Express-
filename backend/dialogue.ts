import type { GptReplyBody, ShoppingContext } from '../types/backend';
import { acceptModelReply } from './customerServiceReply';

export const greetingPrompt = '你是親切的遊戲店員。用自然繁體中文接話，限一句，不推銷、不提商品或交易，不要自我介紹。';

export function validGreeting(reply: string, last?: string) {
  return acceptModelReply(reply) && reply !== last && reply.length <= 55 &&
    /[一-龥]/.test(reply) && !/價格|付款|訂單|退款|\$|https?:/.test(reply);
}

const lines = {
  hello: ['嗨！今天過得怎麼樣？', '哈囉，最近有在玩什麼嗎？', '嗨，想聊聊遊戲，還是先隨便逛逛？'],
  thanks: ['不客氣，玩得開心！', '能幫上忙就好！', '不客氣，慢慢挑。'],
  bye: ['下次見，祝你玩得開心！', '好，回頭聊！'],
  who: ['我是這裡的遊戲助理。可以陪你挑遊戲，也能幫你查訂單。', '我是商城的 AI 助理，平常幫大家找遊戲、比較版本。'],
  decline: ['好，那就先不挑了。', '沒問題，慢慢來。'],
};

export const vague = /^(?:最近)?(?:不知道玩什麼|有什麼好玩的|推薦遊戲|幫我推薦遊戲|想玩遊戲)$/;
export const styles = ['輕鬆休閒', '挑戰操作', '沉浸劇情'];

export function smallTalk(text: string) {
  if (/^(嗨+|哈囉+|哈嘍|你好呀?|您好|早安|午安|晚安|在嗎|hi+|hey|hello)$/i.test(text)) return 'hello';
  if (/^(好[的啊]?[，, ]*)?(謝謝你?|感謝|多謝|thanks?|謝啦)$/i.test(text)) return 'thanks';
  if (/^(再見|拜拜|掰掰|晚點聊|bye)$/i.test(text)) return 'bye';
  if (/^(你是誰|你能做什麼|你是什麼人)$/.test(text)) return 'who';
  if (/^(不用了?|先不要|算了|沒事|隨便逛逛|只是看看)$/.test(text)) return 'decline';
}

export function variedLine(kind: keyof typeof lines, last?: string) {
  const options = lines[kind].filter(line => line !== last);
  return options[Math.floor(Math.random() * options.length)];
}

export function clarify(text: string, dialogue: GptReplyBody['dialogue'], previous?: ShoppingContext) {
  const pending = dialogue?.pending;
  const yes = /^(好[啊呀的吧]?|可以啊?|行|嗯嗯?|試試看|ok)$/i.test(text);
  const base = previous ?? { preferences: [], gameIds: [], prices: [] };
  if (/^(?:我|今天|最近|我今天)*(?:好|很|有點|太)?累了?$/.test(text)) {
    return { reply: '辛苦了。今天要不要找款可以慢慢玩、不用拚手速的？', pending: 'relax', choices: ['好啊', '先不要'] };
  }
  if (/^(?:我|今天|最近)*(?:好|很|有點)?無聊啊?$/.test(text) || vague.test(text) || (yes && pending === 'style')) {
    return { reply: '今天想放鬆一下、挑戰手感，還是沉浸在故事裡？', pending: 'style', choices: styles };
  }
  if (/^(?:有點難|太難了?|玩不來|打不過)$/.test(text)) {
    return { reply: '那先不拚操作了。要保留原本的條件，換成難度可調的遊戲嗎？', pending: 'easy', choices: ['好啊', '先不要'] };
  }
  if (/^(太貴了?|有點貴|超出預算了?)$/.test(text)) {
    return { reply: '你想把預算抓在多少美元以內？', pending: 'budget', choices: ['$10', '$20', '$30'] };
  }
  if (pending === 'budget') {
    const amount = text.match(/^(?:預算)?\s*\$?(\d{1,4}(?:\.\d{1,2})?)\s*(?:美元|美金|元)?(?:以下|以內)?$/);
    if (amount) return { filters: { preferences: base.preferences, budget: Number(amount[1]) } };
  }
  const style = yes && pending === 'easy' ? '難度可調'
    : yes && pending === 'relax' ? styles[0]
    : /^(?:想|想要)?(?:放鬆|輕鬆|休閒)(?:一下|一點|的)?$/.test(text) ? styles[0]
    : /^(挑戰|想挑戰|難一點)$/.test(text) ? styles[1]
    : /^(故事|劇情|看劇情)$/.test(text) ? styles[2]
    : styles.includes(text) ? text : undefined;
  if (style) {
    const keep = base.preferences.filter(term => !styles.includes(term) && term !== '難度可調');
    return { filters: { preferences: [...new Set([...keep, style === styles[2] ? '劇情' : style])], budget: base.budget } };
  }
  if (yes) return { reply: '好呀，想從哪一類遊戲開始？', pending: 'style', choices: styles };
}
