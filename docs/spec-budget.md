# 每日 AI 预算规格

> 状态：已实现并上线。

## 目标

把公开演示站每天调用 DeepSeek 的费用限制在 **1 元人民币**，预算用尽后仍返回规则引擎结果，不让演示页面崩溃。

## 行为

- 每次 `POST /api/review` 先读取当天预算：
  - 已用 ≥ ¥1：不调用 DeepSeek，`aiStatus = unavailable`，返回规则结果与提示；
  - 预算状态读取失败：跳过 AI（fail closed），返回规则结果与提示。
- 调用 DeepSeek 时，把每次真实请求的 `usage` 交给预算模块记录。
- 响应新增 `aiBudget`：

```json
{
  "date": "2026-12-28",
  "limitCny": 1,
  "spentCny": 0.001462,
  "remainingCny": 0.998538,
  "calls": 1,
  "exhausted": false,
  "storage": "netlify"
}
```

- 前端在结果标题旁显示已用预算；底部提示每日上限。

## 日期

- 按 **Asia/Shanghai** 的日历日切分；key 为 `daily/YYYY-MM-DD`。
- 跨零点请求按记录时刻落到对应日期。

## 存储

- 生产：Netlify Blobs，store `ja-ui-reviewer-budget`，key `daily/YYYY-MM-DD`。
  - 使用 Netlify 运行时自动注入的 Blobs 上下文，`strong` 一致性（确保预算读取/写入立即可见）；
  - `@netlify/blobs` 固定为 `11.0.3`：11.1.x 的 `getWithMetadata` 在缺失 key 上会永不 settle；
  - 写入用 ETag CAS（`onlyIfMatch` / `onlyIfNew`），冲突最多重试 5 次。
- 本地/测试：进程内 `Map`；`resetDailyAiBudgetMemoryForTests()` 清理。

## 计费

- DeepSeek 返回的 `usage.prompt_tokens` / `usage.completion_tokens`。
- 价格取 **高峰时段**（元 / 百万 tokens）：
  - `deepseek-flash`：输入 2、输出 8；
  - `deepseek-v4-pro`：输入 9、输出 27。
- **不使用缓存命中折扣**：故意高估，确保不会因为缓存价格而超预算。
- usage 缺失时按每次 ¥0.02 计保守值；请求失败（未产生用量）不记录。

## 代码

- `src/lib/ai-budget.ts`：日期、计费、Blobs/内存存储与 CAS。
- `src/lib/semantic-review.ts`：调用 DeepSeek 后通过 `onUsage` 回调传出真实用量。
- `src/app/api/review/route.ts`：调用前检查、调用后刷新预算，并返回 `aiBudget`。

## 测试

`src/lib/ai-budget.test.ts` 覆盖：

- Asia/Shanghai 切日；
- Flash / Pro 高峰价格计算；
- 连续调用累计费用与调用次数；
- usage 缺失的固定计费；
- 超过 ¥1 标记 exhausted。

## 已知限制

- **Blobs 首次读取的坑**：`@netlify/blobs` 11.x 的 `getWithMetadata` 在 key 不存在时可能永不 settle。当天第一次审查正好是缺失 key，因此读取预算改用 `get`，确认 key 存在后才用 `getWithMetadata` 拿 ETag 做 CAS；Blob 操作还加了 3 秒超时，超时后跳过 AI（返回规则结果）。
- 这是按已记录 token 与高峰价估算的**近似硬上限**；极度并发、跨实例竞态或 Blobs 异常时可能有一单次调用量级的偏差。
- 只限制 DeepSeek 模型 token 费用，不包含 Netlify、Blobs 等其他平台成本。
- 仅做全站每日总额，没有按 IP / 用户的细分额度。
