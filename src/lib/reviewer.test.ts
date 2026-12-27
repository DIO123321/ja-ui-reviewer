import { describe, expect, it } from 'vitest';
import { review, type ReviewResult, type RuleId, type UIMessage } from './reviewer';

function run(messages: UIMessage[]): ReviewResult {
  return review({ messages });
}

function of(rule: RuleId, result: ReviewResult): ReviewResult['issues'] {
  return result.issues.filter((i) => i.ruleId === rule);
}

describe('length — 长度', () => {
  it('长度超过上限报 error', () => {
    const r = run([{ source: 'あいうえお', maxLength: 3 }]);
    const ls = of('length', r);
    expect(ls).toHaveLength(1);
    expect(ls[0].severity).toBe('error');
    expect(ls[0].index).toBe(0);
  });

  it('长度恰好等于上限不报', () => {
    expect(of('length', run([{ source: 'あいう', maxLength: 3 }]))).toHaveLength(0);
  });

  it('未提供 maxLength 不检查长度', () => {
    expect(of('length', run([{ source: 'あいうえお' }]))).toHaveLength(0);
  });

  it('代理对按 1 个字符计数（emoji）', () => {
    // 😀 是 2 个 UTF-16 code unit，但按 Unicode 码点应算 1
    expect(of('length', run([{ source: '😀', maxLength: 1 }]))).toHaveLength(0);
    expect(of('length', run([{ source: '😀😀', maxLength: 2 }]))).toHaveLength(0);
    expect(of('length', run([{ source: '😀😀', maxLength: 1 }]))).toHaveLength(1);
  });
});

describe('placeholder — 占位符', () => {
  it('缺少配对 } 报 error', () => {
    const ps = of('placeholder', run([{ source: 'こんにちは{name' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('error');
    expect(ps[0].message).toContain('缺少配对');
  });

  it('空占位符 {} 报 error', () => {
    const ps = of('placeholder', run([{ source: '{}を入力' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('error');
  });

  it('名称非法（含空格）报 error', () => {
    const ps = of('placeholder', run([{ source: '{名 前}を入力' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('error');
  });

  it('嵌套解析，名称非法报 error', () => {
    const ps = of('placeholder', run([{ source: '{a{b}' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('error');
  });

  it('孤立的 } 报 error', () => {
    const ps = of('placeholder', run([{ source: '名前}' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('error');
  });

  it('同一占位符重复出现报 warning', () => {
    const ps = of('placeholder', run([{ source: '{name}と{name}' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('warning');
    expect(ps[0].message).toContain('重复');
  });

  it('占位符干净样例无 issue', () => {
    expect(of('placeholder', run([{ source: '{name}さん、こんにちは' }]))).toHaveLength(0);
  });

  it('offset 按 Unicode 码点计数（代理对前）', () => {
    const ps = of('placeholder', run([{ source: '😀{name' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].offset).toBe(1); // 不是 UTF-16 的 2
  });
});

describe('punctuation — 标点', () => {
  it('日文语境 ASCII 句号误用报 error', () => {
    const ps = of('punctuation', run([{ source: 'ありがとう.' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('error');
    expect(ps[0].suggestion).toBe('。');
  });

  it('日文语境 ASCII 逗号误用报 error', () => {
    const ps = of('punctuation', run([{ source: 'はい,どうぞ' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].suggestion).toBe('、');
  });

  it('ASCII 标点在数字序列中豁免', () => {
    expect(of('punctuation', run([{ source: 'バージョン3.14' }]))).toHaveLength(0);
    expect(of('punctuation', run([{ source: '1,000' }]))).toHaveLength(0);
  });

  it('省略号 ... 不报 ASCII 句点误用', () => {
    expect(of('punctuation', run([{ source: '処理中...' }]))).toHaveLength(0);
  });

  it('两个句点 .. 仍按误用报 error', () => {
    const ps = of('punctuation', run([{ source: '処理中..' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('error');
  });

  it('重复句读点报 error（含混合 。、）', () => {
    expect(of('punctuation', run([{ source: 'これは。。間違い' }]))).toHaveLength(1);
    expect(of('punctuation', run([{ source: '。、' }]))).toHaveLength(1);
  });

  it('开头多余空格报 warning', () => {
    const ps = of('punctuation', run([{ source: ' ログイン' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('warning');
    expect(ps[0].message).toContain('开头');
  });

  it('末尾全角空格报 warning', () => {
    const ps = of('punctuation', run([{ source: 'ログイン　' }]));
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('warning');
    expect(ps[0].message).toContain('末尾');
  });

  it('标点干净样例无 issue', () => {
    expect(of('punctuation', run([{ source: 'ログインします。' }]))).toHaveLength(0);
  });
});

describe('tone — 语气一致性', () => {
  it('单条同时命中 polite/plain 报自身混用 warning', () => {
    const ts = of('tone', run([{ source: 'これは本です。そうだ。' }]));
    expect(ts).toHaveLength(1);
    expect(ts[0].severity).toBe('warning');
    expect(ts[0].message).toContain('自身混用');
  });

  it('批级混用对 polite/plain 消息各报 warning', () => {
    const ts = of('tone', run([{ source: 'ログインします。' }, { source: 'これは本だ。' }]));
    expect(ts).toHaveLength(2);
    expect(ts.map((t) => t.index).sort()).toEqual([0, 1]);
  });

  it('自身混用者不因批级混用重复报', () => {
    const r = run([
      { source: 'これは本です。そうだ。' }, // mixed → 自身混用
      { source: 'ログインします。' }, // polite
      { source: 'これは本だ。' }, // plain
    ]);
    const ts = of('tone', r);
    expect(ts).toHaveLength(3);
    const idx0 = ts.filter((t) => t.index === 0);
    expect(idx0).toHaveLength(1);
    expect(idx0[0].message).toContain('自身混用');
  });

  it('单条 polite 无 tone issue', () => {
    expect(of('tone', run([{ source: '保存します' }]))).toHaveLength(0);
  });

  it('ください 不触发 plain，与丁寧体同批无 tone issue', () => {
    const ts = of('tone', run([{ source: 'クリックしてください。' }, { source: '保存します。' }]));
    expect(ts).toHaveLength(0);
  });

  it('いただきます 为 polite，非 mixed', () => {
    // 单条：若被误判为 mixed 会触发自身混用 warning
    expect(of('tone', run([{ source: 'いただきます。' }]))).toHaveLength(0);
    // 批级：与常体同批时应作为 polite 参与混用判定
    expect(of('tone', run([{ source: 'いただきます。' }, { source: 'これは本だ。' }]))).toHaveLength(2);
  });

  it('これは本だ / そうだ 为 plain', () => {
    expect(of('tone', run([{ source: '保存します。' }, { source: 'これは本だ。' }]))).toHaveLength(2);
    expect(of('tone', run([{ source: '保存します。' }, { source: 'そうだ。' }]))).toHaveLength(2);
  });

  it('本だね 为 plain（句末助词接续）', () => {
    expect(of('tone', run([{ source: '保存します。' }, { source: '本だね。' }]))).toHaveLength(2);
  });

  it('まだです 为 polite，非 mixed', () => {
    expect(of('tone', run([{ source: 'まだです。' }]))).toHaveLength(0);
  });

  it('词内 だ 不误触发 plain', () => {
    for (const w of ['ください', 'ただいま', 'ただし', 'だけ', 'だめ']) {
      expect(of('tone', run([{ source: w }, { source: '保存します。' }]))).toHaveLength(0);
    }
  });
});
