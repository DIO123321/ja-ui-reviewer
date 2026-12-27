// 日语 UI 文案审查 —— 确定性规则引擎（M1）
// 纯函数、无副作用、不抛异常。语义以 docs/spec.md 为准。

/** 单条 UI 文案 */
export interface UIMessage {
  /** 标识（如 i18n key 或字段名），可选，用于在报告中定位 */
  id?: string;
  /** 日文原文 */
  source: string;
  /** 可选长度上限：按 Unicode 字符数计 */
  maxLength?: number;
}

/** 一批待审查文案 */
export interface ReviewInput {
  messages: UIMessage[];
}

export type RuleId = 'length' | 'placeholder' | 'punctuation' | 'tone';

export type Severity = 'error' | 'warning';

export interface Issue {
  ruleId: RuleId;
  severity: Severity;
  /** 命中的文案下标（对应 ReviewInput.messages 的 index） */
  index: number;
  /** 文案的 id（若输入提供了 id） */
  messageId?: string;
  /** 源文本中的字符偏移（0-based，Unicode 码点） */
  offset?: number;
  /** 命中涉及的字符数（Unicode 码点） */
  length?: number;
  /** 人类可读说明（中文，面向开发者 / 审校者） */
  message: string;
  /** 建议改法（日文，可直接用于替换），可省略 */
  suggestion?: string;
}

export interface ReviewResult {
  issues: Issue[];
}

// —— 规则内部常量 ——

/** 占位符名称合法字符集（spec 8.2 确认） */
const PLACEHOLDER_NAME_RE = /^[A-Za-z0-9_]+$/;

/** 日文字符：ひらがな / カタカナ / 漢字 */
const JAPANESE_CHAR_RE = /[぀-ヿ一-鿿]/;

/** 多余空格字符：半角空格 / 全角空格 / tab */
const WS_CHAR_RE = /[ \t　]/;

/** 丁寧体标记（按词形子串匹配，含常见活用形） */
const POLITE_MARKERS = ['でした', 'でしょう', 'ましょう', 'ました', 'ません', 'です', 'ます'];

/** 常体短语标记（按词形子串匹配） */
const PLAIN_PHRASE_MARKERS = ['である', 'ではない', 'じゃない', 'だった'];

/**
 * 常体 `だ`：仅在句末或句末助词前命中。
 * 词内的 `だ`（ください、いただきます、ただいま、ただし、だけ、だめ、まだ…）不算。
 */
const COPULA_DA_RE = /だ(?=[。、！？!?ねよなわぞぜ]|$)/u;

type ToneClass = 'polite' | 'plain' | 'neutral' | 'mixed';

function classifyTone(source: string): ToneClass {
  const polite = POLITE_MARKERS.some((m) => source.includes(m));
  const plain = PLAIN_PHRASE_MARKERS.some((m) => source.includes(m)) || COPULA_DA_RE.test(source);
  if (polite && plain) return 'mixed';
  if (polite) return 'polite';
  if (plain) return 'plain';
  return 'neutral';
}

/** ASCII 标点误用判定：紧邻前或后字符是否为日文字符 */
function isAdjacentJapanese(chars: string[], pos: number): boolean {
  const prev = pos > 0 ? chars[pos - 1] : '';
  const next = pos + 1 < chars.length ? chars[pos + 1] : '';
  return JAPANESE_CHAR_RE.test(prev) || JAPANESE_CHAR_RE.test(next);
}

// —— 规则 4.1：长度 ——

function checkLength(msg: UIMessage, count: number, index: number, issues: Issue[]): void {
  const max = msg.maxLength;
  if (typeof max !== 'number' || !Number.isInteger(max) || max <= 0) return;
  if (count > max) {
    issues.push({
      ruleId: 'length',
      severity: 'error',
      index,
      messageId: msg.id,
      message: `长度超过上限：${count} 个字符（上限 ${max} 个）`,
    });
  }
}

// —— 规则 4.2：占位符 ——

function checkPlaceholder(chars: string[], index: number, id: string | undefined, issues: Issue[]): void {
  const counts = new Map<string, number>();
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (ch === '{') {
      const close = chars.indexOf('}', i + 1);
      if (close === -1) {
        issues.push({
          ruleId: 'placeholder',
          severity: 'error',
          index,
          messageId: id,
          offset: i,
          length: chars.length - i,
          message: '占位符 "{" 缺少配对的 "}"',
        });
        break;
      }
      const name = chars.slice(i + 1, close).join('');
      if (!PLACEHOLDER_NAME_RE.test(name)) {
        issues.push({
          ruleId: 'placeholder',
          severity: 'error',
          index,
          messageId: id,
          offset: i,
          length: close - i + 1,
          message: name.length === 0 ? '空占位符 "{}"' : `占位符名称非法："${name}"（应匹配 [A-Za-z0-9_]+）`,
        });
      } else {
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      i = close + 1;
    } else if (ch === '}') {
      issues.push({
        ruleId: 'placeholder',
        severity: 'error',
        index,
        messageId: id,
        offset: i,
        length: 1,
        message: '孤立的 "}"（缺少配对的 "{"）',
      });
      i++;
    } else {
      i++;
    }
  }
  // 重复：同一条文案内同一占位符名出现 ≥2 次
  for (const [name, count] of counts) {
    if (count >= 2) {
      issues.push({
        ruleId: 'placeholder',
        severity: 'warning',
        index,
        messageId: id,
        message: `占位符 "${name}" 重复出现 ${count} 次（疑似笔误）`,
      });
    }
  }
}

// —— 规则 4.3：标点 ——

function checkPunctuation(chars: string[], index: number, id: string | undefined, issues: Issue[]): void {
  // 1) ASCII 句号 / 逗号误用（含省略号豁免，省略号判定先于误用检查）
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (ch === '.') {
      let run = 0;
      while (i + run < chars.length && chars[i + run] === '.') run++;
      if (run >= 3) {
        // 省略号豁免：连续 ≥3 个 ASCII 句点
        i += run;
        continue;
      }
      if (isAdjacentJapanese(chars, i)) {
        issues.push({
          ruleId: 'punctuation',
          severity: 'error',
          index,
          messageId: id,
          offset: i,
          length: run,
          message: '日文语境误用 ASCII 句点（建议改用「。」）',
          suggestion: '。',
        });
      }
      i += run;
    } else if (ch === ',') {
      if (isAdjacentJapanese(chars, i)) {
        issues.push({
          ruleId: 'punctuation',
          severity: 'error',
          index,
          messageId: id,
          offset: i,
          length: 1,
          message: '日文语境误用 ASCII 逗号（建议改用「、」）',
          suggestion: '、',
        });
      }
      i++;
    } else {
      i++;
    }
  }

  // 2) 重复句读点：连续 ≥2 个「。」或「、」
  i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (ch === '。' || ch === '、') {
      let run = 0;
      while (i + run < chars.length && (chars[i + run] === '。' || chars[i + run] === '、')) run++;
      if (run >= 2) {
        issues.push({
          ruleId: 'punctuation',
          severity: 'error',
          index,
          messageId: id,
          offset: i,
          length: run,
          message: '重复句读点（连续出现多个「。」/「、」）',
        });
      }
      i += run;
    } else {
      i++;
    }
  }

  // 3) 首尾多余空格
  const leading = chars.length > 0 && WS_CHAR_RE.test(chars[0]);
  const trailing = chars.length > 0 && WS_CHAR_RE.test(chars[chars.length - 1]);
  if (leading || trailing) {
    const side = leading && trailing ? '开头和末尾' : leading ? '开头' : '末尾';
    issues.push({
      ruleId: 'punctuation',
      severity: 'warning',
      index,
      messageId: id,
      offset: leading ? 0 : chars.length - 1,
      length: 1,
      message: `文案${side}有多余空格`,
    });
  }
}

/** 审查一批日语 UI 文案，返回结构化问题列表。纯函数、确定性输出。 */
export function review(input: ReviewInput): ReviewResult {
  const issues: Issue[] = [];
  const messages = Array.isArray(input?.messages) ? input.messages : [];
  const classes = messages.map((m) => classifyTone(typeof m?.source === 'string' ? m.source : ''));

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const source = typeof msg?.source === 'string' ? msg.source : '';
    const id = msg?.id;
    const chars = Array.from(source); // Unicode 码点数组，索引即码点偏移

    checkLength(msg, chars.length, i, issues);
    checkPlaceholder(chars, i, id, issues);
    checkPunctuation(chars, i, id, issues);

    // 4.4 单条自身混用
    if (classes[i] === 'mixed') {
      issues.push({
        ruleId: 'tone',
        severity: 'warning',
        index: i,
        messageId: id,
        message: '语气自身混用（同一文案中同时出现丁寧体与常体）',
      });
    }
  }

  // 4.4 批级混用：只对明确的 polite / plain 消息报告，自身混用者不重复报
  const hasPolite = classes.some((c) => c === 'polite');
  const hasPlain = classes.some((c) => c === 'plain');
  if (hasPolite && hasPlain) {
    for (let i = 0; i < classes.length; i++) {
      if (classes[i] === 'polite' || classes[i] === 'plain') {
        issues.push({
          ruleId: 'tone',
          severity: 'warning',
          index: i,
          messageId: messages[i]?.id,
          message: '语气与批内其他文案不一致（常体 vs 丁寧体）',
        });
      }
    }
  }

  return { issues };
}
