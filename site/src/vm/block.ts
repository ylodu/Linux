import type { LvRecord, Partition, RaidArray, VmState } from './types';

export interface BlockRef {
  path: string; // 规范化设备路径，如 /dev/sdb1、/dev/md0、/dev/vg0/lv0
  kind: 'partition' | 'md' | 'lv' | 'file';
  sizeMB: number;
  fstype?: string;
  diskName?: string;
  partition?: Partition;
  md?: RaidArray;
  lv?: LvRecord;
  vgName?: string;
}

export function normalizeBlockPath(p: string): string {
  if (p.startsWith('/dev/mapper/')) {
    const rest = p.slice('/dev/mapper/'.length);
    const idx = rest.indexOf('-');
    if (idx > 0) return `/dev/${rest.slice(0, idx)}/${rest.slice(idx + 1)}`;
  }
  return p;
}

export function findBlock(s: VmState, rawPath: string): BlockRef | null {
  const path = normalizeBlockPath(rawPath);
  // RAID
  const md = /^\/dev\/(md\d+)$/.exec(path);
  if (md) {
    const arr = s.raids[path];
    if (!arr) return null;
    let memberSize = 0;
    for (const m of arr.members) {
      if (m.state === 'active' || m.state === 'spare') {
        const ref = findPartition(s, m.device);
        if (ref) {
          memberSize = ref.sizeMB;
          break;
        }
      }
    }
    const dataDisks = Math.max(1, arr.raidDevices - (arr.level === 5 || arr.level === 3 ? 1 : 0));
    const sizeMB = arr.level === 1 ? memberSize : memberSize * dataDisks;
    return { path, kind: 'md', sizeMB, fstype: arr.fstype, md: arr };
  }
  // LVM
  const lvMatch = /^\/dev\/([^/]+)\/([^/]+)$/.exec(path);
  if (lvMatch && !['sda', 'sdb', 'sdc', 'sdd', 'nvme0n1', 'nvme0n2', 'nvme0n3', 'md0'].includes(lvMatch[1])) {
    const lv = s.lvm.lvs.find((l) => l.vg === lvMatch[1] && l.name === lvMatch[2]);
    if (lv) return { path, kind: 'lv', sizeMB: lv.sizeMB, fstype: lv.fstype, lv, vgName: lv.vg };
    return null;
  }
  return findPartition(s, path);
}

function findPartition(s: VmState, path: string): BlockRef | null {
  let diskName = '';
  let num = 0;
  let m = /^\/dev\/(nvme\d+n\d+)p(\d+)$/.exec(path);
  if (m) {
    diskName = m[1];
    num = parseInt(m[2], 10);
  } else {
    m = /^\/dev\/(sd[a-z]+)(\d+)$/.exec(path);
    if (!m) return null;
    diskName = m[1];
    num = parseInt(m[2], 10);
  }
  const disk = s.disks[diskName];
  if (!disk) return null;
  const part = disk.partitions.find((p) => p.number === num);
  if (!part) return null;
  return { path, kind: 'partition', sizeMB: part.sizeMB, fstype: part.fstype, diskName, partition: part };
}

export function setBlockFsType(s: VmState, path: string, fstype: string): boolean {
  const ref = findBlock(s, path);
  if (!ref) return false;
  if (ref.kind === 'partition' && ref.partition) ref.partition.fstype = fstype;
  else if (ref.kind === 'md' && ref.md) ref.md.fstype = fstype;
  else if (ref.kind === 'lv' && ref.lv) ref.lv.fstype = fstype;
  else return false;
  return true;
}

export function blockSizeMB(s: VmState, device: string): number {
  const ref = findBlock(s, device);
  if (ref) return ref.sizeMB;
  return 0;
}

export function isMounted(s: VmState, device: string): boolean {
  const norm = normalizeBlockPath(device);
  return s.mounts.some((m) => normalizeBlockPath(m.device) === norm);
}

export const TYPE_NAMES: Record<string, string> = {
  '83': 'Linux',
  '82': 'Linux swap / Solaris',
  '8e': 'Linux LVM',
  fd: 'Linux raid autodetect',
  ef: 'EFI 系统',
  '5': '扩展',
  '85': 'Linux 扩展',
};
