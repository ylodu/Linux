import type { Check, CommandLogEntry, FsNode, VmState } from './types';
import { getNode, resolvePath } from './vfs';
import { getFileContent } from './content';
import { findBlock, normalizeBlockPath } from './block';
import { parseFstabText, resolveFstabDevice } from './commands/disk';
import { refreshQuotaUsage } from './quota';
import { userGroupNames } from './users';

export const ck = (label: string, evaluate: (s: VmState, log: CommandLogEntry[]) => boolean): Check => ({
  label,
  evaluate,
});

export function nodeOf(s: VmState, p: string): FsNode | null {
  return getNode(s, resolvePath(s, p));
}

export function exists(s: VmState, p: string): boolean {
  return !!nodeOf(s, p);
}

export function notExists(s: VmState, p: string): boolean {
  return !nodeOf(s, p);
}

export function isDir(s: VmState, p: string): boolean {
  const n = nodeOf(s, p);
  return !!n && n.type === 'dir';
}

export function isFile(s: VmState, p: string): boolean {
  const n = nodeOf(s, p);
  return !!n && n.type === 'file';
}

export function contentOf(s: VmState, p: string): string | null {
  const abs = resolvePath(s, p);
  const n = getNode(s, abs);
  if (!n || n.type !== 'file') return null;
  return getFileContent(s, abs, n);
}

export function contentIncludes(s: VmState, p: string, text: string): boolean {
  const c = contentOf(s, p);
  return c !== null && c.includes(text);
}

export function modeOf(s: VmState, p: string): number | null {
  const n = nodeOf(s, p);
  return n ? n.mode & 0o7777 : null;
}

export function hasMode(s: VmState, p: string, expected: string | number): boolean {
  const m = modeOf(s, p);
  const want = typeof expected === 'number' ? expected : parseInt(expected, 8);
  return m !== null && m === want;
}

export function ownerIs(s: VmState, p: string, owner: string, group?: string): boolean {
  const n = nodeOf(s, p);
  if (!n) return false;
  return n.owner === owner && (group === undefined || n.group === group);
}

export function aclHas(s: VmState, p: string, kind: 'u' | 'g', name: string, perms?: string): boolean {
  const n = nodeOf(s, p);
  if (!n) return false;
  const val = kind === 'u' ? n.acl.users[name] : n.acl.groups[name];
  if (val === undefined) return false;
  if (!perms) return true;
  return val === perms;
}

export function attrHas(s: VmState, p: string, attr: 'i' | 'a' | 'S'): boolean {
  const n = nodeOf(s, p);
  return !!n && !!n.attrs[attr];
}

export function sizeOf(s: VmState, p: string): number | null {
  const n = nodeOf(s, p);
  return n && n.type === 'file' ? n.size : null;
}

export function archiveHas(s: VmState, p: string, substr: string): boolean {
  const n = nodeOf(s, p);
  if (!n || n.type !== 'file' || !n.archive) return false;
  return n.archive.some((e) => e.path.includes(substr));
}

export function user(s: VmState, name: string) {
  return s.users[name];
}

export function group(s: VmState, name: string) {
  return s.groups[name];
}

export function userInGroup(s: VmState, uname: string, gname: string): boolean {
  const g = s.groups[gname];
  return !!g && g.members.includes(uname);
}

export function userGroups(s: VmState, uname: string): string[] {
  return userGroupNames(s, uname);
}

export function fsType(s: VmState, dev: string): string | undefined {
  return findBlock(s, dev)?.fstype;
}

export function mounted(s: VmState, devOrMp: string, mp?: string): boolean {
  if (devOrMp.startsWith('/dev/')) {
    const norm = normalizeBlockPath(devOrMp);
    return s.mounts.some((m) => normalizeBlockPath(m.device) === norm && (mp === undefined || m.mountPoint === mp));
  }
  const target = resolvePath(s, devOrMp);
  return s.mounts.some((m) => m.mountPoint === target);
}

export function mountOf(s: VmState, dev: string): string | undefined {
  const norm = normalizeBlockPath(dev);
  return s.mounts.find((m) => normalizeBlockPath(m.device) === norm)?.mountPoint;
}

export function notMounted(s: VmState, dev: string): boolean {
  return mountOf(s, dev) === undefined;
}

export function fstabHas(s: VmState, device: string, mountPoint: string, fstype?: string): boolean {
  const c = contentOf(s, '/etc/fstab');
  if (c === null) return false;
  const rows = parseFstabText(c);
  return rows.some((r) => {
    const dev = resolveFstabDevice(r.device);
    return (
      dev === normalizeBlockPath(device) &&
      r.mountPoint === mountPoint &&
      (fstype === undefined || r.fstype === fstype)
    );
  });
}

export function fstabQuotaEnabled(s: VmState): boolean {
  const c = contentOf(s, '/etc/fstab');
  if (c === null) return false;
  const rows = parseFstabText(c);
  const home = rows.find((r) => r.mountPoint === '/home');
  if (!home) return false;
  return /(uquota|usrquota)/.test(home.options) && /(gquota|grpquota)/.test(home.options);
}

export function partitionOf(s: VmState, diskName: string, num: number) {
  return s.disks[diskName]?.partitions.find((p) => p.number === num);
}

export function partitionsOf(s: VmState, diskName: string) {
  return s.disks[diskName]?.partitions ?? [];
}

export function raidOf(s: VmState, name: string) {
  const key = name.startsWith('/dev/') ? name : `/dev/${name}`;
  return s.raids[key];
}

export function raidMemberState(s: VmState, md: string, dev: string): string | undefined {
  const arr = raidOf(s, md);
  if (!arr) return undefined;
  const norm = normalizeBlockPath(dev);
  return arr.members.find((m) => m.device === norm)?.state;
}

export function pvOf(s: VmState, dev: string) {
  return s.lvm.pvs.find((p) => p.device === normalizeBlockPath(dev));
}

export function vgOf(s: VmState, name: string) {
  return s.lvm.vgs.find((v) => v.name === name);
}

export function lvOf(s: VmState, vg: string, name: string) {
  return s.lvm.lvs.find((l) => l.vg === vg && l.name === name);
}

export function swapActive(s: VmState, target: string): boolean {
  const key = target.startsWith('/dev/') ? normalizeBlockPath(target) : resolvePath(s, target);
  return s.swaps.includes(key);
}

export function quotaUsageOf(s: VmState, uname: string) {
  refreshQuotaUsage(s);
  return s.quotas.usage[uname] ?? { blocksKB: 0, inodes: 0, group: '' };
}

/* ---------------- 命令记录判定 ---------------- */

export function ran(log: CommandLogEntry[], name: string): boolean {
  return log.some((e) => e.ok && e.argv[0] === name);
}

export function ranWith(log: CommandLogEntry[], name: string, pred: (argv: string[], raw: string) => boolean): boolean {
  return log.some((e) => e.ok && e.argv[0] === name && pred(e.argv, e.raw));
}

export function rawIncludes(log: CommandLogEntry[], substr: string): boolean {
  return log.some((e) => e.ok && e.raw.includes(substr));
}

/** 某命令的任意一次执行中，所有给定片段都出现在参数里 */
export function ranHaving(log: CommandLogEntry[], name: string, ...fragments: string[]): boolean {
  return log.some((e) => {
    if (e.argv[0] !== name) return false;
    const joined = e.argv.join(' ');
    return fragments.every((f) => joined.includes(f));
  });
}

/** 命令参数中的短选项是否包含指定字母（如 ls -laR 包含 l、a、R） */
export function hasFlag(argv: string[], chars: string): boolean {
  const flags = argv
    .slice(1)
    .filter((a) => a.startsWith('-') && !a.startsWith('--'))
    .join('');
  return [...chars].every((c) => flags.includes(c));
}
