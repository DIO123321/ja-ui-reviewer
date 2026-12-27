import { describe, expect, it } from 'vitest';
import { retrieveStyleGuide } from './retrieval';

describe('retrieveStyleGuide', () => {
  it('查询「保存」命中术语', () => {
    const r = retrieveStyleGuide('保存');
    expect(r.length).toBeGreaterThan(0);
    expect(r[0].id).toBe('term-save');
  });

  it('查询「敬語」命中敬语规则', () => {
    const r = retrieveStyleGuide('敬語');
    expect(r.some((e) => e.id === 'rule-keigo')).toBe(true);
  });

  it('无匹配返回空数组', () => {
    expect(retrieveStyleGuide('qqqqzzzz')).toEqual([]);
  });

  it('topK 限制', () => {
    expect(retrieveStyleGuide('保存してください', 3).length).toBeLessThanOrEqual(3);
    expect(retrieveStyleGuide('保存してください').length).toBeLessThanOrEqual(5);
  });

  it('空输入返回空数组', () => {
    expect(retrieveStyleGuide('')).toEqual([]);
    expect(retrieveStyleGuide('   ')).toEqual([]);
  });
});
