import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getStoreMock = vi.hoisted(() => vi.fn());

vi.mock('@netlify/blobs', () => ({
  getStore: getStoreMock,
}));

import { getDailyAiBudget, recordAiUsage } from './ai-budget';

beforeEach(() => {
  process.env.NETLIFY_BLOBS_CONTEXT = 'test-context';
  getStoreMock.mockReset();
});

afterEach(() => {
  delete process.env.NETLIFY_BLOBS_CONTEXT;
});

describe('Netlify Blobs 路径', () => {
  it('读取不存在的 key 时不调用可能挂起的 getWithMetadata', async () => {
    const store = {
      get: vi.fn().mockResolvedValue(null),
      getWithMetadata: vi.fn(),
      setJSON: vi.fn(),
    };
    getStoreMock.mockReturnValue(store);

    const status = await getDailyAiBudget();

    expect(status.storage).toBe('netlify');
    expect(status.spentCny).toBe(0);
    expect(store.get).toHaveBeenCalledTimes(1);
    expect(store.getWithMetadata).not.toHaveBeenCalled();
  });

  it('首次记录用量时用 onlyIfNew 创建当天 key', async () => {
    const store = {
      get: vi.fn().mockResolvedValue(null),
      getWithMetadata: vi.fn(),
      setJSON: vi.fn().mockResolvedValue({ modified: true }),
    };
    getStoreMock.mockReturnValue(store);

    const state = await recordAiUsage(
      { promptTokens: 10_000, completionTokens: 1_000 },
      'deepseek-flash',
    );

    expect(state.spentCny).toBeCloseTo(0.028, 6);
    expect(store.getWithMetadata).not.toHaveBeenCalled();
    expect(store.setJSON).toHaveBeenCalledWith(
      expect.stringMatching(/^daily\/\d{4}-\d{2}-\d{2}$/),
      expect.objectContaining({ calls: 1 }),
      { onlyIfNew: true },
    );
  });

  it('已存在的 key 用 ETag 做 CAS 更新', async () => {
    const store = {
      get: vi.fn().mockResolvedValue({ date: '2026-12-28', spentCny: 0.1, calls: 1 }),
      getWithMetadata: vi.fn().mockResolvedValue({
        data: { date: '2026-12-28', spentCny: 0.1, calls: 1 },
        etag: 'etag-1',
      }),
      setJSON: vi.fn().mockResolvedValue({ modified: true }),
    };
    getStoreMock.mockReturnValue(store);

    await recordAiUsage({ promptTokens: 10_000, completionTokens: 1_000 }, 'deepseek-flash');

    expect(store.getWithMetadata).toHaveBeenCalledTimes(1);
    expect(store.setJSON).toHaveBeenCalledWith(
      expect.stringMatching(/^daily\/\d{4}-\d{2}-\d{2}$/),
      expect.objectContaining({ calls: 2 }),
      { onlyIfMatch: 'etag-1' },
    );
  });
});
