import type { DirNode, FileNode, FsNode, FsNodeBase, VmState } from './types';

/* ---------------- 节点构造 ---------------- */

export function baseProps(owner: string, group: string, mode: number, mtimeDays = 0): FsNodeBase {
  return {
    mode,
    owner,
    group,
    mtimeDays,
    attrs: {},
    acl: { users: {}, groups: {} },
    selinux: true,
  };
}

export function makeDir(owner: string, group: string, mode = 0o755, mtimeDays = 0): DirNode {
  return { ...baseProps(owner, group, mode, mtimeDays), type: 'dir', children: {} };
}

export function makeFile(
  content: string,
  owner: string,
  group: string,
  mode = 0o644,
  opts: { mtimeDays?: number; size?: number; mtimeLabel?: string } = {},
): FileNode {
  const node: FileNode = {
    ...baseProps(owner, group, mode, opts.mtimeDays ?? 0),
    type: 'file',
    content,
    size: opts.size ?? BufferByteLength(content),
  };
  if (opts.mtimeLabel) node.mtimeLabel = opts.mtimeLabel;
  return node;
}

export function BufferByteLength(s: string): number {
  // 中文按 UTF-8 3 字节粗略计算；ASCII 常用文件精确
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    n += c < 128 ? 1 : c < 2048 ? 2 : 3;
  }
  return n;
}

export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

/* ---------------- 路径 ---------------- */

export function normalizePath(base: string, p: string): string {
  const raw = p.startsWith('/') ? p : `${base}/${p}`;
  const parts: string[] = [];
  for (const seg of raw.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return '/' + parts.join('/');
}

export function resolvePath(s: VmState, p: string, base?: string): string {
  let raw = p;
  if (!raw || raw === '~') {
    raw = getHome(s);
  } else if (raw.startsWith('~/')) {
    raw = getHome(s) + raw.slice(1);
  } else if (raw.startsWith('~')) {
    const idx = raw.indexOf('/');
    const uname = idx === -1 ? raw.slice(1) : raw.slice(1, idx);
    const rest = idx === -1 ? '' : raw.slice(idx);
    const home = s.users[uname]?.home ?? `/${uname}`;
    raw = home + rest;
  }
  return normalizePath(base ?? s.cwd, raw);
}

export function joinPath(a: string, b: string): string {
  if (b.startsWith('/')) return normalizePath('/', b);
  return normalizePath(a, b);
}

export function basename(p: string): string {
  const n = p.replace(/\/+$/, '');
  if (!n) return '/';
  const i = n.lastIndexOf('/');
  return i === -1 ? n : n.slice(i + 1);
}

export function dirname(p: string): string {
  const n = p.replace(/\/+$/, '');
  const i = n.lastIndexOf('/');
  if (i <= 0) return '/';
  return n.slice(0, i);
}

export function getHome(s: VmState, username?: string): string {
  const name = username ?? s.currentUser;
  return s.users[name]?.home ?? (name === 'root' ? '/root' : `/home/${name}`);
}

export function getNode(s: VmState, abs: string): FsNode | null {
  if (abs === '/') return s.fs;
  let cur: FsNode = s.fs;
  for (const seg of abs.split('/').filter(Boolean)) {
    if (cur.type !== 'dir') return null;
    const next: FsNode | undefined = cur.children[seg];
    if (!next) return null;
    cur = next;
  }
  return cur;
}

export function getDir(s: VmState, abs: string): DirNode | null {
  const n = getNode(s, abs);
  return n && n.type === 'dir' ? n : null;
}

export function getParentDir(s: VmState, abs: string): DirNode | null {
  return getDir(s, dirname(abs));
}

export interface WalkItem {
  path: string; // 绝对路径
  rel: string; // 相对遍历根的路径
  node: FsNode;
}

export function walk(s: VmState, abs: string, includeSelf = false): WalkItem[] {
  const root = getNode(s, abs);
  if (!root) return [];
  const out: WalkItem[] = [];
  const visit = (node: FsNode, path: string, rel: string) => {
    out.push({ path, rel, node });
    if (node.type === 'dir') {
      for (const [name, child] of Object.entries(node.children)) {
        visit(child, path === '/' ? `/${name}` : `${path}/${name}`, rel ? `${rel}/${name}` : name);
      }
    }
  };
  if (root.type === 'dir') {
    if (includeSelf) visit(root, abs, '');
    else {
      for (const [name, child] of Object.entries(root.children)) {
        visit(child, abs === '/' ? `/${name}` : `${abs}/${name}`, name);
      }
    }
  } else if (includeSelf) {
    visit(root, abs, basename(abs));
  }
  return out;
}

/* ---------------- 权限 ---------------- */

export function groupNamesOf(s: VmState, username: string): string[] {
  const u = s.users[username];
  if (!u) return [];
  const out: string[] = [];
  for (const g of Object.values(s.groups)) {
    if (g.gid === u.gid || g.members.includes(username)) out.push(g.name);
  }
  return out;
}

export function isRoot(s: VmState): boolean {
  return s.currentUser === 'root';
}

function permStrBits(p: string): number {
  return (p.includes('r') ? 4 : 0) | (p.includes('w') ? 2 : 0) | (p.includes('x') ? 1 : 0);
}

/** 判断 node 上某用户是否拥有 r/w/x（ACL 简化：支持 acl.users 与 acl.groups） */
export function hasPerm(s: VmState, node: FsNode, perm: 'r' | 'w' | 'x', username?: string): boolean {
  const user = username ?? s.currentUser;
  if (user === 'root') return true;
  const bit = perm === 'r' ? 4 : perm === 'w' ? 2 : 1;
  const u = s.users[user];
  const groups = u ? groupNamesOf(s, user) : [];
  let perms = 0;
  if (node.owner === user) {
    perms = (node.mode >> 6) & 7;
  } else if (node.acl.users[user] !== undefined) {
    perms = permStrBits(node.acl.users[user]);
  } else {
    let groupBits = groups.includes(node.group) ? (node.mode >> 3) & 7 : -1;
    for (const [g, p] of Object.entries(node.acl.groups)) {
      if (groups.includes(g)) {
        const b = permStrBits(p);
        groupBits = groupBits < 0 ? b : groupBits | b;
      }
    }
    perms = groupBits >= 0 ? groupBits : node.mode & 7;
  }
  return (perms & bit) !== 0;
}

/** 是否允许“修改/删除/重命名”该节点：chattr +i 不允许；+a 只允许追加内容不允许删除/截断/改写 */
export function canModifyNode(node: FsNode, appendOnly = false): { ok: boolean; reason?: string } {
  if (node.attrs.i) return { ok: false, reason: '不允许的操作' };
  if (node.attrs.a && !appendOnly) return { ok: false, reason: '不允许的操作' };
  return { ok: true };
}

/**
 * 非 root 用户能否沿路径访问：经过的每一级父目录都要有 x（进入）权限；
 * 传入 needOnTarget 时还要求目标本身具备该权限（读文件要 r、进入目录要 x）。
 */
export function canTraverse(s: VmState, abs: string, needOnTarget?: 'r' | 'w' | 'x'): boolean {
  if (isRoot(s)) return true;
  let node: FsNode = s.fs;
  if (!hasPerm(s, node, 'x')) return false;
  const segs = abs.split('/').filter(Boolean);
  for (let i = 0; i < segs.length; i++) {
    if (node.type !== 'dir') return false;
    const child: FsNode | undefined = node.children[segs[i]];
    if (!child) return false;
    node = child;
    const isLast = i === segs.length - 1;
    if (isLast) {
      if (needOnTarget && !hasPerm(s, node, needOnTarget)) return false;
    } else if (!hasPerm(s, node, 'x')) {
      return false;
    }
  }
  return true;
}

export function modeToRwx(mode: number): string {
  const fmt = (bits: number, special: 's' | 't' | null, execBit: number): string => {
    const r = bits & 4 ? 'r' : '-';
    const w = bits & 2 ? 'w' : '-';
    let x = bits & 1 ? 'x' : '-';
    if (special === 's') x = bits & 1 ? 's' : 'S';
    if (special === 't') x = bits & 1 ? 't' : 'T';
    return r + w + x;
  };
  const owner = fmt((mode >> 6) & 7, mode & 0o4000 ? 's' : null, 1);
  const group = fmt((mode >> 3) & 7, mode & 0o2000 ? 's' : null, 1);
  const other = fmt(mode & 7, mode & 0o1000 ? 't' : null, 1);
  return owner + group + other;
}

export function parseOctalMode(str: string): number | null {
  if (!/^[0-7]{3,4}$/.test(str)) return null;
  return parseInt(str, 8);
}

export function parseSymbolicMode(mode: number, spec: string): number | null {
  let m = mode;
  const clauses = spec.split(',');
  for (const clause of clauses) {
    const re = /^([ugoa]*)([+\-=])([rwxXst]*)$/;
    const mm = re.exec(clause);
    if (!mm) return null;
    let who = mm[1] || 'a';
    if (who.includes('a')) who = 'ugo';
    const op = mm[2];
    const permsStr = mm[3];
    const bitsFor = (shift: number): number => {
      let b = 0;
      if (permsStr.includes('r')) b |= 4;
      if (permsStr.includes('w')) b |= 2;
      if (permsStr.includes('x') || permsStr.includes('X')) b |= 1;
      return b << shift;
    };
    for (const w of who) {
      const shift = w === 'u' ? 6 : w === 'g' ? 3 : 0;
      let b = bitsFor(shift);
      if (permsStr.includes('s')) {
        if (w === 'u') b |= 0o4000;
        if (w === 'g') b |= 0o2000;
      }
      if (permsStr.includes('t')) {
        if (w === 'o') b |= 0o1000;
      }
      if (op === '+') m |= b;
      else if (op === '-') m &= ~b;
      else {
        m &= ~(7 << shift);
        m |= b & (7 << shift);
      }
    }
  }
  return m;
}

export function hasAcl(node: FsNode): boolean {
  return Object.keys(node.acl.users).length > 0 || Object.keys(node.acl.groups).length > 0;
}
