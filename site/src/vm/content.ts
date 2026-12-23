import type { FileNode, VmState } from './types';
import { renderSpecial } from './users';

/** 读取文件内容的统一入口：/etc/passwd 等特殊文件实时渲染 */
export function getFileContent(s: VmState, abs: string, node?: FileNode): string {
  const sp = renderSpecial(s, abs);
  if (sp !== null) return sp;
  if (!node) return '';
  return node.content;
}

export function linesOf(text: string): string[] {
  if (!text) return [];
  const t = text.endsWith('\n') ? text.slice(0, -1) : text;
  return t === '' ? [] : t.split('\n');
}
