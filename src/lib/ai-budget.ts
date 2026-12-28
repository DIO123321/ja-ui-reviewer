// 每日 AI 预算保护。
// 生产环境用 Netlify Blobs（强一致、按上海日期分 key）持久化；本地测试/开发没有 Blobs 上下文时用进程内 Map。
// 费用按 DeepSeek 高峰价保守估算（不使用缓存折扣），宁可少花，不要超支。
import { getStore, type Store } from '@netlify/blobs';
import type { TokenUsage } from './semantic-review';

export const DAILY_AI_BUDGET_CNY = 1;
export const AI_BUDGET_TIME_ZONE = 'Asia/Shanghai';
export const AI_BUDGET_FALLBACK_CALL_CNY = 0.02;

const BUDGET_STORE_NAME = 'ja-ui-reviewer-budget';
const STATE_PREFIX = 'daily/';
const MAX_WRITE_ATTEMPTS = 5;
const BLOB_TIMEOUT_MS = 3_000;

// DeepSeek 2026-12 价格（元 / 百万 tokens，高峰时段）：
// deepseek-flash: 输入 2，输出 8；deepseek-v4-pro: 输入 9，输出 27。
// 缓存命中更便宜，这里故意不扣缓存折扣，作为成本上限。
const MODEL_PRICES: Record<'flash' | 'pro', { input: number; output: number }> = {
  flash: { input: 2, output: 8 },
  pro: { input: 9, output: 27 },
};

export interface DailyAiBudgetState {
  date: string;
  spentCny: number;
  calls: number;
}

export interface DailyAiBudgetStatus extends DailyAiBudgetState {
  limitCny: number;
  remainingCny: number;
  exhausted: boolean;
  storage: 'netlify' | 'memory';
}

type BudgetGlobal = typeof globalThis & {
  __jaUiReviewerBudget?: Map<string, DailyAiBudgetState>;
};

function memoryStore(): Map<string, DailyAiBudgetState> {
  const global = globalThis as BudgetGlobal;
  if (!global.__jaUiReviewerBudget) global.__jaUiReviewerBudget = new Map();
  return global.__jaUiReviewerBudget;
}

function blobsContextAvailable(): boolean {
  const global = globalThis as typeof globalThis & { netlifyBlobsContext?: unknown };
  return Boolean(process.env.NETLIFY_BLOBS_CONTEXT || global.netlifyBlobsContext);
}

function blobStore(): Store | null {
  if (!blobsContextAvailable()) return null;
  return getStore({ name: BUDGET_STORE_NAME, consistency: 'strong' });
}

function stateKey(date: string): string {
  return `${STATE_PREFIX}${date}`;
}

function withBlobTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}超时`)), BLOB_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function emptyState(date: string): DailyAiBudgetState {
  return { date, spentCny: 0, calls: 0 };
}

function roundCny(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function normalizeState(value: unknown, date: string): DailyAiBudgetState {
  if (!value || typeof value !== 'object') return emptyState(date);
  const raw = value as { spentCny?: unknown; calls?: unknown };
  const spentCny =
    typeof raw.spentCny === 'number' && Number.isFinite(raw.spentCny) && raw.spentCny >= 0
      ? raw.spentCny
      : 0;
  const calls =
    typeof raw.calls === 'number' && Number.isFinite(raw.calls) && raw.calls >= 0
      ? Math.floor(raw.calls)
      : 0;
  return { date, spentCny, calls };
}

/** 以 Asia/Shanghai 的日历日作为预算日。 */
export function budgetDateKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: AI_BUDGET_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** 估算一次模型请求的费用（人民币）。 */
export function estimateUsageCostCny(usage: TokenUsage, model: string): number {
  const isPro = /pro/i.test(model);
  const prices = isPro ? MODEL_PRICES.pro : MODEL_PRICES.flash;
  const promptTokens = Math.max(0, usage.promptTokens);
  const completionTokens = Math.max(0, usage.completionTokens);
  return (promptTokens * prices.input + completionTokens * prices.output) / 1_000_000;
}

function toStatus(
  state: DailyAiBudgetState,
  storage: DailyAiBudgetStatus['storage'],
): DailyAiBudgetStatus {
  const spentCny = roundCny(state.spentCny);
  return {
    date: state.date,
    limitCny: DAILY_AI_BUDGET_CNY,
    spentCny,
    remainingCny: roundCny(Math.max(0, DAILY_AI_BUDGET_CNY - spentCny)),
    calls: state.calls,
    exhausted: spentCny >= DAILY_AI_BUDGET_CNY,
    storage,
  };
}

/** 读取当天预算；Netlify 环境用 Blobs，本地用内存。 */
export async function getDailyAiBudget(): Promise<DailyAiBudgetStatus> {
  const date = budgetDateKey();
  const store = blobStore();
  if (!store) {
    return toStatus(memoryStore().get(date) ?? emptyState(date), 'memory');
  }

  // 不用 getWithMetadata: @netlify/blobs 11.x 在 key 不存在时可能永不 settle。
  const data = await withBlobTimeout(
    store.get(stateKey(date), { type: 'json', consistency: 'strong' }),
    '读取 AI 预算',
  );
  return toStatus(normalizeState(data, date), 'netlify');
}

async function mutateState(
  date: string,
  update: (current: DailyAiBudgetState) => DailyAiBudgetState,
): Promise<DailyAiBudgetState> {
  const store = blobStore();
  if (!store) {
    const next = update(memoryStore().get(date) ?? emptyState(date));
    memoryStore().set(date, next);
    return next;
  }

  const key = stateKey(date);
  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt += 1) {
    const existing = await withBlobTimeout(
      store.get(key, { type: 'json', consistency: 'strong' }),
      '读取 AI 预算',
    );
    if (existing === null) {
      const next = update(emptyState(date));
      const result = await withBlobTimeout(
        store.setJSON(key, next, { onlyIfNew: true }),
        '写入 AI 预算',
      );
      if (result.modified) return next;
      continue;
    }

    const entry = await withBlobTimeout(
      store.getWithMetadata(key, { type: 'json', consistency: 'strong' }),
      '读取 AI 预算版本',
    );
    if (!entry) continue;
    const current = normalizeState(entry.data, date);
    const next = update(current);
    const result = entry.etag
      ? await withBlobTimeout(
          store.setJSON(key, next, { onlyIfMatch: entry.etag }),
          '写入 AI 预算',
        )
      : await withBlobTimeout(store.setJSON(key, next), '写入 AI 预算');
    if (result.modified) return next;
  }
  throw new Error('AI 预算记录并发冲突，请稍后重试');
}

/** 记录一次真实模型调用的 token 用量和费用。 */
export async function recordAiUsage(
  usage: TokenUsage | undefined,
  model: string,
): Promise<DailyAiBudgetState> {
  const date = budgetDateKey();
  const cost = usage ? estimateUsageCostCny(usage, model) : AI_BUDGET_FALLBACK_CALL_CNY;
  return mutateState(date, (current) => ({
    date,
    spentCny: roundCny(current.spentCny + cost),
    calls: current.calls + 1,
  }));
}

/** 测试用：清空本地 fallback state，不影响生产 Blobs。 */
export function resetDailyAiBudgetMemoryForTests(): void {
  memoryStore().clear();
}
