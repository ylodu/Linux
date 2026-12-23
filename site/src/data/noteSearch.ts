import { notes } from './notes';
import { correctionMap } from './corrections';
import type { NoteItem } from '../vm/types';

/** 考点条目的可搜索文本（标题、概要、小节、公式、关键词、对比表、勘误） */
export function noteHaystack(item: NoteItem): string {
  const parts: string[] = [item.title, item.summary ?? '', item.section, ...(item.formulas ?? []), ...(item.keywords ?? [])];
  for (const c of item.compare ?? []) parts.push(c.left, c.right, c.note);
  if (item.correctionId) {
    const cr = correctionMap[item.correctionId];
    if (cr) parts.push(cr.pptOriginal, cr.correct, cr.location);
  }
  return parts.join(' ').toLowerCase();
}

/** 提取 ASCII 词（命令名、路径片段、选项等），用于匹配 */
function asciiTokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z][a-z0-9_.-]{1,}/g) ?? [];
}

/** 纯 ASCII 关键词按“整词”匹配，避免单字母关键词（如 vim 的 i / a / o）误命中 find 之类的词 */
function includesKeyword(lowerText: string, keyword: string): boolean {
  if (!/^[a-z0-9_.\-]+$/.test(keyword)) return lowerText.includes(keyword);
  const esc = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9_])${esc}($|[^a-z0-9_])`).test(lowerText);
}

/**
 * 根据一段文字（如错题的知识点 / 题干）找回对应的考点条目。
 * 打分规则：命中考点关键词 > 命中考点里的命令名 > 命中考点标题中的英文词。
 */
export function matchNotes(text: string, limit = 1): NoteItem[] {
  const lower = text.toLowerCase();
  const words = new Set(asciiTokens(text));
  const scored = notes
    .map((item, idx) => {
      let score = 0;
      for (const kw of item.keywords ?? []) {
        const k = kw.toLowerCase().trim();
        if (k && includesKeyword(lower, k)) score += 8;
      }
      for (const token of asciiTokens(item.title)) {
        if (words.has(token)) score += 4;
      }
      const cmds = new Set<string>();
      for (const f of item.formulas ?? []) {
        const first = asciiTokens(f)[0];
        if (first) cmds.add(first);
      }
      for (const c of cmds) {
        if (words.has(c)) score += 5;
      }
      return { item, score, idx };
    })
    .filter((x) => x.score > 0);
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.slice(0, limit).map((x) => x.item);
}
