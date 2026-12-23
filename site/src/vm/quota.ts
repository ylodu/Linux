import type { QuotaLimit, VmState } from './types';
import { walk } from './vfs';
import { userGroupNames } from './users';

export function parseQuotaKB(str: string): number | null {
  const m = /^(\d+(?:\.\d+)?)([kmg]?)$/i.exec(str.trim());
  if (!m) return null;
  const v = parseFloat(m[1]);
  const u = (m[2] || '').toLowerCase();
  if (u === 'k' || u === '') return Math.round(v);
  if (u === 'm') return Math.round(v * 1024);
  if (u === 'g') return Math.round(v * 1024 * 1024);
  return null;
}

export function refreshQuotaUsage(s: VmState): void {
  const usage: VmState['quotas']['usage'] = {};
  for (const item of walk(s, '/home')) {
    if (item.node.type !== 'file') continue;
    const owner = item.node.owner;
    if (!usage[owner]) usage[owner] = { blocksKB: 0, inodes: 0, group: '' };
    usage[owner].blocksKB += Math.ceil(item.node.size / 1024);
    usage[owner].inodes += 1;
  }
  for (const name of Object.keys(usage)) {
    const u = s.users[name];
    const names = u ? userGroupNames(s, name) : [];
    usage[name].group = names[0] ?? '';
  }
  s.quotas.usage = usage;
}

export interface QuotaCheckResult {
  allowedBytes: number;
  allowedInodes: number;
  hardBlocked: boolean;
  error?: string;
  warning?: string;
}

/** 检查某用户写入 /home 时的配额。deltaBytes 可为负（覆盖缩小时）。 */
export function checkQuotaWrite(s: VmState, username: string, deltaBytes: number, deltaInodes: number): QuotaCheckResult {
  if (username === 'root' || !s.quotas.enabled) {
    return { allowedBytes: deltaBytes, allowedInodes: deltaInodes, hardBlocked: false };
  }
  refreshQuotaUsage(s);
  const usage = s.quotas.usage[username] ?? { blocksKB: 0, inodes: 0, group: '' };
  const groupName = usage.group || (s.users[username] ? userGroupNames(s, username)[0] ?? '' : '');
  const uLim: QuotaLimit | undefined = s.quotas.userQuotas[username];
  const gLim: QuotaLimit | undefined = s.quotas.groupQuotas[groupName];

  // 组用量：属于该组的全部用户之和
  let groupBlocks = 0;
  let groupInodes = 0;
  if (groupName) {
    for (const [uname, uu] of Object.entries(s.quotas.usage)) {
      if (uname === 'root') continue;
      if (userGroupNames(s, uname).includes(groupName)) {
        groupBlocks += uu.blocksKB;
        groupInodes += uu.inodes;
      }
    }
  } else {
    groupBlocks = usage.blocksKB;
    groupInodes = usage.inodes;
  }

  const addKB = Math.ceil(deltaBytes / 1024);
  let allowedKB = deltaBytes < 0 ? addKB : Number.POSITIVE_INFINITY;
  let allowedInodes = deltaInodes < 0 ? deltaInodes : Number.POSITIVE_INFINITY;

  const applyHard = (lim: QuotaLimit | undefined, usedKB: number, usedInodes: number) => {
    if (!lim) return;
    if (lim.bhardKB > 0) allowedKB = Math.min(allowedKB, lim.bhardKB - usedKB);
    if (lim.ihard > 0) allowedInodes = Math.min(allowedInodes, lim.ihard - usedInodes);
  };
  applyHard(uLim, usage.blocksKB, usage.inodes);
  applyHard(gLim, groupBlocks, groupInodes);

  const allowedBytes = Number.isFinite(allowedKB) ? Math.max(0, allowedKB * 1024) : deltaBytes;
  const allowedInodesOut = Number.isFinite(allowedInodes) ? allowedInodes : deltaInodes;

  let hardBlocked = false;
  let error: string | undefined;
  if (deltaBytes > 0 && allowedBytes < deltaBytes) {
    hardBlocked = true;
    error = "超出硬盘限额";
  }
  if (deltaInodes > 0 && allowedInodesOut < deltaInodes) {
    hardBlocked = true;
    error = "超出硬盘限额";
  }

  let warning: string | undefined;
  const newKB = usage.blocksKB + Math.max(0, Math.ceil(allowedBytes / 1024));
  const softHit =
    (uLim && uLim.bsoftKB > 0 && newKB > uLim.bsoftKB) || (gLim && gLim.bsoftKB > 0 && newKB > gLim.bsoftKB);
  if (softHit && !hardBlocked) {
    warning = `警告：已超出软限制，宽限期为 ${s.quotas.graceDays.block} 天`;
  }

  return { allowedBytes, allowedInodes: allowedInodesOut, hardBlocked, error, warning };
}
