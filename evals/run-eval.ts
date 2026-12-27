// Real-model evaluation for the M1 rules + M2/M3 semantic layer.
// Run with: npm run eval
// Do not commit evals/RESULTS.md? Keep it as a record of a run.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { review, type RuleId } from '../src/lib/reviewer';
import { reviewWithDeepSeek, type SemanticCategory } from '../src/lib/semantic-review';

interface EvalCase {
  id: string;
  source: string;
  maxLength?: number;
  expectedRules: RuleId[];
  expectedAi: SemanticCategory[];
  note?: string;
}

interface EvalResult {
  id: string;
  source: string;
  note?: string;
  expectedRules: RuleId[];
  expectedAi: SemanticCategory[];
  ruleFound: RuleId[];
  aiFound: SemanticCategory[];
  allRuleIds: RuleId[];
  allAiCategories: SemanticCategory[];
  aiError?: string;
  latencyMs: number;
  ruleCount: number;
  aiCount: number;
  clean: boolean;
  cleanFalsePositive: boolean;
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Load .env.local without adding a dotenv dependency. Never print the value.
const envPath = join(root, '.env.local');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

if (!process.env.DEEPSEEK_API_KEY) {
  console.error('DEEPSEEK_API_KEY is not set (checked process env and .env.local).');
  process.exit(1);
}

const casesPath = join(root, 'evals', 'cases.jsonl');
const cases = readFileSync(casesPath, 'utf8')
  .split(/\r?\n/)
  .filter((line) => line.trim() !== '')
  .map((line) => JSON.parse(line) as EvalCase);

if (cases.length === 0) {
  console.error('No eval cases found.');
  process.exit(1);
}

const results: EvalResult[] = [];

for (const item of cases) {
  const messages = [
    {
      source: item.source,
      ...(item.maxLength === undefined ? {} : { maxLength: item.maxLength }),
    },
  ];
  const ruleIssues = review({ messages }).issues;
  const ruleFound = item.expectedRules.filter((rule) =>
    ruleIssues.some((issue) => issue.ruleId === rule),
  );

  const start = performance.now();
  let aiIssues: Awaited<ReturnType<typeof reviewWithDeepSeek>> = [];
  let aiError: string | undefined;
  try {
    aiIssues = await reviewWithDeepSeek(messages);
  } catch (error) {
    aiError = error instanceof Error ? error.message : String(error);
  }
  const latencyMs = Math.round(performance.now() - start);

  const aiFound = item.expectedAi.filter((category) =>
    aiIssues.some((issue) => issue.category === category),
  );
  const clean = item.expectedRules.length === 0 && item.expectedAi.length === 0;
  const cleanFalsePositive = clean && (ruleIssues.length > 0 || aiIssues.length > 0);

  results.push({
    id: item.id,
    source: item.source,
    note: item.note,
    expectedRules: item.expectedRules,
    expectedAi: item.expectedAi,
    ruleFound,
    aiFound,
    allRuleIds: [...new Set(ruleIssues.map((issue) => issue.ruleId))],
    allAiCategories: [...new Set(aiIssues.map((issue) => issue.category))],
    aiError,
    latencyMs,
    ruleCount: ruleIssues.length,
    aiCount: aiIssues.length,
    clean,
    cleanFalsePositive,
  });
  console.log(
    `${item.id}: rules ${ruleFound.length}/${item.expectedRules.length}, ` +
      `ai ${aiFound.length}/${item.expectedAi.length}, ` +
      `${aiError ? 'AI_ERROR' : 'ok'}, ${latencyMs}ms`,
  );
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const rate = (numerator: number, denominator: number) =>
  denominator === 0 ? 0 : (numerator / denominator) * 100;

const ruleExpected = sum(results.map((r) => r.expectedRules.length));
const ruleHit = sum(results.map((r) => r.ruleFound.length));
const aiExpected = sum(results.map((r) => r.expectedAi.length));
const aiHit = sum(results.map((r) => r.aiFound.length));
const cleanCases = results.filter((r) => r.clean);
const cleanFP = cleanCases.filter((r) => r.cleanFalsePositive);
const aiSuccess = results.filter((r) => !r.aiError);
const aiFailures = results.filter((r) => r.aiError);
const avgLatency = Math.round(sum(results.map((r) => r.latencyMs)) / results.length);

const summary = {
  cases: results.length,
  cleanCases: cleanCases.length,
  aiSuccess: aiSuccess.length,
  aiFailures: aiFailures.length,
  structuredOutputSuccessRate: rate(aiSuccess.length, results.length).toFixed(1) + '%',
  ruleRecall: `${ruleHit}/${ruleExpected} (${rate(ruleHit, ruleExpected).toFixed(1)}%)`,
  aiRecall: `${aiHit}/${aiExpected} (${rate(aiHit, aiExpected).toFixed(1)}%)`,
  cleanFalsePositiveCases: `${cleanFP.length}/${cleanCases.length} (${rate(cleanFP.length, cleanCases.length).toFixed(1)}%)`,
  averageLatencyMs: avgLatency,
  model: process.env.DEEPSEEK_MODEL ?? 'deepseek-flash',
};

const tableRows = results
  .map(
    (r) =>
      `| ${r.id} | ${r.source.replaceAll('|', '\\|')} | ${r.expectedRules.join(', ') || '-'} | ${r.ruleFound.join(', ') || '-'} | ${r.expectedAi.join(', ') || '-'} | ${r.aiFound.join(', ') || '-'} | ${r.aiError ?? 'ok'} | ${r.latencyMs} |`,
  )
  .join('\n');

const falsePositiveRows = results
  .filter((r) => r.cleanFalsePositive)
  .map(
    (r) =>
      `| ${r.id} | ${r.source.replaceAll('|', '\\|')} | ${r.allRuleIds.join(', ') || '-'} | ${r.allAiCategories.join(', ') || '-'} |`,
  )
  .join('\n');
const falsePositiveSection =
  falsePositiveRows ||
  '| - | - | - | - |';

const report = `# Evaluation results

Generated: ${new Date().toISOString()}

Model: \`${summary.model}\`

Cases: ${summary.cases} (problem ${summary.cases - summary.cleanCases} / clean ${summary.cleanCases})

| Metric | Result |
| --- | --- |
| 结构化输出成功率 | ${summary.structuredOutputSuccessRate} (${summary.aiSuccess}/${summary.cases}) |
| 规则问题召回 | ${summary.ruleRecall} |
| AI 语义类别召回 | ${summary.aiRecall} |
| 干净样例误报（任一引擎） | ${summary.cleanFalsePositiveCases} |
| AI 调用失败 | ${summary.aiFailures} |
| 平均延迟 | ${summary.averageLatencyMs} ms |

## Per-case detail

| id | source | expected rules | detected rules | expected AI | detected AI | AI status | latency ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
${tableRows}

## Clean-case false positives

| id | source | rule issues | AI categories |
| --- | --- | --- | --- |
${falsePositiveSection}

## Notes

- "召回"按预先标注的类别计数；AI 类别可能返回多个，命中任一即可。
- 干净样例误报 = 标注为干净，但规则或 AI 至少返回一条 issue。
- 本轮结果受模型随机性与当时 API 状态影响；不要把数字当作绝对结论。
- 本轮是评测脚本的实际输出，不包含任何 API Key 或用户隐私数据。
`;

const reportPath = join(root, 'evals', 'RESULTS.md');
writeFileSync(reportPath, report, 'utf8');

console.log('\nSUMMARY');
console.log(JSON.stringify(summary, null, 2));
console.log(`Report: ${reportPath}`);
if (aiFailures.length > 0) process.exitCode = 1;
