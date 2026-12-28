"use client";

import { useState } from "react";
import type { Issue } from "@/lib/reviewer";
import type { SemanticIssueResult } from "@/lib/semantic-review";

type AiStatus = "ok" | "unavailable" | "error";

interface ReviewResponse {
  ruleIssues: Issue[];
  aiIssues: SemanticIssueResult[];
  aiStatus: AiStatus;
  aiMessage?: string;
  aiBudget?: {
    date: string;
    limitCny: number;
    spentCny: number;
    remainingCny: number;
    calls: number;
    exhausted: boolean;
    storage: "netlify" | "memory";
  };
}

interface IssueDisplay {
  index: number;
  severity: "error" | "warning";
  label: string;
  message: string;
  suggestion?: string;
  confidence?: number;
  references?: { id: string; title: string }[];
}

const EXAMPLE = [
  "ログインします、ボタンをクリックしてください。",
  "設定を保存します.変更はできません。",
  "これは必須です。でも、任意だ。",
].join("\n");

const MAX_LINES = 20;

const RULE_LABELS: Record<string, string> = {
  length: "长度",
  placeholder: "占位符",
  punctuation: "标点",
  tone: "语气",
};

const CATEGORY_LABELS: Record<string, string> = {
  naturalness: "自然度",
  keigo: "敬语",
  tone: "语气",
  clarity: "歧义",
  terminology: "术语",
  other: "其他",
};

const STEPS = [
  { num: "01", title: "机械规则", desc: "长度 / 占位符 / 标点 / 语气" },
  { num: "02", title: "AI 语义", desc: "敬语 / 自然度 / 歧义 / 术语" },
  { num: "03", title: "人工复核", desc: "一键复制建议，逐条确认" },
];

function SeverityBadge({ severity }: { severity: "error" | "warning" }) {
  const isError = severity === "error";
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
        isError ? "bg-accent-soft text-accent" : "bg-amber-50 text-amber-700"
      }`}
    >
      {isError ? "错误" : "警告"}
    </span>
  );
}

function IssueCard({ item, source }: { item: IssueDisplay; source: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!item.suggestion) return;
    try {
      await navigator.clipboard.writeText(item.suggestion);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板不可用时忽略
    }
  }

  return (
    <li className="rounded-xl border border-line bg-paper-soft p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">第 {item.index + 1} 条</span>
        <SeverityBadge severity={item.severity} />
        <span className="rounded-full bg-paper px-2.5 py-0.5 text-xs font-medium text-ink-soft">
          {item.label}
        </span>
      </div>
      <blockquote
        className="mt-3 rounded-lg border-l-2 border-line bg-paper px-3 py-2 text-sm leading-6"
        lang="ja"
      >
        {source}
      </blockquote>
      <p className="mt-3 text-sm leading-6">{item.message}</p>
      {item.suggestion ? (
        <div className="mt-3 flex items-start justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2">
          <p className="text-sm leading-6 text-green-800" lang="ja">
            {item.suggestion}
          </p>
          <button
            type="button"
            onClick={copy}
            className="shrink-0 rounded-full border border-green-300 px-2.5 py-1 text-xs font-medium text-green-700 transition-colors hover:bg-green-100"
          >
            {copied ? "已复制" : "复制"}
          </button>
        </div>
      ) : null}
      {item.references && item.references.length > 0 ? (
        <p className="mt-2 text-xs text-ink-soft">
          内部规范：
          {item.references.map((r, i) => (
            <span key={r.id}>
              {i > 0 ? "、" : ""}
              {r.title} <span className="font-mono text-ink-soft/70">({r.id})</span>
            </span>
          ))}
        </p>
      ) : null}
      {typeof item.confidence === "number" ? (
        <p className="mt-2 text-xs text-ink-soft">置信度 {Math.round(item.confidence * 100)}%</p>
      ) : null}
    </li>
  );
}

function IssueGroup({ title, items, lines }: { title: string; items: IssueDisplay[]; lines: string[] }) {
  return (
    <section>
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-ink-soft">{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-ink-soft">未发现问题</p>
      ) : (
        <ul className="space-y-3">
          {items.map((it, i) => (
            <IssueCard key={i} item={it} source={lines[it.index] ?? ""} />
          ))}
        </ul>
      )}
    </section>
  );
}

export default function ReviewTool() {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReviewResponse | null>(null);
  const [lines, setLines] = useState<string[]>([]);

  const nonEmptyCount = text.split(/\r?\n/).filter((line) => line.trim() !== "").length;

  function fillExample() {
    setText(EXAMPLE);
    setResult(null);
    setError(null);
  }

  function clearAll() {
    setText("");
    setResult(null);
    setError(null);
    setLines([]);
  }

  function handleTextChange(value: string) {
    setText(value);
    setResult(null);
    setError(null);
  }

  async function handleSubmit() {
    const kept = text.split(/\r?\n/).filter((line) => line.trim() !== "");
    if (kept.length === 0) {
      setError("请输入至少一条文案");
      setResult(null);
      return;
    }
    if (kept.length > MAX_LINES) {
      setError(`最多 ${MAX_LINES} 条文案，请减少后再试`);
      setResult(null);
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: kept.map((source) => ({ source })) }),
      });

      if (!res.ok) {
        let message = "请求失败，请稍后重试";
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // 忽略解析失败，保留默认提示
        }
        setError(message);
        return;
      }

      const data = (await res.json()) as ReviewResponse;
      setResult(data);
      setLines(kept);
    } catch {
      setError("网络错误，请稍后重试");
    } finally {
      setLoading(false);
    }
  }

  const ruleItems: IssueDisplay[] = (result?.ruleIssues ?? []).map((it) => ({
    index: it.index,
    severity: it.severity,
    label: RULE_LABELS[it.ruleId] ?? it.ruleId,
    message: it.message,
    suggestion: it.suggestion,
  }));
  const aiItems: IssueDisplay[] = (result?.aiIssues ?? []).map((it) => ({
    index: it.index,
    severity: it.severity,
    label: CATEGORY_LABELS[it.category] ?? it.category,
    message: it.message,
    suggestion: it.suggestion,
    confidence: it.confidence,
    references: it.references,
  }));

  const noIssues = result !== null && result.ruleIssues.length === 0 && result.aiIssues.length === 0;

  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-10 lg:py-14">
      {/* Hero */}
      <header className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">
          Japanese UI Copy Review · 日本語 UI コピーレビュー
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight lg:text-5xl">日语 UI 文案审查</h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-ink-soft">
          粘贴日文界面文案，一次发现机械错误与语义问题，让每个按钮、弹窗与提示都准确自然。
        </p>
        <div className="mt-5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper-soft px-3 py-1 text-xs font-medium text-ink-soft">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            规则引擎 + DeepSeek
          </span>
        </div>
      </header>

      {/* 三步说明 */}
      <ol className="mb-10 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {STEPS.map((s) => (
          <li key={s.num} className="rounded-xl border border-line bg-paper-soft p-4">
            <p className="font-mono text-xs font-semibold text-accent">{s.num}</p>
            <p className="mt-1 text-sm font-semibold">{s.title}</p>
            <p className="mt-0.5 text-xs text-ink-soft">{s.desc}</p>
          </li>
        ))}
      </ol>

      {/* 两栏 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        {/* 输入卡 */}
        <section>
          <div className="rounded-2xl border border-line bg-paper-soft p-6 shadow-sm lg:sticky lg:top-8">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmit();
              }}
            >
              <label htmlFor="copy" className="mb-1.5 block text-sm font-semibold">
                文案
              </label>
              <p className="mb-3 text-xs text-ink-soft">每行一条日文文案，行首尾空格也会被一并检查。</p>
              <textarea
                id="copy"
                value={text}
                onChange={(e) => handleTextChange(e.target.value)}
                rows={10}
                placeholder="每行一条日文文案…"
                className="w-full resize-y rounded-xl border border-line bg-paper-soft px-4 py-3 text-sm leading-6 shadow-sm placeholder:text-ink-soft/60 focus:border-accent focus:outline-none"
              />
              <div className="mt-2 flex items-center justify-between">
                <span className={`text-xs ${nonEmptyCount > MAX_LINES ? "font-medium text-accent" : "text-ink-soft"}`}>
                  共 {nonEmptyCount} 条 · {nonEmptyCount > MAX_LINES ? `超过 ${MAX_LINES} 行` : `${MAX_LINES} 行以内`}
                </span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={fillExample}
                  className="rounded-full border border-line bg-paper-soft px-4 py-2 text-sm text-ink transition-colors hover:border-ink-soft"
                >
                  填入示例
                </button>
                <button
                  type="button"
                  onClick={clearAll}
                  className="rounded-full border border-line bg-paper-soft px-4 py-2 text-sm text-ink transition-colors hover:border-ink-soft"
                >
                  清空
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="ml-auto rounded-full bg-accent px-6 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? "审查中…" : "开始审查"}
                </button>
              </div>
            </form>

            {error ? (
              <p role="alert" className="mt-4 rounded-lg border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent">
                {error}
              </p>
            ) : null}
          </div>
        </section>

        {/* 结果卡 */}
        <section aria-live="polite">
          <div className="rounded-2xl border border-line bg-paper-soft p-6 shadow-sm">
            {result === null ? (
              <div className="py-6">
                <p className="text-center text-sm text-ink-soft">审查结果会出现在这里</p>
                <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-line bg-paper p-4">
                    <p className="text-xs font-semibold text-ink-soft">规则检查</p>
                    <p className="mt-1 text-sm">长度 / 占位符 / 标点 / 语气</p>
                  </div>
                  <div className="rounded-xl border border-line bg-paper p-4">
                    <p className="text-xs font-semibold text-ink-soft">AI 语义审查</p>
                    <p className="mt-1 text-sm">敬语 / 自然度 / 歧义 / 术语</p>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {result.aiStatus !== "ok" ? (
                  <div
                    role="alert"
                    className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
                  >
                    {result.aiMessage ?? "AI 语义审查不可用，以下仅展示规则检查结果"}
                  </div>
                ) : null}

                <div className="mb-5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="text-sm font-semibold">审查结果</span>
                  <span className="text-xs text-ink-soft">
                    规则 {result.ruleIssues.length} · AI{" "}
                    {result.aiStatus === "ok" ? result.aiIssues.length : "未执行"}
                  </span>
                  {result.aiBudget ? (
                    <span className="text-xs text-ink-soft">
                      · AI 预算 ¥{result.aiBudget.spentCny.toFixed(3)} / ¥
                      {result.aiBudget.limitCny.toFixed(2)}
                    </span>
                  ) : null}
                </div>

                {noIssues ? (
                  <p className="text-sm text-ink-soft">
                    {result.aiStatus === "ok" ? "未发现明显问题" : "规则检查未发现问题"}
                  </p>
                ) : (
                  <div className="space-y-8">
                    <IssueGroup title={`规则检查 · ${result.ruleIssues.length}`} items={ruleItems} lines={lines} />
                    {result.aiStatus === "ok" ? (
                      <IssueGroup title={`AI 语义审查 · ${result.aiIssues.length}`} items={aiItems} lines={lines} />
                    ) : null}
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>
      <footer className="mt-8 text-center text-xs text-ink-soft">
        参考规范为本项目内部风格指南，AI 结果仅供参考，请人工复核。AI 每日预算上限 ¥1。
      </footer>
    </main>
  );
}
