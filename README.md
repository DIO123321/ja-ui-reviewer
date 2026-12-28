# ja-ui-reviewer

面向日本市场的日语 UI 文案审查 Agent：**确定性规则引擎 + DeepSeek 语义审查 + 风格指南 RAG 引用**。

输入一组日语界面文案，得到两类可解释的问题：机械性错误（长度、占位符、标点、语气）与语义问题（敬语、自然度、歧义、术语等）；语义结论会引用本次检索到的内部风格规范。

![审查结果界面](docs/screenshot-result.png)

> 在线演示：<https://ja-ui-reviewer.netlify.app> · 仓库：<https://github.com/DIO123321/ja-ui-reviewer> · 评测与测试均已通过。

## 这个项目解决什么问题

日本市场的产品界面文案需要同时满足：

- 机械一致性：占位符、句读点、全半角、长度限制、语体一致；
- 语义质量：敬语是否恰当、是否直译腔、是否清晰、术语是否统一。

只靠大模型做审查不稳定、不可解释；只靠规则又覆盖不了语义问题。因此项目采用三层结构：

1. **规则引擎（M1）**：纯函数、零成本、可单测，处理确定性问题；
2. **语义审查（M2）**：DeepSeek（OpenAI 兼容）输出结构化 JSON，Zod 校验 + 重试 + 降级；
3. **风格指南检索（M3）**：30 条规则 + 20 条术语的本地知识库，BM25 检索后作为上下文，模型只能引用本次检索到的规范。

## 功能

- 一行一条日文 UI 文案，批量审查（最多 20 条）；
- 规则检查：长度 / 占位符 / 标点 / 语气一致性；
- AI 语义审查：敬语、自然度、歧义、术语、语气；
- 风格指南引用：每条 AI 问题展示「内部规范：标题（id）」；
- 可读降级：AI 缺 Key 或调用失败时仍返回规则结果；
- AI 每日预算 ¥1：按真实 token 用量和高峰价保守估算，Netlify Blobs 持久化；用尽后跳过 AI 并保留规则结果；
- 一键复制建议改写，查看 AI 置信度；
- 交互与无障碍：加载态、错误态、aria-live、日文 lang 标记。

## 架构

```mermaid
flowchart LR
  U[Next.js UI] -->|POST /api/review| API[Route Handler]
  API --> R["M1 规则引擎（纯函数）"]
  API --> S["M2 语义审查"]
  S --> BM["BM25 检索"]
  BM --> SG[("内部风格指南 30 规则 + 20 术语")]
  S --> DS["DeepSeek API / JSON mode / thinking disabled"]
  API --> B["每日预算保护 ¥1"]
  B --> NB[("Netlify Blobs")]
  API --> U
```

关键设计：

- **规则先行**：确定性问题交给规则，LLM 只补语义、语境；
- **结构化输出**：模型输出经 Zod 校验；非法 JSON / 空内容最多重试一次；
- **RAG 引用边界**：references 只接受本次实际检索并送入 prompt 的 id；
- **安全**：`DEEPSEEK_API_KEY` 只在服务端读取，不打印、不提交、不下发；
- **成本保护**：每日 AI 预算 ¥1，按上海日期切分，Netlify Blobs 强一致存储并用 CAS 更新；本地无 Blobs 上下文时退回进程内状态；
- **可测试**：模型调用通过注入的 `fetch` mock 测试，不访问真实网络。

## 评测

`evals/cases.jsonl` 包含 30 条手工标注样例（15 条有问题、15 条干净）；`evals/run-eval.ts` 同时跑规则引擎和真实 DeepSeek，并生成 `evals/RESULTS.md`。

一次实际运行（`deepseek-flash`，2026-12-27）：

| 指标 | 结果 |
| --- | --- |
| 结构化输出成功率 | 30/30（100%） |
| 规则问题召回 | 8/8（100%） |
| AI 语义类别召回 | 7/7（100%） |
| 干净样例误报（任一引擎） | 0/15（0%） |
| 平均延迟 | 645 ms |

复现：

```bash
npm run eval
```

注意：这是 30 条手工样例上的单次运行，受模型随机性影响；不要把它当成泛化能力的绝对证明。之前的运行中出现过 `アカウントを作成します` 被误判为术语问题，原因是风格指南把「作成」过度泛化为「追加」；修正指南后重跑消失。这类评测驱动的修正是项目的一部分。

## AI 辅助开发工作流

项目使用 Claude Code（配合 `CLAUDE.md`）完成大量初版代码与测试，随后逐轮做 code review、真实 API 验证与评测迭代。完整记录见 [`docs/ai-workflow.md`](docs/ai-workflow.md)，包括 AI 出错案例：

- `だ` 子串匹配把 `ください` / `いただきます` 误判为常体；
- `offset` / `length` 用 UTF-16 单元而非 Unicode 码点；
- 空输入被接受并错误调用模型；
- AI 的 `message` 返回日语，违反中文说明约定；
- references 按整个风格指南校验，而不是本次检索结果；
- 风格指南 `term-add` 把「アカウントを作成します」误判为术语问题。

这些问题都通过 review、单测、真实 API 调用或评测被发现并修正，体现了本项目对「不盲信 AI 输出」的实践。

## 快速开始

需要 Node.js 22+（开发时使用 Node 26）与 DeepSeek API Key。

```bash
npm install
# 新建 .env.local
# DEEPSEEK_API_KEY=你的 Key
npm run dev
```

打开 <http://localhost:3000>。

开发命令：

```bash
npm test         # Vitest，72 个用例
npm run lint
npm run build
npm run eval     # 30 条评测，会真实调用 DeepSeek
```

环境变量：

| 变量 | 必需 | 默认 | 说明 |
| --- | --- | --- | --- |
| `DEEPSEEK_API_KEY` | 是 | — | 服务端使用 |
| `DEEPSEEK_MODEL` | 否 | `deepseek-flash` | 可切换模型 |

> `.env.local` 已被 `.gitignore` 忽略；不要提交 Key。

## 目录结构

```text
src/
  app/
    api/review/route.ts    # POST /api/review
    page.tsx               # 首页
    layout.tsx
  components/
    review-tool.tsx        # 输入 + 结果界面
  lib/
    reviewer.ts            # M1 规则引擎
    review-request.ts      # 请求校验
    semantic-review.ts     # M2/M3 语义审查
    retrieval.ts           # BM25 检索
    style-guide.ts         # 30 规则 + 20 术语
    ai-budget.ts           # 每日 AI 预算（Blobs + 本地 fallback）
evals/
  cases.jsonl              # 30 条评测集
  run-eval.ts              # 评测脚本
  RESULTS.md               # 最近一次运行结果
docs/
  spec.md                  # M1 规格
  spec-m2.md               # M2 规格
  spec-ui.md               # UI 规格
  spec-rag.md              # RAG 规格
  spec-budget.md           # 每日预算规格
  ai-workflow.md           # AI 协作记录
```

## 设计取舍与已知限制

- **tone 规则是启发式**：`です/ます` 与 `だ/である` 的识别依赖词形/句末上下文，不是完整形态分析；按钮类文案可能被误报，需要在后续版本按 UI 元素类型豁免或交给语义层。
- **检索是 BM25 + 字符 bigram，不是 embedding**：50 条小语料下简单、可解释、零额外成本；代价是宽泛查询可能召回不足。后续可加入向量检索做 hybrid。
- **风格指南是内部约定**：不代表 LINE / メルカリ 等具体产品的官方规范；后续可以补真实 App 调研，但必须先真实做过再写进简历与 README。
- **评测规模小**：30 条样例、单次运行，结论只代表当前样本；需要扩大语料与多轮平均。
- **未做**：登录、数据库、历史记录、文件导入、流式输出、多用户权限；当前是单机单用户分析工具。
- **依赖外部模型**：DeepSeek 不可用时返回规则结果并提示；不会让页面崩溃。
- **成本保护是近似硬上限**：按高峰价保守估算，不使用缓存折扣；只统计模型 token，不含 Netlify 等其他平台费用。Netlify 环境用 Blobs 持久化（CAS 更新），本地/测试用进程内状态；预算用尽后 AI 跳过、规则结果继续返回。

## 后续路线

- 加入 embedding / hybrid 检索与更细的引用；
- 扩大评测集，做多轮平均与置信区间；
- 按 UI 元素类型（按钮、错误、权限、空状态）拆分规则与豁免；
- 增加术语表管理与自定义规范上传；
- 组内共享评测与回归看板。

## 规格文档

- [M1 规则引擎](docs/spec.md)
- [M2 语义审查与 API](docs/spec-m2.md)
- [UI 规格](docs/spec-ui.md)
- [RAG 与引用](docs/spec-rag.md)
- [每日 AI 预算](docs/spec-budget.md)
- [AI 辅助开发记录](docs/ai-workflow.md)
