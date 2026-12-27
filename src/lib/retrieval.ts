// 纯 TS 的 BM25 检索，无外部依赖。
// 日文 / 中文：字符 bigram（NFKC 归一化、小写、去标点）；英文：单词。
import { styleGuide, type StyleGuideEntry } from './style-guide';

const K1 = 1.5;
const B = 0.75;

function isCjk(ch: string): boolean {
  const c = ch.codePointAt(0)!;
  return (
    (c >= 0x3040 && c <= 0x30ff) || // ひらがな・カタカナ
    (c >= 0x3400 && c <= 0x4dbf) || // CJK 拡張 A
    (c >= 0x4e00 && c <= 0x9fff) || // CJK 統合漢字
    (c >= 0xf900 && c <= 0xfaff) // 互換漢字
  );
}

function tokenize(input: string): string[] {
  const normalized = input.normalize('NFKC').toLowerCase();
  const tokens: string[] = [];
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (/[a-z0-9]/.test(ch)) {
      let word = '';
      while (i < normalized.length && /[a-z0-9]/.test(normalized[i])) {
        word += normalized[i];
        i++;
      }
      tokens.push(word);
    } else if (isCjk(ch)) {
      let run = '';
      while (i < normalized.length && isCjk(normalized[i])) {
        run += normalized[i];
        i++;
      }
      for (let j = 0; j + 1 < run.length; j++) {
        tokens.push(run.slice(j, j + 2));
      }
      if (run.length === 1) tokens.push(run);
    } else {
      i++; // 标点 / 空白等
    }
  }
  return tokens;
}

interface Doc {
  entry: StyleGuideEntry;
  tokens: string[];
  tf: Map<string, number>;
}

function buildDoc(entry: StyleGuideEntry): Doc {
  const parts = [entry.title, entry.body, ...entry.tags];
  if (entry.examples) {
    for (const ex of entry.examples) {
      parts.push(ex.bad, ex.good);
    }
  }
  const tokens = tokenize(parts.join(' '));
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  return { entry, tokens, tf };
}

const docs: Doc[] = styleGuide.map(buildDoc);
const N = docs.length;
const avgdl = docs.reduce((sum, d) => sum + d.tokens.length, 0) / N;

const df = new Map<string, number>();
for (const d of docs) {
  for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
}

function idf(term: string): number {
  const dft = df.get(term) ?? 0;
  return Math.log(1 + (N - dft + 0.5) / (dft + 0.5));
}

function score(doc: Doc, queryTokens: string[]): number {
  let s = 0;
  const dl = doc.tokens.length;
  for (const t of queryTokens) {
    const tf = doc.tf.get(t);
    if (!tf) continue;
    s += (idf(t) * (tf * (K1 + 1))) / (tf + K1 * (1 - B + (B * dl) / avgdl));
  }
  return s;
}

export function retrieveStyleGuide(text: string, topK = 5): StyleGuideEntry[] {
  const queryTokens = tokenize(text);
  if (queryTokens.length === 0) return [];
  return docs
    .map((d) => ({ entry: d.entry, score: score(d, queryTokens) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((x) => x.entry);
}
