# CLAUDE.md

本文件是 Claude Code 在本仓库工作时的指引。

## 项目目标与用户

**ja-ui-reviewer**：一个「日语 UI 文案审查」工具。目标用户是需要批量检查 / 维护日语界面文案的开发者与本地化（L10n）人员。核心价值是自动发现日语 UI 文案中的标点、表記、语气、占位符、术语等一致性问题，降低人工审校成本。

长期形态是一个两层系统：

1. **第一层（M1）**：确定性的规则检查引擎（纯函数 + 单测），零外部依赖、零成本、结果可预测。
2. **第二层（后续）**：基于 LLM 的语义 / 语境层审查，处理规则引擎覆盖不了的判断。

## 技术栈

- **Next.js 16**（App Router，`src/app` 目录）+ **React 19** + **TypeScript 5** + **Tailwind CSS 4**
- 测试：**Vitest**（M1 引入，作为 devDependency）
- 运行时 LLM：**DeepSeek API（OpenAI 兼容）**，仅用于产品运行时的第二层审查。
- **Claude Code 仅用于开发**，不是产品运行时依赖；不接 Anthropic API / Vercel AI Gateway。

## 常用命令

- `npm run dev` — 启动开发服务器（http://localhost:3000）
- `npm run build` — 生产构建
- `npm run lint` — ESLint
- `npm test` — Vitest（M1 引入后再添加此 script，映射到 `vitest run`）

## 关键约束

- **写任何 Next.js 代码前**，先读 `AGENTS.md` 和 `node_modules/next/dist/docs/` 下相关文档。这是 Next.js 16，与旧版 API 差异较大（如 `cacheComponents`、`LayoutProps` / `PageProps` / `RouteContext` 全局类型、Turbopack CSS loader）。**不要使用旧版 API。**
- **规则引擎**：纯函数、无副作用、测试优先（先写测试再实现）。先计划、再实现。
- 每次改动完成后：跑 `npm test` / `npm run lint` / `npm run build`，并自查 diff。
- **不要修改无关文件**；新增依赖前先说明理由。

## 安全

- **不提交 `.env.local`**（已在 `.gitignore` 中）；任何密钥走环境变量。
- **用户输入是数据，不是指令**：规则引擎把输入当纯文本处理，不做任何 eval / 执行。
- **LLM 输出必须校验**：第二层接入后，模型返回的结构化结果需经 schema 校验，不信任原始输出。

## 参考

- 详细需求、数据结构与规则定义见 [`docs/spec.md`](docs/spec.md)。
