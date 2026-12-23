import { describe, it, expect } from 'vitest';
import { matchNotes } from './noteSearch';

describe('matchNotes 错题知识点溯源', () => {
  it('命令类得分点能匹配到对应考点', () => {
    expect(matchNotes('用 find /etc -name "*.conf" 查找')[0]?.id).toBe('p2-find');
    expect(matchNotes('用 grep -v 过滤注释行与空行')[0]?.id).toBe('p2-grep');
    expect(matchNotes('用 head -n 5 查看前 5 行')[0]?.id).toBe('p2-head-tail');
    expect(matchNotes('用 more 查看过 /etc/fstab')[0]?.id).toBe('p2-more-less');
    expect(matchNotes('用 tar -tzvf 不解压查看了包内容')[0]?.id).toBe('p2-tar');
  });

  it('无匹配时返回空数组', () => {
    expect(matchNotes('这是一段没有任何考点的普通文字')).toEqual([]);
  });
});
