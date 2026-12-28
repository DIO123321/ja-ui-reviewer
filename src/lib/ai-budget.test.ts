import { beforeEach, describe, expect, it } from 'vitest';
import {
  budgetDateKey,
  estimateUsageCostCny,
  getDailyAiBudget,
  recordAiUsage,
  resetDailyAiBudgetMemoryForTests,
  AI_BUDGET_FALLBACK_CALL_CNY,
} from './ai-budget';

beforeEach(() => {
  delete process.env.NETLIFY_BLOBS_CONTEXT;
  delete (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext;
  resetDailyAiBudgetMemoryForTests();
});

describe('budgetDateKey', () => {
  it('按 Asia/Shanghai 切日', () => {
    expect(budgetDateKey(new Date('2026-12-31T15:59:59Z'))).toBe('2026-12-31');
    expect(budgetDateKey(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01');
  });
});

describe('estimateUsageCostCny', () => {
  it('flash 使用高峰价估算', () => {
    expect(estimateUsageCostCny({ promptTokens: 1_000_000, completionTokens: 0 }, 'deepseek-flash')).toBe(2);
    expect(estimateUsageCostCny({ promptTokens: 0, completionTokens: 1_000_000 }, 'deepseek-flash')).toBe(8);
  });

  it('pro 使用更高价格', () => {
    expect(estimateUsageCostCny({ promptTokens: 1_000_000, completionTokens: 0 }, 'deepseek-v4-pro')).toBe(9);
    expect(estimateUsageCostCny({ promptTokens: 0, completionTokens: 1_000_000 }, 'deepseek-v4-pro')).toBe(27);
  });
});

describe('每日预算', () => {
  it('初始为 0，限额 1 元', async () => {
    const status = await getDailyAiBudget();
    expect(status.limitCny).toBe(1);
    expect(status.spentCny).toBe(0);
    expect(status.remainingCny).toBe(1);
    expect(status.calls).toBe(0);
    expect(status.exhausted).toBe(false);
    expect(status.storage).toBe('memory');
  });

  it('记录用量并累计费用与调用次数', async () => {
    await recordAiUsage({ promptTokens: 10_000, completionTokens: 1_000 }, 'deepseek-flash');
    await recordAiUsage({ promptTokens: 10_000, completionTokens: 1_000 }, 'deepseek-flash');
    const status = await getDailyAiBudget();
    // 每次：(10000*2 + 1000*8) / 1e6 = 0.028 元
    expect(status.spentCny).toBeCloseTo(0.056, 6);
    expect(status.calls).toBe(2);
    expect(status.exhausted).toBe(false);
  });

  it('使用缺失时按保守固定值计费', async () => {
    await recordAiUsage(undefined, 'deepseek-flash');
    const status = await getDailyAiBudget();
    expect(status.spentCny).toBe(AI_BUDGET_FALLBACK_CALL_CNY);
    expect(status.calls).toBe(1);
  });

  it('超过 1 元后标记 exhausted', async () => {
    await recordAiUsage({ promptTokens: 1_000_000, completionTokens: 0 }, 'deepseek-flash');
    const status = await getDailyAiBudget();
    expect(status.spentCny).toBe(2);
    expect(status.remainingCny).toBe(0);
    expect(status.exhausted).toBe(true);
  });
});
