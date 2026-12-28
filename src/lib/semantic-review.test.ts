import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSemanticReviewPrompt,
  parseSemanticReview,
  reviewWithDeepSeek,
  SemanticReviewError,
} from './semantic-review';

function mockFetchResponse(content: string, status = 200, usage?: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({
      choices: [{ message: { content } }],
      ...(usage === undefined ? {} : { usage }),
    }),
  } as unknown as Response;
}

const okIssue = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  index: 0,
  category: 'tone',
  severity: 'warning',
  message: '语气不一致',
  ...overrides,
});

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  process.env.DEEPSEEK_API_KEY = 'test-key';
  delete process.env.DEEPSEEK_MODEL;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.DEEPSEEK_API_KEY;
  delete process.env.DEEPSEEK_MODEL;
  fetchMock.mockReset();
});

describe('buildSemanticReviewPrompt', () => {
  it('包含 json 与 JSON 示例，user 含 index/id/text', () => {
    const { system, user } = buildSemanticReviewPrompt([{ id: 'a', source: 'こんにちは' }]);
    expect(system).toContain('json');
    expect(system).toContain('{"issues"');
    expect(system).toContain('待审的数据');
    expect(user).toContain('"index"');
    expect(user).toContain('"id"');
    expect(user).toContain('"text"');
  });

  it('明确要求 message 用简体中文、suggestion 用日语', () => {
    const { system } = buildSemanticReviewPrompt([{ source: 'こんにちは' }]);
    expect(system).toContain('message 必须使用简体中文');
    expect(system).toContain('只有 suggestion 使用日语');
    expect(system).toContain('禁止用日语写 message');
  });

  it('user prompt 含检索到的参考规范', () => {
    const { user } = buildSemanticReviewPrompt([{ source: '保存' }]);
    expect(user).toContain('"term-save"');
    expect(user).toContain('参考');
  });
});

describe('parseSemanticReview', () => {
  it('解析合法 JSON', () => {
    const issues = parseSemanticReview(
      '{"issues":[{"index":0,"category":"keigo","severity":"warning","message":"敬语"}]}',
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].category).toBe('keigo');
  });

  it('空内容抛 invalid_response', () => {
    expect(() => parseSemanticReview('')).toThrow(SemanticReviewError);
  });

  it('非法 JSON 抛 invalid_response', () => {
    expect(() => parseSemanticReview('not-json')).toThrow(SemanticReviewError);
  });
});

describe('reviewWithDeepSeek', () => {
  it('成功解析并映射 messageId', async () => {
    fetchMock.mockResolvedValueOnce(
      mockFetchResponse(
        JSON.stringify({ issues: [okIssue({ index: 1, category: 'clarity', severity: 'error', message: '歧义' })] }),
      ),
    );
    const issues = await reviewWithDeepSeek([
      { id: 'a', source: 'x' },
      { id: 'b', source: 'y' },
    ]);
    expect(issues).toHaveLength(1);
    expect(issues[0].index).toBe(1);
    expect(issues[0].messageId).toBe('b');
  });

  it('content 为空时重试一次并成功', async () => {
    fetchMock
      .mockResolvedValueOnce(mockFetchResponse(''))
      .mockResolvedValueOnce(mockFetchResponse(JSON.stringify({ issues: [okIssue()] })));
    const issues = await reviewWithDeepSeek([{ source: 'a' }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(issues).toHaveLength(1);
  });

  it('非法 JSON 重试一次后抛 invalid_response', async () => {
    fetchMock
      .mockResolvedValueOnce(mockFetchResponse('not-json'))
      .mockResolvedValueOnce(mockFetchResponse('still-not-json'));
    await expect(reviewWithDeepSeek([{ source: 'a' }])).rejects.toMatchObject({ code: 'invalid_response' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('过滤越界 index', async () => {
    fetchMock.mockResolvedValueOnce(
      mockFetchResponse(JSON.stringify({ issues: [okIssue({ index: 0 }), okIssue({ index: 5 })] })),
    );
    const issues = await reviewWithDeepSeek([{ source: 'a' }, { source: 'b' }]);
    expect(issues).toHaveLength(1);
    expect(issues[0].index).toBe(0);
  });

  it('缺少 DEEPSEEK_API_KEY 抛 missing_api_key', async () => {
    delete process.env.DEEPSEEK_API_KEY;
    await expect(reviewWithDeepSeek([{ source: 'a' }])).rejects.toMatchObject({ code: 'missing_api_key' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('HTTP 401 抛 api_error 且不重试', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) } as unknown as Response);
    await expect(reviewWithDeepSeek([{ source: 'a' }])).rejects.toMatchObject({ code: 'api_error' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('请求体包含 thinking disabled / json_object / model / max_tokens', async () => {
    fetchMock.mockResolvedValueOnce(mockFetchResponse(JSON.stringify({ issues: [] })));
    await reviewWithDeepSeek([{ source: 'こんにちは' }]);

    const url = fetchMock.mock.calls[0][0];
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const body = JSON.parse(init.body as string);
    const headers = init.headers as Record<string, string>;

    expect(url).toBe('https://api.deepseek.com/chat/completions');
    expect(headers['Authorization']).toBe('Bearer test-key');
    expect(body.model).toBe('deepseek-flash');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.max_tokens).toBe(1600);
    expect(body.stream).toBe(false);
  });

  it('使用 DEEPSEEK_MODEL 覆盖默认模型', async () => {
    process.env.DEEPSEEK_MODEL = 'deepseek-chat';
    fetchMock.mockResolvedValueOnce(mockFetchResponse(JSON.stringify({ issues: [] })));
    await reviewWithDeepSeek([{ source: 'a' }]);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(init.body as string).model).toBe('deepseek-chat');
  });

  it('references 映射为 {id,title}', async () => {
    fetchMock.mockResolvedValueOnce(
      mockFetchResponse(JSON.stringify({ issues: [okIssue({ index: 0, references: ['term-save'] })] })),
    );
    const issues = await reviewWithDeepSeek([{ source: '保存' }]);
    expect(issues[0].references).toEqual([{ id: 'term-save', title: '保存' }]);
  });

  it('未知 references id 被过滤', async () => {
    fetchMock.mockResolvedValueOnce(
      mockFetchResponse(JSON.stringify({ issues: [okIssue({ index: 0, references: ['no-such-id'] })] })),
    );
    const issues = await reviewWithDeepSeek([{ source: '保存' }]);
    expect(issues[0].references).toBeUndefined();
  });

  it('通过 onUsage 返回 token 用量和模型', async () => {
    fetchMock.mockResolvedValueOnce(
      mockFetchResponse(JSON.stringify({ issues: [] }), 200, {
        prompt_tokens: 100,
        completion_tokens: 20,
      }),
    );
    const onUsage = vi.fn();
    await reviewWithDeepSeek([{ source: '保存' }], { onUsage });
    expect(onUsage).toHaveBeenCalledWith(
      { promptTokens: 100, completionTokens: 20 },
      'deepseek-flash',
    );
  });

  it('本次未检索到的既有 id 也被过滤', async () => {
    fetchMock.mockResolvedValueOnce(
      mockFetchResponse(JSON.stringify({ issues: [okIssue({ index: 0, references: ['rule-ellipsis'] })] })),
    );
    const issues = await reviewWithDeepSeek([{ source: '保存' }]);
    expect(issues[0].references).toBeUndefined();
  });

  it('检索总条数上限为 8', () => {
    const messages = [
      '保存', '削除', '設定', '検索', '通知', 'アカウント', 'パスワード', 'ダウンロード',
      'アップロード', 'キャンセル', '確認', '完了', 'エラー', '再試行', '編集', '追加',
      '送信', '閉じる', '戻る', 'ログイン',
    ].map((source) => ({ source }));
    const { retrievedIds } = buildSemanticReviewPrompt(messages);
    expect(retrievedIds.length).toBeLessThanOrEqual(8);
  });
});
