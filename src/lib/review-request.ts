// POST /api/review 的请求体校验，抽成纯函数便于单测。
import { z } from 'zod';
import type { UIMessage } from './reviewer';

export const reviewRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        id: z.string().optional(),
        source: z.string().refine((s) => s.trim().length > 0),
        maxLength: z.number().optional(),
      }),
    )
    .min(1)
    .max(20),
});

export type ParseReviewRequestResult =
  | { ok: true; messages: UIMessage[] }
  | { ok: false; error: string };

export function parseReviewRequest(body: unknown): ParseReviewRequestResult {
  const parsed = reviewRequestSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: '请求参数不合法' };
  }

  const messages = parsed.data.messages;
  let total = 0;
  for (const m of messages) {
    const len = [...m.source].length;
    if (len > 2000) {
      return { ok: false, error: '每条文案不超过 2000 字符' };
    }
    total += len;
  }
  if (total > 8000) {
    return { ok: false, error: '总字符数不超过 8000' };
  }

  return { ok: true, messages };
}
