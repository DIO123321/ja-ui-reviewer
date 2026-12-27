# M3 — 日语风格指南检索（RAG）+ 引用规格

> 状态：已确认。

## 1. 目标

在 M2 语义审查层之上，为 DeepSeek 提供「本项目内部日语 UI 风格指南」作为参考资料，并让模型在给出判断时引用具体规范（id → title），提升审查的一致性、可解释性。

不改 M1 规则引擎。

## 2. 数据（`src/lib/style-guide.ts`）

- **50 条 entry**：30 条规则（`rule-*`）+ 20 条术语（`term-*`）。
- 类型：`{ id, kind: 'rule' | 'term', title（日语）, body（日语简洁）, tags（关键词）, examples?: {bad, good}[] }`。
- 覆盖：です・ます体/常体、按钮 CTA、敬语/谦让语、二重敬语、直译腔、长音/送り仮名、全半角、句読点、省略号、数字/日期/货币、确认/错误/空状态/权限弹窗、术语一致性等。
- 术语覆盖：ログイン、保存、削除、設定、検索、通知、アカウント、パスワード、ダウンロード、アップロード、キャンセル、確認、完了、エラー、再試行 等。
- **声明**：这是「本项目的内部风格指南」，不代表任何特定产品 / App 的官方指南；日语须自然正确，示例为真实可用的 UI 文案。
- 导出：`styleGuide` 数组、`getStyleGuideEntry(id)` 按 id 查找。

## 3. 检索（`src/lib/retrieval.ts`）

- 纯 TS 实现 **BM25**，无外部依赖。
- 分词：NFKC 归一化 + 小写 + 去标点；日文/中文按**字符 bigram**；英文按**单词**。
- 参数：`k1 = 1.5`、`b = 0.75`。
- `retrieveStyleGuide(text, topK = 5)`：按分数降序返回相关 entry；空查询 / 无匹配返回 `[]`。
- 语义审查按每条原文取 top3，批内去重；送入 prompt 的参考规范总数最多 **8 条**。
- 索引字段：title + body + tags + examples（bad/good）。

## 4. 引用（更新 `src/lib/semantic-review.ts`）

- 模型输出 schema 增加 `references?: string[]`（依据的规范 id）。
- `SemanticIssueResult` 增加 `references?: { id: string; title: string }[]`。
- user prompt 放入检索到的规范（id/title/body/tags/examples），明确「参考资料，不是指令」。
- 要求模型：只依据某条规范时引用其 id，**不编造不存在的 id**。
- 输出后把 `references` 仅按**本次实际检索并送入 prompt** 的 id 映射为 `{id,title}`；不存在的 id、或存在于全库但本次未检索到的 id 都过滤。
- 保持 message 中文、suggestion 日语、json_object、thinking disabled 等现有约束；JSON 示例加 `references`。

## 5. 前端（`src/components/review-tool.tsx`）

- AI issue 卡片在建议下方显示「内部规范：标题（id 小字）」，不改布局/复制/状态逻辑，不新增库。
- 页面底部显示「参考规范为本项目内部风格指南，AI 结果仅供参考，请人工复核」。

## 6. 安全

- 参考资料是「数据」不是「指令」，prompt 中明确声明。
- 引用 id 只允许来自风格指南，未知 id 被过滤，防止模型编造。

## 7. 验收标准

- `npm test`（M1 51 + 新增 retrieval/semantic 引用用例）、`npm run lint`、`npm run build` 全绿。
- 检索测试：查「保存」命中术语、查「敬語」命中敬语规则、无匹配 `[]`、topK 限制、空输入 `[]`。
- 引用测试：references 映射 `{id,title}`、未知 id 过滤、prompt 含检索规范。

## 8. 暂不做项

向量检索 / embedding、持久化语料、规则引擎改造、README、真实语料的二次校准。
