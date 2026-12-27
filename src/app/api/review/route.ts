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

  try {
    aiIssues = await reviewWithDeepSeek(messages);
  } catch (e) {
    if (e instanceof SemanticReviewError && e.code === 'missing_api_key') {
      aiStatus = 'unavailable';
      aiMessage = '未配置 DeepSeek API Key，已跳过语义审查';
    } else {
      aiStatus = 'error';
      aiMessage = '语义审查失败，已返回规则引擎结果';
    }
  }

  return Response.json({ ruleIssues, aiIssues, aiStatus, aiMessage });
}
