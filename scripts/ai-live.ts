// Live check of the lens AI features against staged demo chats (no real chats leave the machine).
// node --experimental-transform-types scripts/ai-live.ts   (ANTHROPIC_API_KEY in env)
import { ClaudeAi } from '../src/ai/claude.ts';
import { DemoSource } from '../src/sources/demo.ts';

const ai = new ClaudeAi(process.env.ANTHROPIC_API_KEY ?? '');
const demo = new DemoSource();
const marco = demo.messagesNow('marco');
const crew = demo.messagesNow('crew');
const t = async <T>(name: string, f: () => Promise<T>) => {
  const t0 = Date.now();
  try { const r = await f(); console.log(`${name} (${Date.now() - t0} ms):`, JSON.stringify(r)); }
  catch (e) { console.log(`${name} FAILED (${Date.now() - t0} ms):`, String(e).slice(0, 300)); }
};
await t('drafts', () => ai.drafts('Marco', marco));
await t('write', () => ai.write('Marco', marco, 'tell him I am on my way and I saved him a seat in front'));
await t('catchup', () => ai.catchup('Hackathon crew', crew));
await t('translate', () => ai.translate('Mang kính theo nhé, mình muốn thử'));
await t('digest', () => ai.digest(['ch-even', 'ch-city'].map((id) => ({ chatId: id, title: id, posts: demo.messagesNow(id) }))));
