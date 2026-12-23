// 固定“现在”为 2026-12-22 10:00，保证日期显示与年龄计算可复现
export const NOW_MS = Date.UTC(2026, 11, 22, 10, 0, 0);
export const DAY_MS = 86400000;

export function daysSinceEpoch(): number {
  return Math.floor(NOW_MS / DAY_MS);
}

export function mtimeText(days: number, label?: string): string {
  if (label) return label;
  const d = new Date(NOW_MS - Math.max(0, days) * DAY_MS);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth() + 1;
  const da = d.getUTCDate();
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (y !== 2026) return `${y}年 ${mo}月 ${da}日`;
  return `${mo}月 ${da} ${hh}:${mm}`;
}

/** 解析 +500M / 18G 之类，返回 MB；无单位按 MB */
export function parseSizeMB(str: string): number | null {
  const m = /^\+?(\d+(?:\.\d+)?)([KMGT]?)$/i.exec(str.trim());
  if (!m) return null;
  const v = parseFloat(m[1]);
  const u = (m[2] || 'M').toUpperCase();
  if (u === 'K') return v / 1024;
  if (u === 'M') return v;
  if (u === 'G') return v * 1024;
  if (u === 'T') return v * 1024 * 1024;
  return v;
}

/** 解析 dd 的 bs 等字节数（1M=1048576） */
export function parseBytes(str: string): number | null {
  const m = /^(\d+(?:\.\d+)?)([KMG]?)(?:i?B)?$/i.exec(str.trim());
  if (!m) return null;
  const v = parseFloat(m[1]);
  const u = (m[2] || '').toUpperCase();
  const mul = u === 'K' ? 1024 : u === 'M' ? 1024 * 1024 : u === 'G' ? 1024 * 1024 * 1024 : 1;
  return Math.round(v * mul);
}

export function humanBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)}G`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)}M`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)}K`;
  return `${bytes}`;
}

export function humanMB(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)}G`;
  if (mb >= 1) return `${Math.round(mb)}M`;
  return `${mb}K`;
}

/** 展开 /dev/sd[c-d]1、/dev/nvme0n[2-3]p1 这类字符类参数 */
export function expandDevices(args: string[]): string[] {
  const out: string[] = [];
  for (const a of args) {
    const m = /^(.*)\[([a-z0-9])-([a-z0-9])\](.*)$/i.exec(a);
    if (m) {
      const from = m[2].charCodeAt(0);
      const to = m[3].charCodeAt(0);
      for (let c = from; c <= to; c++) {
        out.push(`${m[1]}${String.fromCharCode(c)}${m[4]}`);
      }
    } else {
      out.push(a);
    }
  }
  return out;
}

/** 通配符（shell 风格 * ?）转正则 */
export function globToRegExp(glob: string): RegExp {
  let re = '^';
  for (const ch of glob) {
    if (ch === '*') re += '.*';
    else if (ch === '?') re += '.';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  re += '$';
  return new RegExp(re);
}

export function uniq<T>(arr: T[]): T[] {
  return Array.from(new Set(arr));
}

export function padRight(s: string, n: number): string {
  // 中文字符按 2 宽粗略对齐
  let w = 0;
  for (const ch of s) w += ch.charCodeAt(0) > 255 ? 2 : 1;
  return s + ' '.repeat(Math.max(0, n - w));
}
