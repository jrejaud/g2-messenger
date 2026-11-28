// The lens's AI features, called straight from the phone with the user's own Anthropic key: quick-reply
// drafts, "say what you mean" rewrites, group catch-up, the channel digest and translation.
import Anthropic from '@anthropic-ai/sdk';
import type { Ai } from '../lens/app';
import type { Message } from '../core/types';

export const AI_MODEL = 'claude-opus-5-5';

/** A chat as plain lines the model reads: "Marco: text" / "Me: text". */
export function transcriptOf(history: Message[], max = 40): string {
  return history
    .slice(-max)
    .map((m) => {
      const body = m.kind === 'text' ? m.text : `[${m.kind}${m.text ? `: ${m.text}` : ''}]`;
      return `${m.mine ? 'Me' : m.sender || 'Them'}: ${body}`;
    })
    .join('\n');
}

const LENS_RULE =
  'The text is shown on smart glasses: plain text only, no emoji, no markdown, no quotes around it.';

export class ClaudeAi implements Ai {
  private client: Anthropic;

  constructor(apiKey: string, private model = AI_MODEL) {
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 30_000 });
  }

  private async text(system: string, user: string, maxTokens = 600): Promise<string> {
    const r = await this.client.messages.create({
      model: this.model,
      max_tokens: maxTokens,
      output_config: { effort: 'low' },
      system,
      messages: [{ role: 'user', content: user }],
    });
    if (r.stop_reason === 'refusal') throw new Error('refused');
    return r.content
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('')
      .trim();
  }

  private async json<T>(system: string, user: string, schema: Record<string, unknown>): Promise<T> {
    const r = await this.client.messages.create({
      model: this.model,
      max_tokens: 1200,
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      system,
      messages: [{ role: 'user', content: user }],
    });
    if (r.stop_reason === 'refusal') throw new Error('refused');
    const raw = r.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    return JSON.parse(raw) as T;
  }

  async drafts(chatTitle: string, history: Message[]): Promise<string[]> {
    const out = await this.json<{ replies: string[] }>(
      `You draft replies for the user in a chat with ${chatTitle}. Write three short replies (under 8 words each) the user might send next, in the user's own casual tone and the chat's language, each a different intent (yes / a delay or alternative / no). ${LENS_RULE}`,
      transcriptOf(history),
      { type: 'object', properties: { replies: { type: 'array', items: { type: 'string' } } }, required: ['replies'], additionalProperties: false },
    );
    return out.replies.map((r) => r.trim()).filter(Boolean).slice(0, 3);
  }

  async write(chatTitle: string, history: Message[], said: string): Promise<string> {
    return this.text(
      `You write the user's next message in a chat with ${chatTitle}, from what they said they want to say. Match the chat's language and the user's tone; keep it short and natural, one or two sentences. Reply with the message only. ${LENS_RULE}`,
      `Chat so far:\n${transcriptOf(history)}\n\nWhat I want to say: ${said}`,
    );
  }

  async catchup(chatTitle: string, history: Message[]): Promise<string> {
    return this.text(
      `Summarise what the user missed in the group chat "${chatTitle}" in at most 3 short sentences, about 45 words: who said or decided what, and anything asked of the user. Use first names. ${LENS_RULE}`,
      transcriptOf(history, 80),
      300,
    );
  }

  async digest(channels: { chatId: string; title: string; posts: Message[] }[]): Promise<{ chatId: string; title: string; line: string }[]> {
    const out = await this.json<{ items: { index: number; line: string }[] }>(
      `For each Telegram channel, write one line of at most 7 words with the most useful news from its recent posts. ${LENS_RULE}`,
      channels.map((c, i) => `#${i} ${c.title}\n${transcriptOf(c.posts, 10)}`).join('\n\n'),
      {
        type: 'object',
        properties: { items: { type: 'array', items: { type: 'object', properties: { index: { type: 'integer' }, line: { type: 'string' } }, required: ['index', 'line'], additionalProperties: false } } },
        required: ['items'],
        additionalProperties: false,
      },
    );
    return out.items
      .map((it) => {
        const c = channels[it.index];
        return c ? { chatId: c.chatId, title: c.title, line: it.line.trim() } : null;
      })
      .filter((x): x is { chatId: string; title: string; line: string } => !!x);
  }

  async emoji(said: string, choices: string[]): Promise<string | null> {
    const out = await this.json<{ emoji: string }>(
      `The user reacts to a chat message by saying what they feel. Pick the ONE emoji from this list that best matches what they said: ${choices.join(" ")}. Reply with an emoji from the list only.`,
      said,
      { type: "object", properties: { emoji: { type: "string", enum: choices } }, required: ["emoji"], additionalProperties: false },
    );
    return choices.includes(out.emoji) ? out.emoji : null;
  }

  async translate(text: string): Promise<string> {
    return this.text(`Translate the message into English. If it is already English, return it unchanged. Reply with the translation only. ${LENS_RULE}`, text, 400);
  }
}
