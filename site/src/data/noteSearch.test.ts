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

  it('优先选与错题同项目的考点（项目2 的 grep 不被 /etc/passwd 带偏）', () => {
    expect(matchNotes('用 grep 在 /etc/passwd 中查找 root', { project: 2 })[0]?.id).toBe('p2-grep');
    expect(matchNotes('用 grep 查看了 /etc/passwd 与 /etc/shadow', { project: 3 })[0]?.id).toBe('p3-passwd');
  });

  it('题目标题含多个命令时，仍按得分点本身定位', () => {
    const ctx = '课堂小练习5：head / tail / cat / more / ls 组合';
    expect(matchNotes('用 more 查看过 /etc/fstab', { project: 2, context: ctx })[0]?.id).toBe('p2-more-less');
    expect(matchNotes('用 cat -n 查看 /etc/profile（每行编号）', { project: 2, context: ctx })[0]?.id).toBe('p2-cat');
    expect(matchNotes('用 ls -laR（含 a 与 R）递归列出隐藏文件', { project: 2, context: ctx })[0]?.id).toBe('p2-ls');
  });

  it('不再把相近关键词误配到无关考点', () => {
    expect(matchNotes('用 whereis 查找 rpm 位置', { project: 2 })[0]?.id).toBe('p2-whereis');
    expect(matchNotes('用 id bob 验证过所属组', { project: 3 })[0]?.id).toBe('p3-other');
    expect(matchNotes('/dev/nvme0n2 的分区已删除', { project: 5 })[0]?.id).toBe('p5-fdisk-keys');
    expect(matchNotes('下面哪个选项正确描述了文件属性中的 -rw-r--r--？', { project: 4 })[0]?.id).toBe('p4-perm-bits');
  });

  it('无匹配时返回空数组', () => {
    expect(matchNotes('这是一段没有任何考点的普通文字')).toEqual([]);
  });
});
