# M2b — 前端页面规格

> 状态：已确认。

## 1. 目标

把 create-next-app 默认首页替换为「日语 UI 文案审查」工具，调用已存在的 `POST /api/review`（不改 API 路径与响应结构）。

## 2. 范围

- 页面：`/`（服务端 `page.tsx` + 客户端 `components/review-tool.tsx`）。
- 布局：顶部 hero（eyebrow + 大标题 + 副标题 + 状态胶囊）、三步说明（01 机械规则 → 02 AI 语义 → 03 人工复核）、两栏（`lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]`，左输入卡 `lg:sticky top-8`，右结果卡，移动端堆叠）。
- 输入卡：label、textarea、底部计数（「共 N 条 · 20 行以内」）、「填入示例」「清空」「开始审查」。
- 结果卡：空态（能力说明）、汇总（规则 N · AI M）、分组「规则检查 · N」「AI 语义审查 · M」、issue 卡片（原文引用块、严重度、中文标签、message、建议改写 + 复制、参考规范、置信度）。

## 3. 交互与状态

- 文本变化 / 填入示例 / 清空 → 清掉旧结果，避免旧结果对应新输入。
- 提交：按行拆成 `messages`；过滤纯空白行，保留非空行首尾空格；最多 20 行；空输入前端提示且不发请求。
- 加载态：提交按钮 `disabled` + 「审查中…」。
- 错误态：网络错误、400（读取 `{ error }`）显示可读中文。
- `aiStatus` 非 `ok`：汇总显示「AI 未执行」+ 警告条 + `aiMessage`，规则结果照常；AI 分组只在 `ok` 时展示。
- 标签映射：`ruleId` → 长度/占位符/标点/语气；`category` → 自然度/敬语/语气/歧义/术语/其他（不显示英文 ID）。
- 建议改写块带「复制」按钮（`navigator.clipboard`，点击后短暂「已复制」）。

## 4. 视觉与无障碍

- 日系编辑风格：米白背景、墨色文字、朱红强调色、建议块偏绿色；卡片白底/细边框/rounded-2xl/shadow；响应式；Tailwind 4，无 UI/图标库。
- 无障碍：`<label htmlFor>`、提交按钮 `disabled`、结果区 `aria-live="polite"`、错误/警告 `role="alert"`、日文片段 `lang="ja"`、页面 `html lang="zh-CN"`。

## 5. 安全

- 前端不引用 `process.env.DEEPSEEK_API_KEY`。
- 客户端只用 `import type` 引用共享类型，不打包 `semantic-review.ts` 的运行时代码。

## 6. 验收标准

- `npm test`（现有 51 用例）、`npm run lint`、`npm run build` 全绿。
- 手动验收：空输入提示且不发请求；「填入示例」回填并清旧结果；提交展示分组结果与汇总；400 中文错误；AI 缺 key 显示「AI 未执行」+ 警告条 + 规则结果；复制按钮可用；空态展示能力说明；响应式两栏。

## 7. 暂不做项

历史记录、持久化、文件批量导入、逐条编辑、深色模式、流式响应、i18n 框架、结果导出。
