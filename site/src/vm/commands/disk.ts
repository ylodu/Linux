import type { CmdFunc } from '../ctx';
import type { VmState } from '../types';
import { basename, dirname, getDir, getNode, joinPath, resolvePath, walk } from '../vfs';
import { humanBytes, humanMB, padRight } from '../util';
import { getFileContent } from '../content';
import { TYPE_NAMES, findBlock, normalizeBlockPath, setBlockFsType } from '../block';

const err = (msg: string, ok = false) => ({ out: msg, ok });

const UUID_MAP: Record<string, string> = {
  'c7f78d0f-6446-4d1a-97a7-30c1342f30c9': '/dev/nvme0n1p3',
  '0a759e3a-bb79-4b28-9db3-7c413e64ad6c': '/dev/nvme0n1p2',
};

export interface FstabRow {
  device: string;
  mountPoint: string;
  fstype: string;
  options: string;
  dump: string;
  pass: string;
  raw: string;
}

export function parseFstabText(text: string): FstabRow[] {
  const rows: FstabRow[] = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const parts = t.split(/\s+/);
    if (parts.length < 4) continue;
    rows.push({
      device: parts[0],
      mountPoint: parts[1],
      fstype: parts[2],
      options: parts[3],
      dump: parts[4] ?? '0',
      pass: parts[5] ?? '0',
      raw: t,
    });
  }
  return rows;
}

export function resolveFstabDevice(dev: string): string {
  if (dev.startsWith('UUID=')) {
    const uuid = dev.slice(5).replace(/^"|"$/g, '');
    return UUID_MAP[uuid] ?? dev;
  }
  return normalizeBlockPath(dev);
}

export function buildMountOptions(opts: string): string {
  const parts = opts.split(',').map((x) => x.trim()).filter(Boolean);
  const has = (...names: string[]) => parts.some((p) => names.includes(p));
  const quota: string[] = [];
  if (has('uquota', 'usrquota')) quota.push('usrquota');
  if (has('gquota', 'grpquota')) quota.push('grpquota');
  return `rw,relatime,attr2,inode64,${quota.length ? quota.join(',') : 'noquota'}`;
}

export function syncQuotaEnabled(s: VmState): void {
  const home = s.mounts.find((m) => m.mountPoint === '/home');
  s.quotas.enabled = !!home && home.options.includes('usrquota');
}

function fstabContent(s: VmState): string {
  const node = getNode(s, '/etc/fstab');
  if (!node || node.type !== 'file') return '';
  return getFileContent(s, '/etc/fstab', node);
}

/** 按 /etc/fstab 重新挂载（重启 / mount -a 使用）。返回逐行结果。 */
export function applyFstab(s: VmState): string[] {
  const msgs: string[] = [];
  const rows = parseFstabText(fstabContent(s));
  s.mounts = [];
  s.swaps = [];
  for (const row of rows) {
    const dev = resolveFstabDevice(row.device);
    if (row.fstype === 'swap') {
      const norm = dev.startsWith('/dev/') ? normalizeBlockPath(dev) : dev;
      if (!s.swapMarked.includes(norm)) {
        msgs.push(`[失败] ${row.device} swap：设备未用 mkswap 格式化`);
        continue;
      }
      if (!s.swaps.includes(norm)) s.swaps.push(norm);
      msgs.push(`[成功] ${row.device} → swap`);
      continue;
    }
    const ref = findBlock(s, dev);
    if (!ref) {
      msgs.push(`[失败] ${row.device} → ${row.mountPoint}：设备不存在`);
      continue;
    }
    if (ref.kind === 'partition' && ref.partition?.kind === 'extended') {
      msgs.push(`[失败] ${row.device} → ${row.mountPoint}：扩展分区不能直接挂载`);
      continue;
    }
    if (!ref.fstype) {
      msgs.push(`[失败] ${row.device} → ${row.mountPoint}：未知的文件系统类型`);
      continue;
    }
    if (ref.fstype !== row.fstype) {
      msgs.push(`[失败] ${row.device} → ${row.mountPoint}：文件系统类型不匹配（实际 ${ref.fstype}）`);
      continue;
    }
    const mp = row.mountPoint;
    const mpNode = getDir(s, resolvePath(s, mp));
    if (!mpNode) {
      msgs.push(`[失败] ${row.device} → ${mp}：挂载点不存在`);
      continue;
    }
    if (s.mounts.some((m) => m.mountPoint === mp)) {
      msgs.push(`[跳过] ${mp}：已经挂载`);
      continue;
    }
    s.mounts.push({
      device: ref.path,
      mountPoint: mp,
      fstype: row.fstype,
      options: buildMountOptions(row.options),
    });
    msgs.push(`[成功] ${row.device} → ${mp} (${row.fstype})`);
  }
  syncQuotaEnabled(s);
  return msgs;
}

/* ---------------- lsblk ---------------- */

export const lsblkCmd: CmdFunc = ({ s }) => {
  const lines: string[] = [];
  lines.push(`${padRight('NAME', 14)}${padRight('SIZE', 7)}${padRight('TYPE', 7)}MOUNTPOINT`);
  const order = ['nvme0n1', 'nvme0n2', 'nvme0n3', 'sda', 'sdb', 'sdc', 'sdd'];
  for (const name of order) {
    const disk = s.disks[name];
    if (!disk) continue;
    lines.push(`${padRight(name, 14)}${padRight(humanMB(disk.sizeMB), 7)}${padRight('disk', 7)}`);
    disk.partitions
      .slice()
      .sort((a, b) => a.number - b.number)
      .forEach((p, idx) => {
        const isLast = idx === disk.partitions.length - 1;
        const prefix = isLast ? '└─' : '├─';
        const pname = name.startsWith('nvme') ? `${name}p${p.number}` : `${name}${p.number}`;
        const pmp = s.mounts.find((m) => normalizeBlockPath(m.device) === `/dev/${pname}`)?.mountPoint ?? '';
        lines.push(`${padRight(`${prefix}${pname}`, 14)}${padRight(humanMB(p.sizeMB), 7)}${padRight('part', 7)}${pmp}`);
      });
  }
  for (const arr of Object.values(s.raids)) {
    if (arr.state === 'stopped') continue;
    const ref = findBlock(s, arr.name);
    const mp = s.mounts.find((m) => normalizeBlockPath(m.device) === arr.name)?.mountPoint ?? '';
    const short = basename(arr.name);
    lines.push(`${padRight(short, 14)}${padRight(humanMB(ref?.sizeMB ?? 0), 7)}${padRight(`raid${arr.level}`, 7)}${mp}`);
  }
  for (const lv of s.lvm.lvs) {
    const dev = `/dev/${lv.vg}/${lv.name}`;
    const mp = s.mounts.find((m) => normalizeBlockPath(m.device) === dev)?.mountPoint ?? '';
    lines.push(`${padRight(`${lv.vg}-${lv.name}`, 14)}${padRight(humanMB(lv.sizeMB), 7)}${padRight('lvm', 7)}${mp}`);
  }
  return { out: lines.join('\n') };
};

/* ---------------- fdisk ---------------- */

export function fdiskListText(s: VmState, only?: string): string {
  const lines: string[] = [];
  const order = ['nvme0n1', 'nvme0n2', 'nvme0n3', 'sda', 'sdb', 'sdc', 'sdd'];
  for (const name of order) {
    if (only && name !== only) continue;
    const disk = s.disks[name];
    if (!disk) continue;
    const bytes = disk.sizeMB * 1024 * 1024;
    const sectors = disk.sizeMB * 2048;
    lines.push(`Disk /dev/${disk.name}：${humanMB(disk.sizeMB)}，${bytes} 字节，${sectors} 个扇区`);
    lines.push(`磁盘标签类型：${disk.label}`);
    if (disk.partitions.length > 0) {
      lines.push('设备           启动       起点       末尾       扇区   大小 Id 类型');
      const sorted = disk.partitions.slice().sort((a, b) => a.number - b.number);
      for (const p of sorted) {
        const dev = disk.name.startsWith('nvme') ? `/dev/${disk.name}p${p.number}` : `/dev/${disk.name}${p.number}`;
        const start = Math.round(p.startMB * 2048);
        const sectorsP = Math.round(p.sizeMB * 2048);
        const end = start + sectorsP - 1;
        lines.push(
          `${padRight(dev, 15)}${padRight('', 6)}${padRight(String(start), 11)}${padRight(String(end), 11)}${padRight(String(sectorsP), 9)} ${padRight(humanMB(p.sizeMB), 5)}${p.typeId} ${TYPE_NAMES[p.typeId] ?? 'Linux'}`,
        );
      }
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

export const fdiskCmd: CmdFunc = ({ s, args, openInteractive }) => {
  if (args.includes('-l')) {
    const listed = args.find((a) => !a.startsWith('-'));
    if (!listed) return { out: fdiskListText(s) };
    const listedName = listed.replace('/dev/', '');
    if (!s.disks[listedName]) return err(`fdisk: 无法打开 ${listed}: 没有那个文件或目录`);
    return { out: fdiskListText(s, listedName) };
  }
  const dev = args.find((a) => !a.startsWith('-'));
  if (!dev) return err('fdisk: 缺少设备参数（用法：fdisk /dev/sdb 或 fdisk -l）');
  const name = dev.replace('/dev/', '');
  const disk = s.disks[name];
  if (!disk) return err(`fdisk: 无法打开 ${dev}: 没有那个设备`);
  if (!openInteractive) return err('fdisk: 当前环境不支持交互模式');
  openInteractive({
    kind: 'fdisk',
    diskName: name,
    draft: JSON.parse(JSON.stringify(disk.partitions)) as typeof disk.partitions,
    step: 'menu',
  });
  return {
    out: `欢迎使用 fdisk (util-linux 2.32.1)。\n更改将停留在内存中，直到您决定将更改写入硬盘。\n使用写入命令前请三思。\n\n${dev}：${humanMB(disk.sizeMB)}，${disk.sizeMB * 1024 * 1024} 字节，${disk.sizeMB * 2048} 个扇区`,
    ok: true,
  };
};

/* ---------------- mkfs ---------------- */

function runMkfs(s: VmState, fstype: string, devArg: string | undefined) {
  if (!devArg) return err('mkfs: 缺少设备参数');
  if (!['xfs', 'ext4', 'ext3', 'vfat'].includes(fstype)) return err(`mkfs: 不支持的文件系统类型 '${fstype}'`);
  const ref = findBlock(s, devArg);
  if (!ref) return err(`mkfs.${fstype}: ${devArg}: 没有那个设备`);
  if (s.mounts.some((m) => normalizeBlockPath(m.device) === ref.path)) {
    return err(`mkfs.${fstype}: ${devArg}: 已挂载，无法格式化（请先卸载）`);
  }
  if (ref.kind === 'partition' && ref.partition?.kind === 'extended') {
    return err(`mkfs.${fstype}: ${devArg}: 扩展分区不能创建文件系统`);
  }
  setBlockFsType(s, ref.path, fstype);
  const sizeKB = Math.round(ref.sizeMB * 1024);
  if (fstype === 'xfs') {
    return {
      out: `meta-data=${ref.path}              isize=512    agcount=4, agsize=${Math.round(sizeKB / 16)} blks\n         =                       sectsz=512   attr=2, projid32bit=1\ndata     =                       bsize=4096   blocks=${Math.round(sizeKB / 4)}, imaxpct=25\nnaming   =version 2              bsize=4096   ascii-ci=0, ftype=1\nlog      =internal log           bsize=4096   blocks=1280, version=2\nrealtime =none                   extsz=4096   blocks=0, rtextents=0`,
    };
  }
  if (fstype === 'vfat') {
    return { out: `mkfs.fat 4.1 (2017-01-24)\n${devArg} 已格式化为 vfat` };
  }
  return {
    out: `mke2fs 1.45.4 (23-Sep-2019)\n创建文件系统带有 ${sizeKB / 4} 个 4k 块和 ${Math.round(sizeKB / 16)} 个 inode\n正在写入 inode 表：完成\n创建日志 (8192 个块)：完成\n写入超级块和文件系统账户统计信息：完成`,
  };
}

export const mkfsCmd: CmdFunc = ({ s, args }) => {
  let type = '';
  let dev = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-t') type = args[++i];
    else if (a.startsWith('-')) continue;
    else dev = a;
  }
  if (!type) return err('mkfs: 请使用 -t 指定文件系统类型（如 mkfs -t xfs /dev/sdb1）');
  return runMkfs(s, type, dev);
};

const mkfsVariant = (type: string): CmdFunc => ({ s, args }) => {
  const dev = args.filter((a) => !a.startsWith('-')).pop();
  return runMkfs(s, type, dev);
};

/* ---------------- mount / umount ---------------- */

function mountList(s: VmState): string {
  return s.mounts.map((m) => `${m.device} on ${m.mountPoint} type ${m.fstype} (${m.options})`).join('\n');
}

export const mountCmd: CmdFunc = ({ s, args }) => {
  let fstype = '';
  let opts = '';
  let all = false;
  let ro = false;
  const operands: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-t') fstype = args[++i] ?? '';
    else if (a === '-o') opts = args[++i] ?? '';
    else if (a === '-a') all = true;
    else if (a === '-r') ro = true;
    else if (a === '-w') ro = false;
    else if (a.startsWith('-') && a.length > 1) continue;
    else operands.push(a);
  }
  if (all) {
    const msgs = applyFstab(s);
    return { out: msgs.join('\n'), ok: true };
  }
  if (operands.length === 0) return { out: mountList(s) };
  if (operands.length < 2) return err('mount: 需要指定设备和挂载点');
  const [devArg, mpArg] = operands;
  const dev = normalizeBlockPath(devArg);
  const ref = findBlock(s, dev);
  if (!ref) return err(`mount: ${devArg}: 找不到对应的设备`);
  if (!ref.fstype) return err(`mount: ${devArg}: 未知的文件系统类型`);
  if (fstype && fstype !== ref.fstype) return err(`mount: ${devArg}: 文件系统类型错误（实际 ${ref.fstype}）`);
  const mp = resolvePath(s, mpArg);
  const mpNode = getDir(s, mp);
  if (!mpNode) return err(`mount: ${mpArg}: 挂载点不存在`);
  if (s.mounts.some((m) => m.mountPoint === mp)) return err(`mount: ${mpArg}: 已经挂载`);
  if (s.mounts.some((m) => normalizeBlockPath(m.device) === ref.path)) return err(`mount: ${devArg}: 已经挂载在别处`);
  const activeOptions = ro ? 'ro,relatime' : opts ? buildMountOptions(opts) : 'rw,relatime';
  s.mounts.push({ device: ref.path, mountPoint: mp, fstype: ref.fstype, options: activeOptions });
  syncQuotaEnabled(s);
  return { ok: true };
};

export const umountCmd: CmdFunc = ({ s, args }) => {
  const operands = args.filter((a) => !a.startsWith('-'));
  if (operands.length === 0) return err('umount: 缺少操作数');
  const out: string[] = [];
  let ok = true;
  for (const op of operands) {
    const isDev = op.startsWith('/dev/');
    const norm = isDev ? normalizeBlockPath(op) : resolvePath(s, op);
    const idx = s.mounts.findIndex((m) => (isDev ? normalizeBlockPath(m.device) === norm : m.mountPoint === norm));
    if (idx === -1) {
      out.push(`umount: ${op}: 未挂载`);
      ok = false;
      continue;
    }
    s.mounts.splice(idx, 1);
  }
  syncQuotaEnabled(s);
  return { out: out.join('\n'), ok };
};

/* ---------------- df / du ---------------- */

function subtreeBytes(s: VmState, abs: string): number {
  const node = getNode(s, abs);
  if (!node) return 0;
  if (node.type === 'file') return node.size;
  let total = 4096;
  for (const [name, child] of Object.entries(node.children)) {
    total += subtreeBytes(s, joinPath(abs, name));
  }
  return total;
}

export const dfCmd: CmdFunc = ({ s, args }) => {
  const flags = new Set<string>();
  const operands: string[] = [];
  for (const a of args) {
    if (a.startsWith('-') && a.length > 1) for (const ch of a.slice(1)) flags.add(ch);
    else operands.push(a);
  }
  const human = flags.has('h');
  const withType = flags.has('T');
  const fmt = (mb: number) => (human ? humanMB(mb) : String(Math.round(mb * 1024)));
  let mounts = s.mounts.slice();
  if (operands.length > 0) {
    const op = operands[0];
    const target = op.startsWith('/') ? op : resolvePath(s, op);
    const norm = normalizeBlockPath(op);
    mounts = mounts.filter(
      (m) =>
        m.mountPoint === target ||
        normalizeBlockPath(m.device) === norm ||
        (m.mountPoint !== '/' && target.startsWith(m.mountPoint + '/')) ||
        (m.mountPoint === '/' && !s.mounts.some((x) => x.mountPoint !== '/' && target.startsWith(x.mountPoint + '/'))),
    );
  }
  const header = withType
    ? `${padRight('文件系统', 24)}${padRight('类型', 6)}${padRight('容量', 7)}${padRight('已用', 7)}${padRight('可用', 7)}${padRight('已用%', 6)}挂载点`
    : `${padRight('文件系统', 24)}${padRight('容量', 7)}${padRight('已用', 7)}${padRight('可用', 7)}${padRight('已用%', 6)}挂载点`;
  const lines = [header];
  for (const m of mounts) {
    const ref = findBlock(s, m.device);
    const size = ref ? ref.sizeMB : m.mountPoint === '/home' ? 8192 : m.mountPoint === '/' ? 37273 : 1024;
    let used: number;
    if (m.mountPoint === '/home') used = 86 + Math.ceil(subtreeBytes(s, '/home') / (1024 * 1024));
    else if (m.mountPoint === '/') used = 9548 + Math.ceil(subtreeBytes(s, '/root') / (1024 * 1024));
    else used = Math.max(1, Math.ceil(subtreeBytes(s, m.mountPoint) / (1024 * 1024)));
    const avail = Math.max(0, size - used);
    const pct = `${Math.min(100, Math.round((used / size) * 100))}%`;
    const typeCol = withType ? padRight(m.fstype, 6) : '';
    lines.push(
      `${padRight(m.device, 24)}${typeCol}${padRight(fmt(size), 7)}${padRight(fmt(used), 7)}${padRight(fmt(avail), 7)}${padRight(pct, 6)}${m.mountPoint}`,
    );
  }
  return { out: lines.join('\n') };
};

export const duCmd: CmdFunc = ({ s, args }) => {
  const flags = new Set<string>();
  const operands: string[] = [];
  for (const a of args) {
    if (a.startsWith('-') && a.length > 1) for (const ch of a.slice(1)) flags.add(ch);
    else operands.push(a);
  }
  const targetArg = operands[0] ?? '';
  const abs = targetArg === '' ? s.cwd : resolvePath(s, targetArg);
  const node = getNode(s, abs);
  if (!node) return err(`du: 无法访问 '${targetArg}': 没有那个文件或目录`);
  const fmt = (bytes: number): string => {
    if (flags.has('b')) return String(bytes);
    if (flags.has('h')) return humanBytes(bytes);
    return String(Math.ceil(bytes / 1024));
  };
  const out: string[] = [];
  if (flags.has('s')) {
    out.push(`${fmt(subtreeBytes(s, abs))}\t${targetArg || '.'}`);
    return { out: out.join('\n') };
  }
  const showAll = flags.has('a');
  const items = walk(s, abs, true);
  // 目录项只显示目录自身大小，文件显示大小
  for (const it of items) {
    if (it.node.type === 'file') {
      if (showAll) out.push(`${fmt(it.node.size)}\t${it.path}`);
    } else {
      const size = subtreeBytes(s, it.path);
      out.push(`${fmt(size)}\t${it.path}`);
    }
  }
  return { out: out.join('\n') };
};

/* ---------------- fsck / swap ---------------- */

export const fsckCmd: CmdFunc = ({ s, args }) => {
  const dev = args.filter((a) => !a.startsWith('-')).pop();
  if (!dev) return err('fsck: 缺少设备参数');
  const norm = normalizeBlockPath(dev);
  if (s.mounts.some((m) => normalizeBlockPath(m.device) === norm)) {
    return err(`fsck: 文件系统 ${dev} 已挂载，无法检查（请先 umount）`);
  }
  const ref = findBlock(s, norm);
  if (!ref) return err(`fsck: ${dev}: 没有那个设备`);
  if (!ref.fstype) return err(`fsck: ${dev}: 无法确定文件系统类型`);
  if (ref.fstype === 'xfs') {
    return { out: `fsck，来自 util-linux 2.32.1\n/usr/sbin/fsck.xfs: XFS file system.` };
  }
  return { out: `fsck，来自 util-linux 2.32.1\nfsck.${ref.fstype}: ${dev}: clean, 11/32768 files, 1/131072 blocks` };
};

function swapTarget(s: VmState, arg: string): { key: string; sizeMB?: number } | null {
  if (arg.startsWith('/dev/')) {
    const norm = normalizeBlockPath(arg);
    const ref = findBlock(s, norm);
    if (!ref) return null;
    return { key: norm, sizeMB: ref.sizeMB };
  }
  const abs = resolvePath(s, arg);
  const node = getNode(s, abs);
  if (!node || node.type !== 'file') return null;
  return { key: abs, sizeMB: node.size / (1024 * 1024) };
}

export const mkswapCmd: CmdFunc = ({ s, args }) => {
  const arg = args.filter((a) => !a.startsWith('-')).pop();
  if (!arg) return err('mkswap: 缺少设备或文件参数');
  const t = swapTarget(s, arg);
  if (!t) return err(`mkswap: ${arg}: 没有那个设备或文件`);
  if (arg.startsWith('/dev/')) setBlockFsType(s, t.key, 'swap');
  if (!s.swapMarked.includes(t.key)) s.swapMarked.push(t.key);
  const kib = Math.round((t.sizeMB ?? 0) * 1024);
  return { out: `正在设置交换空间版本 1，大小 = ${kib} KiB\n无标签，UUID=simulated-swap-${Date.now() % 100000}` };
};

export const swaponCmd: CmdFunc = ({ s, args }) => {
  const arg = args.filter((a) => !a.startsWith('-')).pop();
  if (!arg) return err('swapon: 缺少设备或文件参数');
  const t = swapTarget(s, arg);
  const key = arg.startsWith('/dev/') ? normalizeBlockPath(arg) : resolvePath(s, arg);
  if (!t || !s.swapMarked.includes(key)) return err(`swapon: ${arg}: 读取交换区头失败：无效的参数`);
  if (s.swaps.includes(key)) return err(`swapon: ${arg}: 设备或资源忙（交换空间已激活）`);
  s.swaps.push(key);
  return { ok: true };
};

export const swapoffCmd: CmdFunc = ({ s, args }) => {
  const arg = args.filter((a) => !a.startsWith('-')).pop();
  if (!arg) return err('swapoff: 缺少设备或文件参数');
  const key = arg.startsWith('/dev/') ? normalizeBlockPath(arg) : resolvePath(s, arg);
  if (!s.swaps.includes(key)) return err(`swapoff: ${arg}: 未激活的交换空间`);
  s.swaps = s.swaps.filter((x) => x !== key);
  return { ok: true };
};

export function swapTotalMB(s: VmState): number {
  let total = 0;
  for (const sw of s.swaps) {
    if (sw.startsWith('/dev/')) {
      const ref = findBlock(s, sw);
      total += ref?.sizeMB ?? 0;
    } else {
      const node = getNode(s, sw);
      if (node && node.type === 'file') total += node.size / (1024 * 1024);
    }
  }
  return total;
}

export const diskCommands: Record<string, CmdFunc> = {
  lsblk: lsblkCmd,
  fdisk: fdiskCmd,
  mkfs: mkfsCmd,
  'mkfs.xfs': mkfsVariant('xfs'),
  'mkfs.ext4': mkfsVariant('ext4'),
  'mkfs.ext3': mkfsVariant('ext3'),
  'mkfs.vfat': mkfsVariant('vfat'),
  mount: mountCmd,
  umount: umountCmd,
  df: dfCmd,
  du: duCmd,
  fsck: fsckCmd,
  mkswap: mkswapCmd,
  swapon: swaponCmd,
  swapoff: swapoffCmd,
};

void dirname;
void walk;
