import type { CmdFunc } from '../ctx';
import type { PvRecord, QuotaLimit, VmState } from '../types';
import { basename } from '../vfs';
import { expandDevices, humanMB, parseSizeMB } from '../util';
import { findBlock, normalizeBlockPath } from '../block';
import { parseQuotaKB, refreshQuotaUsage } from '../quota';

const err = (msg: string, ok = false) => ({ out: msg, ok });

/* =====================================================================
 *  mdadm 软 RAID
 * ===================================================================== */

function mdSummary(arr: NonNullable<VmState['raids'][string]>): {
  active: number;
  working: number;
  failed: number;
  spare: number;
} {
  const notRemoved = arr.members.filter((m) => m.state !== 'removed');
  const active = notRemoved.filter((m) => m.state === 'active').length;
  const failed = notRemoved.filter((m) => m.state === 'faulty').length;
  const spare = notRemoved.filter((m) => m.state === 'spare').length;
  return { active, working: notRemoved.length, failed, spare };
}

function mdDetailText(s: VmState, name: string, arr: NonNullable<VmState['raids'][string]>): string {
  const sum = mdSummary(arr);
  const ref = findBlock(s, name);
  const arrKb = Math.round((ref?.sizeMB ?? 0) * 1024);
  const lines: string[] = [];
  lines.push(`${name}:`);
  lines.push('           Version : 1.2');
  lines.push('        Raid Level : raid' + arr.level);
  lines.push(`        Array Size : ${arrKb} (${(arrKb / 1024).toFixed(2)} MiB)`);
  lines.push(`      Raid Devices : ${arr.raidDevices}`);
  lines.push(`     Total Devices : ${sum.working}`);
  lines.push('       Persistence : Superblock is persistent');
  lines.push(`             State : ${arr.state === 'stopped' ? 'inactive' : 'clean'}`);
  lines.push(`    Active Devices : ${sum.active}`);
  lines.push(`   Working Devices : ${sum.working}`);
  lines.push(`    Failed Devices : ${sum.failed}`);
  lines.push(`     Spare Devices : ${sum.spare}`);
  lines.push('');
  lines.push('    Number   Major   Minor   RaidDevice State');
  let raidIdx = 0;
  arr.members.forEach((m, i) => {
    if (m.state === 'removed') return;
    const rd = m.state === 'active' ? String(raidIdx++) : '-';
    const st = m.state === 'active' ? 'active sync  ' : m.state === 'spare' ? 'spare        ' : 'faulty       ';
    lines.push(`       ${i}       8       ${16 + i}        ${rd.padEnd(2)}     ${st} ${m.device}`);
  });
  return lines.join('\n');
}

function promoteSpare(arr: NonNullable<VmState['raids'][string]>): void {
  const sum = mdSummary(arr);
  if (sum.active < arr.raidDevices) {
    const spare = arr.members.find((m) => m.state === 'spare');
    if (spare) spare.state = 'active';
  }
}

export const mdadmCmd: CmdFunc = ({ s, args }) => {
  const a = expandDevices(args);
  let action: 'create' | 'detail' | 'fail' | 'remove' | 'add' | 'stop' | 'zero' | null = null;
  let level = 5;
  let raid = 3;
  let spare = 0;
  let mdDev = '';
  const devs: string[] = [];
  for (let i = 0; i < a.length; i++) {
    const t = a[i];
    if (t === '--create' || t === '-C') action = 'create';
    else if (t === '--detail' || t === '-D') action = 'detail';
    else if (t === '--fail' || t === '-f') action = 'fail';
    else if (t === '--remove' || t === '-r') action = 'remove';
    else if (t === '--add' || t === '-a') action = 'add';
    else if (t === '-S' || t === '--stop') action = 'stop';
    else if (t === '--zero-superblock') action = 'zero';
    else if (t === '--misc' || t === '--manage') continue;
    else if (t === '--level' || t === '-l') level = parseInt(a[++i], 10);
    else if (t.startsWith('--level=')) level = parseInt(t.split('=')[1], 10);
    else if (t === '--raid-devices' || t === '-n') raid = parseInt(a[++i], 10);
    else if (t.startsWith('--raid-devices=')) raid = parseInt(t.split('=')[1], 10);
    else if (t === '--spare-devices' || t === '-x') spare = parseInt(a[++i], 10);
    else if (t.startsWith('--spare-devices=')) spare = parseInt(t.split('=')[1], 10);
    else if (/^\/dev\/md\d+$/.test(t)) mdDev = t;
    else if (t.startsWith('/dev/')) devs.push(normalizeBlockPath(t));
  }
  if (!action) return err('mdadm: 缺少操作参数（--create / --detail / --fail / --remove / --add / -S / --zero-superblock）');

  if (action === 'create') {
    if (!mdDev) return err('mdadm: 请指定 RAID 设备名，如 /dev/md0');
    const existing = s.raids[mdDev];
    if (existing && existing.state !== 'stopped') return err(`mdadm: cannot open ${mdDev}: Device or resource busy`);
    if (!Number.isFinite(level)) level = 5;
    if (![0, 1, 3, 5].includes(level)) return err(`mdadm: level ${level} 未模拟（支持 0/1/3/5）`);
    if (devs.length < raid + spare) {
      return err(`mdadm: 设备数量不足：需要 ${raid + spare} 个（${raid} 活动 + ${spare} 备用），实际 ${devs.length} 个`);
    }
    for (const d of devs) {
      if (!findBlock(s, d)) return err(`mdadm: Cannot open ${d}: No such file or directory`);
    }
    const members = devs.map((device, idx) => ({
      device,
      state: (idx < raid ? 'active' : 'spare') as 'active' | 'spare',
    }));
    const arr = {
      name: mdDev,
      level,
      raidDevices: raid,
      spareDevices: spare,
      members: members.slice(0, raid + spare),
      state: 'clean' as const,
      superblockCleared: [] as string[],
    };
    s.raids[mdDev] = arr;
    return { out: 'mdadm: Defaulting to version 1.2 metadata\nmdadm: array /dev/md0 started.'.replace('/dev/md0', mdDev) };
  }

  if (action === 'zero') {
    const targets = devs.length ? devs : mdDev ? [mdDev] : [];
    if (targets.length === 0) return err('mdadm: 请指定要清除超级块的设备');
    const out: string[] = [];
    for (const d of targets) {
      const inUse = Object.values(s.raids).some(
        (arr) => arr.state !== 'stopped' && arr.members.some((m) => m.device === d && m.state !== 'removed'),
      );
      if (inUse) return err(`mdadm: Cannot zero superblock on ${d}: device in use（请先停止 RAID：mdadm -S /dev/md0）`);
      for (const arr of Object.values(s.raids)) {
        if (arr.members.some((m) => m.device === d) && !arr.superblockCleared.includes(d)) arr.superblockCleared.push(d);
      }
      out.push(`mdadm: Zeroing metadata on ${d}`);
    }
    return { out: out.join('\n') };
  }

  const arr = s.raids[mdDev];
  if (!arr) return err(`mdadm: cannot open ${mdDev}: No such file or directory`);

  if (action === 'detail') return { out: mdDetailText(s, mdDev, arr) };

  if (action === 'stop') {
    if (s.mounts.some((m) => normalizeBlockPath(m.device) === mdDev)) {
      return err(`mdadm: Cannot stop ${mdDev}; in use by a mounted filesystem（请先 umount）`);
    }
    arr.state = 'stopped';
    return { out: `mdadm: stopped ${mdDev}` };
  }

  const target = devs[0];
  if (!target) return err('mdadm: 缺少成员设备参数');
  if (action === 'fail') {
    const mem = arr.members.find((m) => m.device === target && m.state !== 'removed');
    if (!mem) return err(`mdadm: Cannot set ${target} faulty in ${mdDev}: No such device`);
    if (mem.state === 'spare') return err(`mdadm: ${target} 是备用盘，无法标记为故障`);
    mem.state = 'faulty';
    promoteSpare(arr);
    return { out: `mdadm: set ${target} faulty in ${mdDev}` };
  }
  if (action === 'remove') {
    const mem = arr.members.find((m) => m.device === target && m.state !== 'removed');
    if (!mem) return err(`mdadm: Cannot remove ${target} from ${mdDev}: No such device`);
    if (mem.state === 'active') return err(`mdadm: hot remove failed for ${target}: Device or resource busy（请先 --fail 标记故障）`);
    mem.state = 'removed';
    promoteSpare(arr);
    return { out: `mdadm: hot removed ${target} from ${mdDev}` };
  }
  if (action === 'add') {
    if (arr.members.some((m) => m.device === target && (m.state === 'active' || m.state === 'spare'))) {
      return err(`mdadm: Cannot open ${target}: Device or resource busy（备用盘已自动替换）`);
    }
    if (!findBlock(s, target)) return err(`mdadm: Cannot open ${target}: No such file or directory`);
    if (arr.state === 'stopped') return err(`mdadm: cannot add ${target} to stopped array ${mdDev}`);
    const sum = mdSummary(arr);
    const removedMem = arr.members.find((m) => m.device === target && m.state === 'removed');
    const newState: 'active' | 'spare' = sum.active < arr.raidDevices ? 'active' : 'spare';
    if (removedMem) removedMem.state = newState;
    else arr.members.push({ device: target, state: newState });
    if (newState === 'active') arr.raidDevices = Math.max(arr.raidDevices, sum.active + 1);
    return { out: `mdadm: added ${target}（作为 ${newState === 'active' ? '活动盘' : '备用盘'}）` };
  }
  return err('mdadm: 不支持的操作');
};

/* =====================================================================
 *  LVM
 * ===================================================================== */

function lvDev(lv: { vg: string; name: string }): string {
  return `/dev/${lv.vg}/${lv.name}`;
}

function lvTotalUsed(s: VmState, vg: string): number {
  return s.lvm.lvs.filter((l) => l.vg === vg).reduce((acc, l) => acc + l.sizeMB, 0);
}

function parseLvSize(str: string): { mb: number; relative: '+' | '-' | null } | null {
  const sign = str.startsWith('+') ? '+' : str.startsWith('-') ? '-' : null;
  const body = sign ? str.slice(1) : str;
  const mb = parseSizeMB(body);
  if (mb === null || !Number.isFinite(mb)) return null;
  return { mb, relative: sign };
}

export const pvcreateCmd: CmdFunc = ({ s, args }) => {
  const devs = expandDevices(args.filter((a) => !a.startsWith('-')));
  if (devs.length === 0) return err('pvcreate: 缺少设备参数');
  const out: string[] = [];
  let ok = true;
  for (const d of devs) {
    const norm = normalizeBlockPath(d);
    const ref = findBlock(s, norm);
    if (!ref || ref.kind !== 'partition' || !ref.partition || ref.partition.typeId !== '8e') {
      out.push(`WARNING: ${d} 未设置为 Linux LVM 类型（8e）\n  Device ${norm} excluded by a filter.`);
      ok = false;
      continue;
    }
    if (s.lvm.pvs.some((p) => p.device === norm)) {
      out.push(`pvcreate: ${norm} 已经是物理卷`);
      ok = false;
      continue;
    }
    s.lvm.pvs.push({ device: norm, sizeMB: Math.max(0, ref.sizeMB - 4) });
    out.push(`Physical volume "${norm}" successfully created.`);
  }
  return { out: out.join('\n'), ok };
};

export const pvscanCmd: CmdFunc = ({ s }) => {
  const lines: string[] = [];
  let total = 0;
  for (const pv of s.lvm.pvs) {
    const vg = s.lvm.vgs.find((v) => v.name === pv.vg);
    const used = vg ? lvTotalUsed(s, vg.name) : 0;
    const free = pv.vg ? Math.max(0, vg ? Math.round((vg.sizeMB - used) * (pv.sizeMB / Math.max(1, vg.sizeMB))) : 0) : pv.sizeMB;
    lines.push(`  PV ${pv.device.padEnd(18)}\tVG ${(pv.vg ?? '').padEnd(8)}\tlvm2 [${pv.sizeMB.toFixed(2)} MiB / ${free.toFixed(2)} MiB free]`);
    total += pv.sizeMB;
  }
  lines.push(`  Total: ${s.lvm.pvs.length} [${(total / 1024).toFixed(2)} GiB] / in use: ${s.lvm.pvs.filter((p) => p.vg).length} [${(total / 1024).toFixed(2)} GiB] / in no VG: ${s.lvm.pvs.filter((p) => !p.vg).length} [0]`);
  return { out: lines.join('\n') };
};

export const pvdisplayCmd: CmdFunc = ({ s, args }) => {
  const dev = args.find((a) => !a.startsWith('-'));
  const list = dev ? s.lvm.pvs.filter((p) => p.device === normalizeBlockPath(dev)) : s.lvm.pvs;
  if (dev && list.length === 0) return err(`Failed to find physical volume "${dev}".`);
  if (list.length === 0) return { out: '  No physical volumes found' };
  return {
    out: list
      .map(
        (pv) =>
          `  --- Physical volume ---\n  PV Name               ${pv.device}\n  VG Name               ${pv.vg ?? ''}\n  PV Size               ${humanMB(pv.sizeMB)} / not usable in this simulator\n  PE Size               4.00 MiB\n  Total PE              ${Math.floor(pv.sizeMB / 4)}\n  Free PE               ${Math.floor(pv.sizeMB / 4)}\n  Allocatable           yes`,
      )
      .join('\n'),
  };
};

export const pvsCmd: CmdFunc = ({ s }) => {
  const lines = ['  PV                     VG      Fmt  Attr PSize    PFree'];
  for (const pv of s.lvm.pvs) lines.push(`  ${pv.device.padEnd(22)} ${(pv.vg ?? '').padEnd(7)} lvm2 a--  ${humanMB(pv.sizeMB).padEnd(7)} ${humanMB(pv.sizeMB)}`);
  return { out: lines.join('\n') };
};

export const pvremoveCmd: CmdFunc = ({ s, args }) => {
  const devs = expandDevices(args.filter((a) => !a.startsWith('-')));
  const out: string[] = [];
  let ok = true;
  for (const d of devs) {
    const norm = normalizeBlockPath(d);
    const idx = s.lvm.pvs.findIndex((p) => p.device === norm);
    if (idx === -1) {
      out.push(`Failed to find physical volume "${norm}".`);
      ok = false;
      continue;
    }
    if (s.lvm.pvs[idx].vg) {
      out.push(`PV ${norm} is used by VG ${s.lvm.pvs[idx].vg}, cannot remove`);
      ok = false;
      continue;
    }
    s.lvm.pvs.splice(idx, 1);
    out.push(`Labels on physical volume "${norm}" successfully wiped.`);
  }
  return { out: out.join('\n'), ok };
};

export const vgcreateCmd: CmdFunc = ({ s, args }) => {
  let pe = 4;
  const operands: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-s') {
      const mb = parseSizeMB(args[++i] ?? '');
      if (mb) pe = mb;
    } else if (a.startsWith('-')) continue;
    else operands.push(a);
  }
  const name = operands[0];
  const devs = expandDevices(operands.slice(1)).map(normalizeBlockPath);
  if (!name || devs.length === 0) return err('vgcreate: 用法 vgcreate [-s PE大小] 卷组名 物理卷...');
  if (s.lvm.vgs.some((v) => v.name === name)) return err(`vgcreate: 卷组 "${name}" 已存在`);
  const pvs: PvRecord[] = [];
  for (const d of devs) {
    const pv = s.lvm.pvs.find((p) => p.device === d);
    if (!pv) return err(`  Device ${d} not found (or not a PV, please run pvcreate first)`);
    if (pv.vg) return err(`  Physical volume ${d} is already in volume group ${pv.vg}`);
    pvs.push(pv);
  }
  let total = 0;
  for (const pv of pvs) {
    pv.vg = name;
    total += pv.sizeMB;
  }
  s.lvm.vgs.push({ name, pvs: devs, sizeMB: total, peSizeMB: pe });
  return { out: `  Volume group "${name}" successfully created` };
};

export const vgscanCmd: CmdFunc = ({ s }) => {
  if (s.lvm.vgs.length === 0) return { out: '  No volume groups found' };
  return { out: s.lvm.vgs.map((v) => `  Found volume group "${v.name}" using metadata type lvm2`).join('\n') };
};

export const vgsCmd: CmdFunc = ({ s, args }) => {
  const name = args.find((a) => !a.startsWith('-'));
  const list = name ? s.lvm.vgs.filter((v) => v.name === name) : s.lvm.vgs;
  if (name && list.length === 0) return err(`Volume group "${name}" not found`);
  const lines = ['  VG   #PV #LV #SN Attr   VSize   VFree'];
  for (const vg of list) {
    const lvCount = s.lvm.lvs.filter((l) => l.vg === vg.name).length;
    const free = Math.max(0, vg.sizeMB - lvTotalUsed(s, vg.name));
    lines.push(`  ${vg.name.padEnd(4)} ${String(vg.pvs.length).padEnd(3)} ${String(lvCount).padEnd(3)}   0 wz--n- ${humanMB(vg.sizeMB).padEnd(7)} ${humanMB(free)}`);
  }
  return { out: lines.join('\n') };
};

export const vgdisplayCmd: CmdFunc = ({ s, args }) => {
  const name = args.find((a) => !a.startsWith('-'));
  const list = name ? s.lvm.vgs.filter((v) => v.name === name) : s.lvm.vgs;
  if (name && list.length === 0) return err(`Volume group "${name}" not found`);
  if (list.length === 0) return { out: '  No volume groups found' };
  return {
    out: list
      .map((vg) => {
        const used = lvTotalUsed(s, vg.name);
        const totalPE = Math.floor(vg.sizeMB / vg.peSizeMB);
        const freePE = Math.max(0, Math.floor((vg.sizeMB - used) / vg.peSizeMB));
        return `  --- Volume group ---\n  VG Name               ${vg.name}\n  System ID\n  Format                lvm2\n  VG Size               ${humanMB(vg.sizeMB)}\n  PE Size               ${vg.peSizeMB.toFixed(2)} MiB\n  Total PE              ${totalPE}\n  Alloc PE / Size       ${totalPE - freePE} / ${humanMB(used)}\n  Free  PE / Size       ${freePE} / ${humanMB(Math.max(0, vg.sizeMB - used))}\n  VG UUID               simulated-${vg.name}`;
      })
      .join('\n'),
  };
};

export const vgextendCmd: CmdFunc = ({ s, args }) => {
  const ops = expandDevices(args.filter((a) => !a.startsWith('-'))).map(normalizeBlockPath);
  if (ops.length < 2) return err('vgextend: 用法 vgextend 卷组 物理卷');
  const [name, dev] = ops;
  const vg = s.lvm.vgs.find((v) => v.name === name);
  if (!vg) return err(`Volume group "${name}" not found`);
  const pv = s.lvm.pvs.find((p) => p.device === dev);
  if (!pv) return err(`  Device ${dev} not found (please run pvcreate first)`);
  if (pv.vg) return err(`  Physical volume ${dev} is already in volume group ${pv.vg}`);
  pv.vg = name;
  vg.pvs.push(dev);
  vg.sizeMB += pv.sizeMB;
  return { out: `  Volume group "${name}" successfully extended` };
};

export const vgreduceCmd: CmdFunc = ({ s, args }) => {
  const ops = expandDevices(args.filter((a) => !a.startsWith('-'))).map(normalizeBlockPath);
  if (ops.length < 2) return err('vgreduce: 用法 vgreduce 卷组 物理卷');
  const [name, dev] = ops;
  const vg = s.lvm.vgs.find((v) => v.name === name);
  if (!vg) return err(`Volume group "${name}" not found`);
  const pv = s.lvm.pvs.find((p) => p.device === dev && p.vg === name);
  if (!pv) return err(`  Physical volume ${dev} is not in volume group ${name}`);
  if (vg.pvs.length <= 1) return err(`  Cannot remove the last physical volume from volume group ${name}`);
  vg.pvs = vg.pvs.filter((p) => p !== dev);
  const newSize = vg.pvs.reduce((acc, d) => acc + (s.lvm.pvs.find((p) => p.device === d)?.sizeMB ?? 0), 0);
  if (lvTotalUsed(s, name) > newSize) return err('  Logical volumes still use space on this PV');
  vg.sizeMB = newSize;
  pv.vg = undefined;
  return { out: `  Removed "${dev}" from volume group "${name}"` };
};

export const vgremoveCmd: CmdFunc = ({ s, args }) => {
  const names = args.filter((a) => !a.startsWith('-'));
  if (names.length === 0) return err('vgremove: 缺少卷组名');
  const out: string[] = [];
  let ok = true;
  for (const name of names) {
    const vg = s.lvm.vgs.find((v) => v.name === name);
    if (!vg) {
      out.push(`Volume group "${name}" not found`);
      ok = false;
      continue;
    }
    if (s.lvm.lvs.some((l) => l.vg === name)) {
      out.push(`  Logical volume(s) in volume group "${name}" still exist（请先 lvremove）`);
      ok = false;
      continue;
    }
    for (const p of s.lvm.pvs) if (p.vg === name) p.vg = undefined;
    s.lvm.vgs = s.lvm.vgs.filter((v) => v.name !== name);
    out.push(`  Volume group "${name}" successfully removed`);
  }
  return { out: out.join('\n'), ok };
};

export const lvcreateCmd: CmdFunc = ({ s, args }) => {
  let sizeStr = '';
  let name = '';
  const operands: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-L') sizeStr = args[++i] ?? '';
    else if (a === '-n') name = args[++i] ?? '';
    else if (a.startsWith('-')) continue;
    else operands.push(a);
  }
  const vgName = operands[0];
  if (!vgName || !sizeStr || !name) return err('lvcreate: 用法 lvcreate -L 大小 -n 名称 卷组');
  const vg = s.lvm.vgs.find((v) => v.name === vgName);
  if (!vg) return err(`  Volume group "${vgName}" not found`);
  const ps = parseLvSize(sizeStr);
  if (!ps || ps.relative) return err(`lvcreate: 无效的逻辑卷大小 '${sizeStr}'`);
  if (s.lvm.lvs.some((l) => l.vg === vgName && l.name === name)) return err(`  Logical volume "${name}" already exists in volume group "${vgName}"`);
  const free = vg.sizeMB - lvTotalUsed(s, vgName);
  if (ps.mb > free) return err(`  Insufficient free space: ${ps.mb}M required, but only ${Math.max(0, Math.round(free))}M available`);
  s.lvm.lvs.push({ name, vg: vgName, sizeMB: roundMB(ps.mb) });
  return { out: `  Logical volume "${name}" created.` };
};

function roundMB(mb: number): number {
  return Math.max(4, Math.round(mb / 4) * 4);
}

export const lvscanCmd: CmdFunc = ({ s }) => {
  if (s.lvm.lvs.length === 0) return { out: '  No logical volumes found' };
  return {
    out: s.lvm.lvs
      .map((lv) => `  ACTIVE            '${lvDev(lv)}' [${lv.sizeMB} MiB] inherit`)
      .join('\n'),
  };
};

export const lvsCmd: CmdFunc = ({ s, args }) => {
  const operands = args.filter((a) => !a.startsWith('-'));
  let list = s.lvm.lvs;
  if (operands[0]) {
    const vgName = operands[0];
    list = list.filter((l) => l.vg === vgName || lvDev(l) === normalizeBlockPath(operands[0]));
  }
  const lines = ['  LV   VG   Attr       LSize   Pool Origin Data%  Meta%  Move Log Cpy%Sync Convert'];
  for (const lv of list) lines.push(`  ${lv.name.padEnd(4)} ${lv.vg.padEnd(4)} -wi-a----- ${humanMB(lv.sizeMB)}`);
  return { out: lines.join('\n') };
};

export const lvdisplayCmd: CmdFunc = ({ s, args }) => {
  const target = args.find((a) => !a.startsWith('-'));
  let list = s.lvm.lvs;
  if (target) {
    const norm = normalizeBlockPath(target);
    list = list.filter((l) => lvDev(l) === norm);
    if (list.length === 0) return err(`  Volume group "${target}" not found or logical volume missing`);
  }
  if (list.length === 0) return { out: '  No logical volumes found' };
  return {
    out: list
      .map(
        (lv) =>
          `  --- Logical volume ---\n  LV Path                ${lvDev(lv)}\n  LV Name                ${lv.name}\n  VG Name                ${lv.vg}\n  LV Size                ${humanMB(lv.sizeMB)}\n  Current LE             ${Math.floor(lv.sizeMB / 4)}\n  Segments               1\n  Allocation             inherit\n  Read ahead sectors     auto\n  - currently set to     8192\n  Block device           253:0`,
      )
      .join('\n'),
  };
};

function findLv(s: VmState, dev: string) {
  const norm = normalizeBlockPath(dev);
  return s.lvm.lvs.find((l) => lvDev(l) === norm);
}

export const lvextendCmd: CmdFunc = ({ s, args }) => {
  let sizeStr = '';
  const ops: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-L' || a === '-l') sizeStr = args[++i] ?? '';
    else if (a.startsWith('-')) continue;
    else ops.push(a);
  }
  const dev = ops[0];
  const lv = dev ? findLv(s, dev) : undefined;
  if (!lv) return err(`  Failed to find logical volume "${dev ?? ''}"`);
  const ps = parseLvSize(sizeStr);
  if (!ps) return err(`lvextend: 无效的大小 '${sizeStr}'`);
  const old = lv.sizeMB;
  const newSize = ps.relative === '+' ? old + ps.mb : Math.max(ps.mb, 0);
  const delta = newSize - old;
  if (delta <= 0) return err('  New size must be larger than current size');
  const vg = s.lvm.vgs.find((v) => v.name === lv.vg);
  if (!vg) return err(`  Volume group "${lv.vg}" not found`);
  const free = vg.sizeMB - lvTotalUsed(s, lv.vg);
  if (delta > free) return err(`  Insufficient free space: ${Math.ceil(delta)}M required, but only ${Math.max(0, Math.round(free))}M available`);
  lv.sizeMB = newSize;
  return { out: `  Size of logical volume ${lv.vg}/${lv.name} changed from ${humanMB(old)} (${old} MiB) to ${humanMB(lv.sizeMB)} (${lv.sizeMB} MiB).` };
};

export const lvreduceCmd: CmdFunc = ({ s, args }) => {
  let sizeStr = '';
  const ops: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-L' || a === '-l') sizeStr = args[++i] ?? '';
    else if (a.startsWith('-')) continue;
    else ops.push(a);
  }
  const dev = ops[0];
  const lv = dev ? findLv(s, dev) : undefined;
  if (!lv) return err(`  Failed to find logical volume "${dev ?? ''}"`);
  const ps = parseLvSize(sizeStr);
  if (!ps) return err(`lvreduce: 无效的大小 '${sizeStr}'`);
  const old = lv.sizeMB;
  const newSize = ps.relative === '-' ? old - ps.mb : ps.mb;
  if (newSize <= 0) return err('  逻辑卷大小必须大于 0');
  lv.sizeMB = newSize;
  return { out: `  WARNING: Reducing active logical volume to ${lv.sizeMB} MiB\n  Size of logical volume ${lv.vg}/${lv.name} changed from ${humanMB(old)} (${old} MiB) to ${humanMB(lv.sizeMB)} (${lv.sizeMB} MiB).` };
};

export function doLvRemove(s: VmState, vg: string, lvName: string): string {
  const dev = `/dev/${vg}/${lvName}`;
  if (s.mounts.some((m) => normalizeBlockPath(m.device) === dev)) {
    return `  Logical volume ${vg}/${lvName} is in use.（请先 umount ${dev}）`;
  }
  s.lvm.lvs = s.lvm.lvs.filter((l) => !(l.vg === vg && l.name === lvName));
  return `  Logical volume "${lvName}" successfully removed.`;
}

export const lvremoveCmd: CmdFunc = ({ s, args, openInteractive }) => {
  const force = args.includes('-f') || args.includes('--force');
  const dev = args.find((a) => !a.startsWith('-'));
  if (!dev) return err('lvremove: 缺少逻辑卷路径');
  const lv = findLv(s, dev);
  if (!lv) return err(`  Failed to find logical volume "${dev}"`);
  if (s.mounts.some((m) => normalizeBlockPath(m.device) === lvDev(lv))) {
    return err(`  Logical volume ${lv.vg}/${lv.name} is in use.（请先 umount ${lvDev(lv)}）`);
  }
  if (force || !openInteractive) {
    return { out: doLvRemove(s, lv.vg, lv.name).replace(/^  /, '') };
  }
  openInteractive({ kind: 'lvremove', device: lvDev(lv), vg: lv.vg, lv: lv.name });
  return { out: '', ok: true };
};

/* =====================================================================
 *  磁盘配额：xfs_quota / edquota / repquota
 * ===================================================================== */

const emptyLimit = (): QuotaLimit => ({ bsoftKB: 0, bhardKB: 0, isoft: 0, ihard: 0 });

function quotaReportText(s: VmState): string {
  refreshQuotaUsage(s);
  const lines: string[] = [];
  lines.push('User quota on /home (/dev/nvme0n1p2)');
  lines.push('                        Blocks                            Inodes');
  lines.push('User ID      Used   Soft   Hard Warn/Grace     Used   Soft   Hard Warn/Grace');
  lines.push('---------- --------------------------------- ---------------------------------');
  const names = new Set<string>(['root', ...Object.keys(s.quotas.userQuotas), ...Object.keys(s.quotas.usage)]);
  for (const name of names) {
    const lim = s.quotas.userQuotas[name] ?? emptyLimit();
    const u = s.quotas.usage[name] ?? { blocksKB: 0, inodes: 0 };
    lines.push(
      `${name.padEnd(10)} ${String(u.blocksKB).padStart(5)} ${String(lim.bsoftKB).padStart(6)} ${String(lim.bhardKB).padStart(6)}  00 [------] ${String(u.inodes).padStart(6)} ${String(lim.isoft).padStart(6)} ${String(lim.ihard).padStart(6)}  00 [------]`,
    );
  }
  if (Object.keys(s.quotas.groupQuotas).length > 0) {
    lines.push('');
    lines.push('Group quota on /home (/dev/nvme0n1p2)');
    for (const [g, lim] of Object.entries(s.quotas.groupQuotas)) {
      lines.push(`${g.padEnd(10)} ${String(lim.bsoftKB).padStart(6)} ${String(lim.bhardKB).padStart(6)} ${lim.isoft} ${lim.ihard}`);
    }
  }
  return lines.join('\n');
}

export const xfsQuotaCmd: CmdFunc = ({ s, args }) => {
  const cmds: string[] = [];
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-c') cmds.push(args[++i] ?? '');
    else if (a === '-x') continue;
    else if (a.startsWith('-')) continue;
    else rest.push(a);
  }
  const mountPoint = rest[0] ?? '/home';
  if (!s.quotas.enabled) {
    return err(`xfs_quota: ${mountPoint}: 未启用配额（请先在 /etc/fstab 为 /home 添加 uquota,grpquota 并重启/remount）`);
  }
  const out: string[] = [];
  for (const cmd of cmds) {
    const tokens = cmd.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    if (tokens[0] === 'report') {
      out.push(quotaReportText(s));
      continue;
    }
    if (tokens[0] === 'limit') {
      let isGroup = false;
      const kv: Record<string, string> = {};
      let target = '';
      for (const t of tokens.slice(1)) {
        if (t === '-g') isGroup = true;
        else if (t === '-u' || t === '-p') continue;
        else if (t.includes('=')) {
          const [k, v] = t.split('=');
          kv[k] = v;
        } else target = t;
      }
      if (!target) return err('xfs_quota: limit 缺少用户或组名');
      if (isGroup) {
        if (!s.groups[target]) return err(`xfs_quota: 组 '${target}' 不存在`);
      } else if (!s.users[target]) {
        return err(`xfs_quota: 用户 '${target}' 不存在`);
      }
      const rec = isGroup ? (s.quotas.groupQuotas[target] ??= emptyLimit()) : (s.quotas.userQuotas[target] ??= emptyLimit());
      if (kv.bsoft !== undefined) {
        const v = parseQuotaKB(kv.bsoft);
        if (v === null) return err(`xfs_quota: 无效的值 '${kv.bsoft}'`);
        rec.bsoftKB = v;
      }
      if (kv.bhard !== undefined) {
        const v = parseQuotaKB(kv.bhard);
        if (v === null) return err(`xfs_quota: 无效的值 '${kv.bhard}'`);
        rec.bhardKB = v;
      }
      if (kv.isoft !== undefined) rec.isoft = parseInt(kv.isoft, 10) || 0;
      if (kv.ihard !== undefined) rec.ihard = parseInt(kv.ihard, 10) || 0;
      continue;
    }
    out.push(`xfs_quota: 不支持的子命令 '${tokens[0]}'`);
  }
  return { out: out.join('\n'), ok: true };
};

export const edquotaCmd: CmdFunc = ({ s, args, openInteractive }) => {
  if (!s.quotas.enabled) {
    return err('edquota: 文件系统未启用配额（请先修改 /etc/fstab 并重启）');
  }
  if (args[0] === '-p') {
    const src = args[1];
    const uIdx = args.indexOf('-u');
    const dst = uIdx >= 0 ? args[uIdx + 1] : args[2];
    if (!src || !dst) return err('edquota: 用法 edquota -p 源用户 -u 目标用户');
    if (!s.users[src] || !s.users[dst]) return err('edquota: 用户不存在');
    const lim = s.quotas.userQuotas[src] ?? emptyLimit();
    s.quotas.userQuotas[dst] = { ...lim };
    return { ok: true };
  }
  if (args[0] === '-t') {
    if (!openInteractive) return err('edquota -t: 当前环境不支持交互编辑');
    openInteractive({ kind: 'edquota', mode: 'grace', target: '', step: 0, values: [] });
    return { out: `Grace period before enforcing soft limits for users:\nTime units may be: days, hours, minutes, or seconds\nFilesystem      Block grace period   Inode grace period\n/home           ${s.quotas.graceDays.block}days              ${s.quotas.graceDays.inode}days`, ok: true };
  }
  const flag = args[0];
  const name = args[1];
  if ((flag === '-g' || flag === '-u') && name) {
    if (flag === '-g' && !s.groups[name]) return err(`edquota: 组 '${name}' 不存在`);
    if (flag === '-u' && !s.users[name]) return err(`edquota: 用户 '${name}' 不存在`);
    if (!openInteractive) return err('edquota: 当前环境不支持交互编辑，请使用 xfs_quota -x -c limit');
    openInteractive({ kind: 'edquota', mode: flag === '-g' ? 'group' : 'user', target: name, step: 0, values: [] });
    const lim = (flag === '-g' ? s.quotas.groupQuotas[name] : s.quotas.userQuotas[name]) ?? emptyLimit();
    return {
      out: `Disk quotas for ${flag === '-g' ? 'group' : 'user'} ${name}\nFilesystem      blocks   soft    hard   inodes   soft   hard\n/home                0 ${String(lim.bsoftKB).padStart(7)} ${String(lim.bhardKB).padStart(7)}        0 ${String(lim.isoft).padStart(6)} ${String(lim.ihard).padStart(6)}`,
      ok: true,
    };
  }
  return err('edquota: 用法：edquota -p 源 -u 目标 | edquota -g 组 | edquota -u 用户 | edquota -t');
};

export const repquotaCmd: CmdFunc = ({ s, args }) => {
  const target = args.filter((a) => !a.startsWith('-')).pop() ?? '/dev/nvme0n1p2';
  const okTarget = target === '/dev/nvme0n1p2' || target === '/home' || normalizeBlockPath(target) === '/dev/nvme0n1p2';
  if (!okTarget) return err(`repquota: 无法找到 ${target} 的配额记录（仅模拟 /home 对应 /dev/nvme0n1p2）`);
  if (!s.quotas.enabled) {
    return err('repquota: 配额未启用（请先在 /etc/fstab 中为 /home 添加 uquota,grpquota 并重启）');
  }
  refreshQuotaUsage(s);
  const lines: string[] = [];
  lines.push(`*** Report for user quotas on device /dev/nvme0n1p2`);
  lines.push(`Block grace time: ${s.quotas.graceDays.block}days; Inode grace time: ${s.quotas.graceDays.inode}days`);
  lines.push('                        Block limits                File limits');
  lines.push('User            used    soft    hard  grace    used  soft  hard  grace');
  lines.push('----------------------------------------------------------------------');
  const names = new Set<string>(['root', ...Object.keys(s.quotas.userQuotas), ...Object.keys(s.quotas.usage)]);
  for (const name of names) {
    const lim = s.quotas.userQuotas[name] ?? emptyLimit();
    const u = s.quotas.usage[name] ?? { blocksKB: 0, inodes: 0 };
    lines.push(
      `${name.padEnd(10)} -- ${String(u.blocksKB).padStart(7)} ${String(lim.bsoftKB).padStart(7)} ${String(lim.bhardKB).padStart(8)}          ${String(u.inodes).padStart(5)} ${String(lim.isoft).padStart(5)} ${String(lim.ihard).padStart(5)}`,
    );
  }
  return { out: lines.join('\n') };
};

export const storageCommands: Record<string, CmdFunc> = {
  mdadm: mdadmCmd,
  pvcreate: pvcreateCmd,
  pvscan: pvscanCmd,
  pvdisplay: pvdisplayCmd,
  pvs: pvsCmd,
  pvremove: pvremoveCmd,
  vgcreate: vgcreateCmd,
  vgscan: vgscanCmd,
  vgdisplay: vgdisplayCmd,
  vgs: vgsCmd,
  vgextend: vgextendCmd,
  vgreduce: vgreduceCmd,
  vgremove: vgremoveCmd,
  lvcreate: lvcreateCmd,
  lvscan: lvscanCmd,
  lvdisplay: lvdisplayCmd,
  lvs: lvsCmd,
  lvextend: lvextendCmd,
  lvreduce: lvreduceCmd,
  lvremove: lvremoveCmd,
  xfs_quota: xfsQuotaCmd,
  edquota: edquotaCmd,
  repquota: repquotaCmd,
};

void basename;
