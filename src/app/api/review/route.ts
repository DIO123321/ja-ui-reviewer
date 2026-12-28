import {
  getDailyAiBudget,
  recordAiUsage,
  type DailyAiBudgetStatus,
} from '@/lib/ai-budget';
import { parseReviewRequest } from '@/lib/review-request';
import { review } from '@/lib/reviewer';
import { reviewWithDeepSeek, SemanticReviewError, type SemanticIssueResult } from '@/lib/semantic-review';

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: '请求体不是合法 JSON' }, { status: 400 });
  }

  const parsed = parseReviewRequest(body);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const messages = parsed.messages;
  const ruleIssues = review({ messages }).issues;

  let aiIssues: SemanticIssueResult[] = [];
  let aiStatus: 'ok' | 'unavailable' | 'error' = 'ok';
  let aiMessage: string | undefined;
  let aiBudget: DailyAiBudgetStatus | undefined;
  let canCallAi = true;

  try {
    aiBudget = await getDailyAiBudget();
    if (aiBudget.exhausted) {
      canCallAi = false;
      aiStatus = 'unavailable';
      aiMessage = '今日 AI 预算已用完（¥1 上限），已跳过语义审查';
    }
  } catch (error) {
    console.error(
      '[review] budget unavailable:',
      error instanceof Error ? error.message : error,
    );
    canCallAi = false;
    aiStatus = 'unavailable';
    aiMessage = 'AI 预算状态暂时不可用，已跳过语义审查';
  }

  if (canCallAi) {
    try {
      aiIssues = await reviewWithDeepSeek(messages, {
        onUsage: async (usage, model) => {
          await recordAiUsage(usage, model);
        },
      });
    } catch (e) {
      if (e instanceof SemanticReviewError && e.code === 'missing_api_key') {
        aiStatus = 'unavailable';
        aiMessage = '未配置 DeepSeek API Key，已跳过语义审查';
      } else {
        aiStatus = 'error';
        aiMessage = '语义审查失败，已返回规则引擎结果';
      }
    }

    try {
      aiBudget = await getDailyAiBudget();
    } catch {
      // 读取预算失败时保留调用前的预算快照，不影响已经得到的审查结果。
    }
  }

  return Response.json({ ruleIssues, aiIssues, aiStatus, aiMessage, aiBudget });
}
