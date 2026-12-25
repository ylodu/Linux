import type { Check, CommandLogEntry, FsNode, VmState } from './types';
import { getNode, normalizePath, resolvePath } from './vfs';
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

/* ---------------- 语义化判定辅助（接受等价写法） ---------------- */

/** 把命令参数里的路径按“执行时所在目录”解析为规范绝对路径（支持 ~、相对路径、.、..、末尾 /） */
export function resolveLogArg(entry: CommandLogEntry, arg: string): string {
  let raw = arg;
  if (raw === '' || raw === '~') raw = '/root';
  else if (raw.startsWith('~/')) raw = '/root' + raw.slice(1);
  return normalizePath(entry.cwd ?? '/root', raw);
}

/** 所有 cd 命令最终进入的目录（绝对路径）；cd 不带参数视为家目录 /root */
export function cdTargets(log: CommandLogEntry[]): string[] {
  const out: string[] = [];
  for (const e of log) {
    if (!e.ok || e.argv[0] !== 'cd') continue;
    const arg = e.argv[1];
    if (!arg || arg === '~') out.push('/root');
    else if (arg === '-') continue;
    else out.push(resolveLogArg(e, arg));
  }
  return out;
}

/** 是否执行过“回到上一级”的 cd（cd ..、cd ../、cd ../..、cd /etc/.. 等） */
export function cdWentToParent(log: CommandLogEntry[]): boolean {
  return log.some((e) => e.ok && e.argv[0] === 'cd' && e.argv.slice(1).some((a) => /^\.\.(\/.*)?$/.test(a) || /(^|\/)\.\.\/?$/.test(a)));
}

/** 是否用绝对路径（参数以 / 开头）cd 进入了 abs */
export function cdAbsoluteTo(log: CommandLogEntry[], abs: string): boolean {
  return log.some(
    (e) => e.ok && e.argv[0] === 'cd' && (e.argv[1] ?? '').startsWith('/') && resolveLogArg(e, e.argv[1]) === abs,
  );
}

/** 是否用相对路径（参数不以 / 或 ~ 开头，配合执行时所在目录解析）cd 进入了 abs */
export function cdRelativeTo(log: CommandLogEntry[], abs: string): boolean {
  return log.some(
    (e) =>
      e.ok &&
      e.argv[0] === 'cd' &&
      !!e.argv[1] &&
      !e.argv[1].startsWith('/') &&
      !e.argv[1].startsWith('~') &&
      resolveLogArg(e, e.argv[1]) === abs,
  );
}

/** 某命令是否以解析后等于 targetAbs 的路径参数执行过（可选附加参数条件） */
export function ranOnPath(
  log: CommandLogEntry[],
  name: string,
  targetAbs: string,
  pred?: (argv: string[]) => boolean,
): boolean {
  return log.some(
    (e) =>
      e.ok &&
      e.argv[0] === name &&
      (!pred || pred(e.argv)) &&
      e.argv.slice(1).some((a) => !a.startsWith('-') && resolveLogArg(e, a) === targetAbs),
  );
}

/** 命令的位置参数（按执行时 cwd 规范化为绝对路径）；没有位置参数时返回执行时所在目录 */
export function entryPaths(e: CommandLogEntry): string[] {
  const paths = e.argv
    .slice(1)
    .filter((a) => !a.startsWith('-'))
    .map((a) => resolveLogArg(e, a));
  return paths.length > 0 ? paths : [e.cwd ?? '/root'];
}

/** 某条成功执行的命令是否满足条件（可拿到 cwd / 原始参数等上下文） */
export function ranEntry(log: CommandLogEntry[], name: string, pred: (e: CommandLogEntry) => boolean): boolean {
  return log.some((e) => e.ok && e.argv[0] === name && pred(e));
}

/**
 * 某命令是否操作过 abs（或 abs 内部）：位置参数解析后等于 abs 或以 abs/ 开头；
 * 例如 ls ~/SysBackup/Logs/、cd 进去后的 ls -l 都能匹配 /root/SysBackup/Logs。
 */
export function ranTouching(
  log: CommandLogEntry[],
  name: string,
  abs: string,
  pred?: (argv: string[]) => boolean,
): boolean {
  return ranEntry(log, name, (e) => (!pred || pred(e.argv)) && entryPaths(e).some((p) => p === abs || p.startsWith(abs + '/')));
}

/** cp 是否把 srcAbs 复制到 dstDir（或直接复制为 dstFile）——兼容绝对/相对/~ 写法与重命名 */
export function ranCopyTo(log: CommandLogEntry[], srcAbs: string, dstDir: string): boolean {
  return ranEntry(log, 'cp', (e) => {
    const paths = entryPaths(e);
    if (paths.length < 2) return false;
    const dest = paths[paths.length - 1];
    const srcs = paths.slice(0, -1);
    const destOk = dest === dstDir || dest.startsWith(dstDir + '/');
    return destOk && srcs.some((p) => p === srcAbs);
  });
}

/** find 的起始搜索目录（没写路径时按执行时所在目录） */
export function findStartAbs(e: CommandLogEntry): string {
  const first = e.argv.slice(1).find((a) => !a.startsWith('-'));
  return first ? resolveLogArg(e, first) : (e.cwd ?? '/root');
}

const MDADM_ACTIONS: Record<string, string[]> = {
  create: ['--create', '-C'],
  detail: ['--detail', '-D'],
  fail: ['--fail', '-f'],
  remove: ['--remove', '-r'],
  add: ['--add', '-a'],
  stop: ['-S', '--stop'],
};

/** mdadm 是否执行过某个动作（长短选项都认：--create/-C、--fail/-f、--add/-a 等） */
export function mdadmAction(argv: string[], action: keyof typeof MDADM_ACTIONS): boolean {
  const names = MDADM_ACTIONS[action] ?? [];
  return argv.some((a) => names.includes(a));
}

/** 读取 mdadm 的 --level / --raid-devices / --spare-devices 数值（支持 = 写法、空格写法、长短选项） */
export function mdadmNum(argv: string[], key: 'level' | 'raid' | 'spare'): number | undefined {
  const long = key === 'level' ? '--level' : key === 'raid' ? '--raid-devices' : '--spare-devices';
  const short = key === 'level' ? '-l' : key === 'raid' ? '-n' : '-x';
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === long || a === short) {
      const v = parseInt(argv[i + 1] ?? '', 10);
      return Number.isFinite(v) ? v : undefined;
    }
    if (a.startsWith(long + '=')) {
      const v = parseInt(a.slice(long.length + 1), 10);
      return Number.isFinite(v) ? v : undefined;
    }
  }
  return undefined;
}

/** 是否用 mkfs.<fs> 或 mkfs -t <fs> 格式化了指定设备 */
export function ranMkfs(log: CommandLogEntry[], devAbs: string, fstype: string): boolean {
  return log.some((e) => {
    if (!e.ok) return false;
    if (!entryPaths(e).includes(devAbs)) return false;
    const name = e.argv[0];
    if (name === `mkfs.${fstype}`) return true;
    if (name === 'mkfs') {
      const i = e.argv.indexOf('-t');
      return i >= 0 && e.argv[i + 1] === fstype;
    }
    return false;
  });
}

/** grep 是否以“前后各至少 n 行”的上下文方式执行（-n、-C n、-Cn、-A n -B n 等写法都算） */
export function grepContext(argv: string[], n: number): boolean {
  let before = 0;
  let after = 0;
  const setC = (v: number) => {
    before = Math.max(before, v);
    after = Math.max(after, v);
  };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-A' || a === '-B' || a === '-C') {
      const v = parseInt(argv[++i] ?? '', 10);
      if (Number.isFinite(v)) {
        if (a === '-A') after = Math.max(after, v);
        else if (a === '-B') before = Math.max(before, v);
        else setC(v);
      }
    } else if (/^-[ABC]\d+$/.test(a)) {
      const v = parseInt(a.slice(2), 10);
      if (a[1] === 'A') after = Math.max(after, v);
      else if (a[1] === 'B') before = Math.max(before, v);
      else setC(v);
    } else if (/^-\d+$/.test(a)) {
      setC(parseInt(a.slice(1), 10));
    }
  }
  return before >= n && after >= n;
}

/** 命令参数中的短选项是否包含指定字母（如 ls -laR 包含 l、a、R） */
export function hasFlag(argv: string[], chars: string): boolean {
  const flags = argv
    .slice(1)
    .filter((a) => a.startsWith('-') && !a.startsWith('--'))
    .join('');
  return [...chars].every((c) => flags.includes(c));
}

/**
 * 提取 tar 的选项字母：兼容 -czvf、-cvzf、分开写 -c -z -v -f，
 * 以及旧式无横线写法（第一个参数为纯字母，如 tzvf）。
 */
export function tarOptionLetters(argv: string[]): string {
  let out = '';
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('-') && !a.startsWith('--')) out += a.slice(1);
    else if (i === 1 && /^[a-zA-Z]+$/.test(a)) return out + a;
  }
  return out;
}

/** rm 是否同时带了递归（-r 或 -R）和强制（-f）选项，兼容 -rf / -fr / -Rf / -r -f 等写法 */
export function hasRecursiveForce(argv: string[]): boolean {
  const flags = argv
    .slice(1)
    .filter((a) => a.startsWith('-') && !a.startsWith('--'))
    .join('');
  return (flags.includes('r') || flags.includes('R')) && flags.includes('f');
}
