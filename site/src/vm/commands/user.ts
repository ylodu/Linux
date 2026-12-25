import type { CmdResult, CmdFunc } from '../ctx';
import type { GroupRecord, VmState } from '../types';
import {
  basename,
  dirname,
  getDir,
  getNode,
  makeDir,
  resolvePath,
  walk,
} from '../vfs';
import { daysSinceEpoch } from '../util';
import {
  findGroupByGid,
  getUser,
  getGroup,
  nextGid,
  nextUid,
  newUserRecord,
  removeUserFromAllGroups,
  userGroupNames,
  validUserName,
} from '../users';
import { primaryGroupOf, removeNodeAt } from '../ops';

const err = (msg: string, ok = false): CmdResult => ({ out: msg, ok });

function groupNameByGid(s: VmState, gid: number): string {
  return findGroupByGid(s, gid)?.name ?? String(gid);
}

function createGroupRecord(s: VmState, name: string, gid: number): GroupRecord {
  const g: GroupRecord = { name, gid, members: [], admins: [] };
  s.groups[name] = g;
  return g;
}

function ensureParentDirs(s: VmState, abs: string): boolean {
  const par = getDir(s, dirname(abs));
  if (par) return true;
  const segs = dirname(abs).split('/').filter(Boolean);
  let cur = '';
  for (const seg of segs) {
    const next = `${cur}/${seg}`;
    if (!getDir(s, next)) {
      const p = getDir(s, cur || '/');
      if (!p) return false;
      p.children[seg] = makeDir('root', 'root', 0o755);
    }
    cur = next;
  }
  return !!getDir(s, dirname(abs));
}

function createHomeDir(s: VmState, uname: string): void {
  const u = s.users[uname];
  if (!u) return;
  if (getNode(s, u.home)) return;
  if (!ensureParentDirs(s, u.home)) return;
  const par = getDir(s, dirname(u.home));
  if (!par) return;
  par.children[basename(u.home)] = makeDir(u.name, groupNameByGid(s, u.gid), 0o700);
}

function parseSizeOrGid(v: string): number | null {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

function parseGroupRef(s: VmState, v: string): GroupRecord | null {
  if (s.groups[v]) return s.groups[v];
  const gid = parseSizeOrGid(v);
  if (gid !== null) return findGroupByGid(s, gid) ?? null;
  return null;
}

/* ---------------- useradd ---------------- */

export const useraddCmd: CmdFunc = ({ s, args }) => {
  const opts: {
    u?: number;
    g?: string;
    G?: string;
    d?: string;
    s?: string;
    c?: string;
    p?: string;
    m?: boolean;
    M?: boolean;
    n?: boolean;
    r?: boolean;
    f?: number;
    e?: string;
  } = {};
  let name = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-u') {
      const v = args[++i] ?? '';
      if (!/^\d+$/.test(v)) return err(`useradd: 无效的 UID '${v}'`);
      opts.u = parseInt(v, 10);
    } else if (a === '-g') opts.g = args[++i];
    else if (a === '-G') opts.G = args[++i];
    else if (a === '-d') opts.d = args[++i];
    else if (a === '-s') opts.s = args[++i];
    else if (a === '-c') opts.c = args[++i];
    else if (a === '-p') opts.p = args[++i];
    else if (a === '-f') {
      const v = args[++i] ?? '';
      if (!/^-?\d+$/.test(v)) return err(`useradd: 无效的 -f 值 '${v}'`);
      opts.f = parseInt(v, 10);
    } else if (a === '-e') opts.e = args[++i];
    else if (a === '-m') opts.m = true;
    else if (a === '-M') opts.M = true;
    else if (a === '-n') opts.n = true;
    else if (a === '-r') opts.r = true;
    else if (a.startsWith('-')) return err(`useradd: 无效选项 -- '${a}'`);
    else name = a;
  }
  if (!name) return err('useradd: 缺少用户名');
  if (!validUserName(name)) return err(`useradd: 无效的用户名 '${name}'`);
  if (s.users[name]) return err(`useradd: 用户 '${name}' 已存在`);
  const uid = opts.u !== undefined && Number.isFinite(opts.u) ? opts.u : nextUid(s);
  if (Object.values(s.users).some((u) => u.uid === uid)) return err(`useradd: UID ${uid} 已被占用`);
  // 先校验 -G 里的附属组都存在，再创建组/用户，避免出错后留下“半成品”
  if (opts.G) {
    for (const gname of opts.G.split(',').filter(Boolean)) {
      if (!s.groups[gname]) return err(`useradd: 组 '${gname}' 不存在`);
    }
  }
  let gid: number;
  if (opts.g) {
    const g = parseGroupRef(s, opts.g);
    if (!g) return err(`useradd: 组 '${opts.g}' 不存在`);
    gid = g.gid;
  } else if (opts.n) {
    gid = 100;
  } else {
    const existing = s.groups[name];
    if (existing) gid = existing.gid;
    else {
      const gidNew = opts.u !== undefined && !s.groups[name] ? nextGid(s) : nextGid(s);
      gid = gidNew;
      createGroupRecord(s, name, gid);
    }
  }
  const home = opts.d ?? `/home/${name}`;
  const rec = newUserRecord(name, uid, gid, home, opts.s ?? '/bin/bash', opts.c ?? '');
  if (opts.p !== undefined) rec.passwordSet = true;
  if (opts.f !== undefined && Number.isFinite(opts.f)) rec.inactiveDays = opts.f;
  if (opts.e) rec.expireDate = opts.e;
  s.users[name] = rec;
  if (!opts.M) createHomeDir(s, name);
  if (opts.G) {
    for (const gname of opts.G.split(',').filter(Boolean)) {
      const g = s.groups[gname];
      if (!g.members.includes(name)) g.members.push(name);
    }
  }
  return { ok: true };
};

/* ---------------- usermod ---------------- */

function moveNode(s: VmState, oldAbs: string, newAbs: string): boolean {
  const oldNode = getNode(s, oldAbs);
  if (!oldNode) return false;
  if (!ensureParentDirs(s, newAbs)) return false;
  const newPar = getDir(s, dirname(newAbs));
  if (!newPar) return false;
  newPar.children[basename(newAbs)] = oldNode;
  const oldPar = getDir(s, dirname(oldAbs));
  if (oldPar) delete oldPar.children[basename(oldAbs)];
  return true;
}

export const usermodCmd: CmdFunc = ({ s, args }) => {
  const opts: {
    u?: number;
    g?: string;
    G?: string;
    append?: boolean;
    d?: string;
    move?: boolean;
    s?: string;
    c?: string;
    L?: boolean;
    U?: boolean;
    l?: string;
    e?: string;
    f?: number;
  } = {};
  let name = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-u') {
      const v = args[++i];
      if (v === undefined) return err(`usermod: 选项 '-u' 需要 UID 参数`);
      if (!/^\d+$/.test(v)) return err(`usermod: 无效的 UID '${v}'`);
      opts.u = parseInt(v, 10);
    } else if (a === '-g' || a === '-G' || a === '-d' || a === '-s' || a === '-c' || a === '-l' || a === '-e') {
      const v = args[++i];
      if (v === undefined) return err(`usermod: 选项 '${a}' 需要参数`);
      if (a === '-g') opts.g = v;
      else if (a === '-G') opts.G = v;
      else if (a === '-d') opts.d = v;
      else if (a === '-s') opts.s = v;
      else if (a === '-c') opts.c = v;
      else if (a === '-l') opts.l = v;
      else opts.e = v;
    } else if (a === '-aG') {
      const v = args[++i];
      if (v === undefined) return err(`usermod: 选项 '-aG' 需要组名参数`);
      opts.append = true;
      opts.G = v;
    } else if (a === '-a') opts.append = true;
    else if (a === '-m') opts.move = true;
    else if (a === '-L') opts.L = true;
    else if (a === '-U') opts.U = true;
    else if (a === '-f') {
      const v = args[++i] ?? '';
      if (!/^-?\d+$/.test(v)) return err(`usermod: 无效的 -f 值 '${v}'`);
      opts.f = parseInt(v, 10);
    } else if (a.startsWith('-')) return err(`usermod: 无效选项 -- '${a}'`);
    else name = a;
  }
  if (!name) return err('usermod: 缺少用户名');
  const rec = s.users[name];
  if (!rec) return err(`usermod: 用户 '${name}' 不存在`);
  if (opts.u !== undefined && opts.u !== rec.uid) {
    if (Object.values(s.users).some((u) => u !== rec && u.uid === opts.u)) {
      return err(`usermod: UID '${opts.u}' 已被占用`);
    }
  }
  if (opts.u !== undefined && Number.isFinite(opts.u)) rec.uid = opts.u;
  if (opts.g) {
    const g = parseGroupRef(s, opts.g);
    if (!g) return err(`usermod: 组 '${opts.g}' 不存在`);
    rec.gid = g.gid;
  }
  if (opts.G !== undefined) {
    const list = opts.G.split(',').filter(Boolean);
    for (const gname of list) if (!s.groups[gname]) return err(`usermod: 组 '${gname}' 不存在`);
    if (!opts.append) {
      for (const g of Object.values(s.groups)) g.members = g.members.filter((m) => m !== name);
    }
    for (const gname of list) {
      const g = s.groups[gname];
      if (!g.members.includes(name)) g.members.push(name);
    }
  }
  if (opts.d) {
    const oldHome = rec.home;
    const newHome = opts.d;
    if (opts.move) {
      const oldAbs = resolvePath(s, oldHome);
      const newAbs = resolvePath(s, newHome);
      if (getNode(s, oldAbs) && oldAbs !== newAbs) {
        moveNode(s, oldAbs, newAbs);
        rec.home = newHome;
        if (!getNode(s, newAbs)) createHomeDir(s, name);
      } else {
        rec.home = newHome;
        createHomeDir(s, name);
      }
    } else {
      rec.home = newHome;
    }
  }
  if (opts.s) rec.shell = opts.s;
  if (opts.c !== undefined) rec.comment = opts.c;
  if (opts.L) rec.locked = true;
  if (opts.U) rec.locked = false;
  if (opts.e) rec.expireDate = opts.e;
  if (opts.f !== undefined && Number.isFinite(opts.f)) rec.inactiveDays = opts.f;
  if (opts.l && opts.l !== name) {
    if (s.users[opts.l]) return err(`usermod: 用户 '${opts.l}' 已存在`);
    const newName = opts.l;
    rec.name = newName;
    s.users[newName] = rec;
    delete s.users[name];
    for (const g of Object.values(s.groups)) {
      g.members = g.members.map((m) => (m === name ? newName : m));
      g.admins = g.admins.map((m) => (m === name ? newName : m));
    }
  }
  return { ok: true };
};

/* ---------------- userdel ---------------- */

export const userdelCmd: CmdFunc = ({ s, args }) => {
  const removeHome = args.includes('-r');
  const name = args.find((a) => !a.startsWith('-')) ?? '';
  if (!name) return err('userdel: 缺少用户名');
  const rec = s.users[name];
  if (!rec) return err(`userdel: 用户 '${name}' 不存在`);
  if (name === s.currentUser) return err(`userdel: 不能删除当前登录用户 '${name}'`);
  const homeAbs = resolvePath(s, rec.home);
  delete s.users[name];
  removeUserFromAllGroups(s, name);
  if (removeHome) {
    if (getNode(s, homeAbs)) removeNodeAt(s, homeAbs, true);
    const mail = `/var/spool/mail/${name}`;
    if (getNode(s, mail)) removeNodeAt(s, mail, false);
  }
  return { ok: true };
};

/* ---------------- passwd ---------------- */

export const passwdCmd: CmdFunc = ({ s, args, stdin, openInteractive }) => {
  const flags = new Set<string>();
  const nums: { n?: number; x?: number; w?: number; i?: number } = {};
  let user = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--stdin') {
      flags.add('stdin');
      continue;
    }
    if (a.startsWith('-') && a.length > 1) {
      const f = a.replace(/^-+/, '');
      // 密码期限选项：-n 最短、-x 最长、-w 警告、-i 失效（支持 -x 90 与 -x90 两种写法）
      if (/^[nxwi]/.test(f)) {
        const key = f[0] as 'n' | 'x' | 'w' | 'i';
        let v = f.slice(1);
        if (!v) v = args[++i] ?? '';
        if (!/^\d+$/.test(v)) return err(`passwd: 无效的 -${key} 值 '${v}'`);
        nums[key] = parseInt(v, 10);
        continue;
      }
      if (f === 'stdin') flags.add('stdin');
      else {
        for (const ch of f) {
          if (!'ludS'.includes(ch)) return err(`passwd: 无效选项 -- '${ch}'`);
          flags.add(ch);
        }
      }
    } else user = a;
  }
  const target = user || s.currentUser;
  const rec = s.users[target];
  if (!rec) return err(`passwd: 未知的用户名 '${target}'`);
  if (s.currentUser !== 'root' && target !== s.currentUser) {
    return err('passwd: 您不能更改其他人的密码。');
  }
  if (Object.keys(nums).length > 0) {
    if (nums.n !== undefined) rec.minDays = nums.n;
    if (nums.x !== undefined) rec.maxDays = nums.x;
    if (nums.w !== undefined) rec.warnDays = nums.w;
    if (nums.i !== undefined) rec.inactiveDays = nums.i;
    return { out: 'passwd: 操作成功' };
  }
  if (flags.has('l')) {
    rec.locked = true;
    return { out: `锁定用户 ${target} 的密码 。\npasswd: 操作成功` };
  }
  if (flags.has('u')) {
    rec.locked = false;
    return { out: `解锁用户 ${target} 的密码 。\npasswd: 操作成功` };
  }
  if (flags.has('d')) {
    rec.passwordSet = false;
    rec.locked = false;
    return { out: 'passwd: 操作成功' };
  }
  if (flags.has('S')) {
    const st = rec.locked ? 'LK' : rec.passwordSet ? 'PS' : 'NP';
    return { out: `${target} ${st} 2026-12-19 0 99999 7 -1` };
  }
  if (flags.has('stdin')) {
    const pw = stdin.replace(/\n$/, '');
    if (!pw) return err('passwd: 没有从标准输入读取到密码');
    rec.passwordSet = true;
    rec.locked = false;
    rec.lastChangeDays = daysSinceEpoch();
    void pw;
    return { out: `更改用户 ${target} 的密码 。\npasswd：所有的身份验证令牌已经成功更新。` };
  }
  if (!openInteractive) return err('passwd: 当前环境不支持交互式修改密码，请使用 passwd --stdin');
  openInteractive({ kind: 'passwd', user: target, step: 'new' });
  return { out: `更改用户 ${target} 的密码 。`, ok: true };
};

/* ---------------- chage ---------------- */

export const chageCmd: CmdFunc = ({ s, args }) => {
  const opts: { l?: boolean; m?: number; M?: number; W?: number; I?: number; E?: string; d?: string } = {};
  let user = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-l') opts.l = true;
    else if (a === '-m' || a === '-M' || a === '-W' || a === '-I') {
      const v = args[++i];
      if (v === undefined || !/^-?\d+$/.test(v)) return err(`chage: -${a[1]} 的参数无效: '${v ?? ''}'`);
      const num = parseInt(v, 10);
      if (a === '-m') opts.m = num;
      else if (a === '-M') opts.M = num;
      else if (a === '-W') opts.W = num;
      else opts.I = num;
    } else if (a === '-E' || a === '-d') {
      const v = args[++i];
      if (v === undefined) return err(`chage: -${a[1]} 需要参数`);
      if (a === '-E') opts.E = v;
      else opts.d = v;
    } else if (a.startsWith('-')) return err(`chage: 无效选项 -- '${a}'`);
    else user = a;
  }
  if (!user) return err('chage: 缺少用户名（用法：chage [选项] 用户名）');
  const target = user;
  const rec = s.users[target];
  if (!rec) return err(`chage: 用户 "${target}" 不存在`);
  if (opts.l) {
    const lines = [
      `最近一次密码修改时间                                    ：${rec.lastChangeDays} 天（自 1970-01-01）`,
      `密码过期时间                                    ：${rec.maxDays >= 99999 ? '从不' : `${rec.maxDays} 天后`}`,
      `密码失效时间                                    ：${rec.inactiveDays !== undefined ? `${rec.inactiveDays} 天` : '从不'}`,
      `帐户过期时间                                            ：${rec.expireDate ?? '从不'}`,
      `两次改变密码之间相距的最小天数          ：${rec.minDays}`,
      `两次改变密码之间相距的最大天数          ：${rec.maxDays}`,
      `在密码过期之前警告的天数        ：${rec.warnDays}`,
    ];
    return { out: lines.join('\n') };
  }
  if (opts.m !== undefined) rec.minDays = opts.m;
  if (opts.M !== undefined) rec.maxDays = opts.M;
  if (opts.W !== undefined) rec.warnDays = opts.W;
  if (opts.I !== undefined) rec.inactiveDays = opts.I;
  if (opts.E !== undefined) rec.expireDate = opts.E === '-1' ? '' : opts.E;
  if (opts.d !== undefined) rec.lastChangeDays = opts.d === '0' ? 0 : daysSinceEpoch();
  return { ok: true };
};

/* ---------------- groupadd / groupmod / groupdel / gpasswd ---------------- */

export const groupaddCmd: CmdFunc = ({ s, args }) => {
  let gid: number | undefined;
  let name = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-g') {
      const v = args[++i] ?? '';
      if (!/^\d+$/.test(v)) return err(`groupadd: 无效的 GID '${v}'`);
      gid = parseInt(v, 10);
    } else if (a === '-r' || a === '-f') continue;
    else if (a.startsWith('-')) return err(`groupadd: 无效选项 -- '${a}'`);
    else name = a;
  }
  if (!name) return err('groupadd: 缺少组名');
  if (s.groups[name]) return err(`groupadd: 组 '${name}' 已存在`);
  if (gid !== undefined && Object.values(s.groups).some((g) => g.gid === gid)) {
    return err(`groupadd: GID '${gid}' 已存在`);
  }
  createGroupRecord(s, name, gid ?? nextGid(s));
  return { ok: true };
};

export const groupmodCmd: CmdFunc = ({ s, args }) => {
  let gid: number | undefined;
  let newName: string | undefined;
  let name = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-g') gid = parseInt(args[++i], 10);
    else if (a === '-n') newName = args[++i];
    else if (a === '-o') continue;
    else if (a.startsWith('-')) continue;
    else name = a;
  }
  const g = s.groups[name];
  if (!g) return err(`groupmod: 组 '${name}' 不存在`);
  if (gid !== undefined && !Number.isNaN(gid) && gid !== g.gid && Object.values(s.groups).some((x) => x !== g && x.gid === gid)) {
    return err(`groupmod: GID '${gid}' 已存在`);
  }
  if (gid !== undefined && !Number.isNaN(gid)) g.gid = gid;
  if (newName && newName !== name) {
    if (s.groups[newName]) return err(`groupmod: 组 '${newName}' 已存在`);
    g.name = newName;
    s.groups[newName] = g;
    delete s.groups[name];
  }
  return { ok: true };
};

export const groupdelCmd: CmdFunc = ({ s, args }) => {
  const name = args.find((a) => !a.startsWith('-')) ?? '';
  const g = s.groups[name];
  if (!g) return err(`groupdel: 组 '${name}' 不存在`);
  const primaryUser = Object.values(s.users).find((u) => u.gid === g.gid);
  if (primaryUser) return err(`groupdel: 不能移除用户 '${primaryUser.name}' 的主组`);
  delete s.groups[name];
  return { ok: true };
};

export const gpasswdCmd: CmdFunc = ({ s, args }) => {
  let addUser: string | undefined;
  let delUser: string | undefined;
  let adminUser: string | undefined;
  let group = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-a') addUser = args[++i];
    else if (a === '-d') delUser = args[++i];
    else if (a === '-A') adminUser = args[++i];
    else if (a === '-r') continue;
    else if (a.startsWith('-')) continue;
    else group = a;
  }
  const g = s.groups[group];
  if (!g) return err(`gpasswd: 组 '${group}' 不存在`);
  if (addUser) {
    if (!s.users[addUser]) return err(`gpasswd: 用户 '${addUser}' 不存在`);
    if (!g.members.includes(addUser)) g.members.push(addUser);
    return { out: `正在将用户“${addUser}”加入到“${group}”组中` };
  }
  if (delUser) {
    g.members = g.members.filter((m) => m !== delUser);
    return { out: `正在将用户“${delUser}”从“${group}”组中删除` };
  }
  if (adminUser) {
    if (!s.users[adminUser]) return err(`gpasswd: 用户 '${adminUser}' 不存在`);
    if (!g.admins.includes(adminUser)) g.admins.push(adminUser);
  }
  return { ok: true };
};

/* ---------------- id / whoami / su / exit / newgrp ---------------- */

export const idCmd: CmdFunc = ({ s, args }) => {
  const flags = new Set<string>();
  let user = '';
  for (const a of args) {
    if (a.startsWith('-') && a.length > 1) for (const ch of a.slice(1)) flags.add(ch);
    else user = a;
  }
  const name = user || s.currentUser;
  const rec = s.users[name];
  if (!rec) return err(`id: '${name}': 无此用户`);
  const gid = name === s.currentUser && s.effectiveGid !== undefined ? s.effectiveGid : rec.gid;
  const gname = groupNameByGid(s, gid);
  if (flags.has('u')) return { out: flags.has('n') ? name : String(rec.uid) };
  if (flags.has('g')) return { out: flags.has('n') ? gname : String(gid) };
  const groups: string[] = [`${gid}(${gname})`];
  for (const gn of userGroupNames(s, name)) {
    const g = s.groups[gn];
    if (!g) continue;
    if (g.gid !== gid) groups.push(`${g.gid}(${g.name})`);
  }
  return { out: `uid=${rec.uid}(${name}) gid=${gid}(${gname}) 组=${groups.join(',')}` };
};

export const whoamiCmd: CmdFunc = ({ s }) => ({ out: s.currentUser });

export const suCmd: CmdFunc = ({ s, args }) => {
  let login = false;
  let target = 'root';
  for (const a of args) {
    if (a === '-') login = true;
    else if (a === '-l') login = true;
    else if (a === '-c') continue;
    else if (a.startsWith('-')) continue;
    else target = a;
  }
  const rec = s.users[target];
  if (!rec) return err(`su: 用户 ${target} 不存在`);
  if (rec.shell.endsWith('nologin')) return err('此账户目前不可用。');
  if (s.currentUser === target) return { ok: true };
  s.userStack.push(s.currentUser);
  s.currentUser = target;
  s.effectiveGid = undefined;
  if (login) {
    s.previousCwd = s.cwd;
    s.cwd = rec.home;
  }
  return { ok: true };
};

export const exitCmd: CmdFunc = ({ s }) => {
  if (s.userStack.length > 0) {
    const prev = s.userStack.pop()!;
    s.currentUser = prev;
    s.effectiveGid = undefined;
    s.previousCwd = s.cwd;
    s.cwd = s.users[prev]?.home ?? '/root';
    return { ok: true };
  }
  return { out: 'logout', ok: true };
};

export const newgrpCmd: CmdFunc = ({ s, args }) => {
  const gname = args.find((a) => !a.startsWith('-')) ?? '';
  if (!gname) {
    s.effectiveGid = undefined;
    return { ok: true };
  }
  const g = s.groups[gname];
  if (!g) return err(`newgrp: 组 '${gname}' 不存在`);
  s.effectiveGid = g.gid;
  return { ok: true };
};

/* ---------------- vipw / vigr / pwck / grpck ---------------- */

export const vipwCmd: CmdFunc = () => ({
  out: 'vipw: 已锁定 /etc/passwd（模拟环境不提供交互式编辑，请使用 useradd、usermod 等命令）',
});

export const vigrCmd: CmdFunc = () => ({
  out: 'vigr: 已锁定 /etc/group（模拟环境不提供交互式编辑，请使用 groupadd、gpasswd 等命令）',
});

export const pwckCmd: CmdFunc = ({ s }) => {
  const issues: string[] = [];
  for (const u of Object.values(s.users)) {
    if (!findGroupByGid(s, u.gid)) issues.push(`用户 ${u.name}：组 ${u.gid} 不存在`);
    if (!getNode(s, resolvePath(s, u.home))) issues.push(`用户 ${u.name}：主目录 ${u.home} 不存在`);
  }
  if (issues.length === 0) return { out: 'pwck：没有发现错误' };
  return { out: issues.join('\n'), ok: true };
};

export const grpckCmd: CmdFunc = ({ s }) => {
  const issues: string[] = [];
  for (const u of Object.values(s.users)) {
    if (!findGroupByGid(s, u.gid)) issues.push(`用户 ${u.name}：主组 ${u.gid} 不存在`);
  }
  if (issues.length === 0) return { out: 'grpck：没有发现错误' };
  return { out: issues.join('\n'), ok: true };
};

export const userCommands: Record<string, CmdFunc> = {
  useradd: useraddCmd,
  usermod: usermodCmd,
  userdel: userdelCmd,
  passwd: passwdCmd,
  chage: chageCmd,
  groupadd: groupaddCmd,
  groupmod: groupmodCmd,
  groupdel: groupdelCmd,
  gpasswd: gpasswdCmd,
  id: idCmd,
  whoami: whoamiCmd,
  su: suCmd,
  exit: exitCmd,
  newgrp: newgrpCmd,
  vipw: vipwCmd,
  vigr: vigrCmd,
  pwck: pwckCmd,
  grpck: grpckCmd,
};

// 保留引用占位
void getUser;
void getGroup;
void primaryGroupOf;
void walk;
