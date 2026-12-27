import { describe, expect, it } from 'vitest';
import { parseReviewRequest } from './review-request';

describe('parseReviewRequest', () => {
  it('空数组返回失败', () => {
    expect(parseReviewRequest({ messages: [] }).ok).toBe(false);
  });

  it('空 source 返回失败', () => {
    expect(parseReviewRequest({ messages: [{ source: '' }] }).ok).toBe(false);
  });

  it('纯空白 source 返回失败', () => {
    expect(parseReviewRequest({ messages: [{ source: '   ' }] }).ok).toBe(false);
    expect(parseReviewRequest({ messages: [{ source: '　' }] }).ok).toBe(false);
  });

  it('合法输入返回成功', () => {
    const r = parseReviewRequest({ messages: [{ id: 'a', source: 'こんにちは', maxLength: 10 }] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.messages).toHaveLength(1);
      expect(r.messages[0].source).toBe('こんにちは');
    }
  });

  it('超过 20 条返回失败', () => {
    const messages = Array.from({ length: 21 }, () => ({ source: 'あ' }));
    expect(parseReviewRequest({ messages }).ok).toBe(false);
  });

  it('单条超过 2000 字符返回失败', () => {
    expect(parseReviewRequest({ messages: [{ source: 'あ'.repeat(2001) }] }).ok).toBe(false);
  });

  it('总字符数超过 8000 返回失败', () => {
    const messages = Array.from({ length: 20 }, () => ({ source: 'あ'.repeat(401) }));
    expect(parseReviewRequest({ messages }).ok).toBe(false);
  });
});
