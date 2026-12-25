import type { DirNode, FileNode, FsNode, VmState } from './types';
import { BufferByteLength, basename, canModifyNode, dirname, getDir, getNode, hasPerm, isRoot, makeFile } from './vfs';
import { checkQuotaWrite } from './quota';
import { findGroupByGid } from './users';

export function primaryGroupOf(s: VmState, username: string): string {
  const u = s.users[username];
  if (!u) return username;
  return findGroupByGid(s, u.gid)?.name ?? username;
}

export interface WriteResult {
  ok: boolean;
  error?: string;
  warning?: string;
}

export interface WriteOpts {
  append?: boolean;
  owner?: string;
  mode?: number;
  size?: number;
}

/** 普通文本写入（echo 重定向 / cp / touch / 等），带权限、chattr、配额检查 */
export function writeTextFile(s: VmState, abs: string, content: string, opts: WriteOpts = {}): WriteResult {
  const parent = getDir(s, dirname(abs));
  if (!parent) return { ok: false, error: `无法创建普通文件 '${abs}': 没有那个文件或目录` };
  if (parent.attrs.i) return { ok: false, error: '不允许的操作' };
  const existing = getNode(s, abs);
  let owner = opts.owner ?? s.currentUser;
  let mode = opts.mode ?? 0o644;
  let group = primaryGroupOf(s, owner);
  if (existing) {
    if (existing.type === 'dir') return { ok: false, error: `无法创建普通文件 '${abs}': 是一个目录` };
    const mod = canModifyNode(existing, !!opts.append);
    if (!mod.ok) return { ok: false, error: mod.reason ?? '不允许的操作' };
    if (!isRoot(s) && !hasPerm(s, existing, 'w')) return { ok: false, error: '权限不够' };
    if (!isRoot(s) && !hasPerm(s, parent, 'x')) return { ok: false, error: '权限不够' };
    owner = existing.owner;
    group = existing.group;
    mode = existing.mode;
  } else {
    if (!isRoot(s) && (!hasPerm(s, parent, 'w') || !hasPerm(s, parent, 'x'))) {
      return { ok: false, error: '权限不够' };
    }
  }

  const size = opts.size ?? BufferByteLength(content);
  const oldSize = existing && existing.type === 'file' ? existing.size : 0;
  const newSize = opts.append && existing && existing.type === 'file' ? existing.size + size : size;
  let warning: string | undefined;
  if (!isRoot(s) && abs.startsWith('/home/')) {
    const q = checkQuotaWrite(s, s.currentUser, newSize - oldSize, existing ? 0 : 1);
    if (q.hardBlocked) return { ok: false, error: q.error ?? '超出硬盘限额' };
    warning = q.warning;
  }

  if (existing && existing.type === 'file') {
    if (opts.append) {
      existing.content += content;
      existing.size += opts.size ?? BufferByteLength(content);
    } else {
      existing.content = content;
      existing.size = opts.size ?? BufferByteLength(content);
    }
    existing.mtimeDays = 0;
    delete existing.mtimeLabel;
  } else {
    const f = makeFile(content, owner, group, mode);
    if (opts.size !== undefined) f.size = opts.size;
    parent.children[basename(abs)] = f;
  }
  return { ok: true, warning };
}

export interface RemoveResult {
  ok: boolean;
  error?: string;
  code?: 'notfound' | 'dir' | 'nonempty' | 'opnotperm' | 'perm';
}

function containsImmutable(node: FsNode): boolean {
  if (node.attrs.i) return true;
  if (node.type === 'dir') return Object.values(node.children).some(containsImmutable);
  return false;
}

export function removeNodeAt(s: VmState, abs: string, recursive: boolean): RemoveResult {
  if (abs === '/') return { ok: false, error: '拒绝删除根目录', code: 'opnotperm' };
  const node = getNode(s, abs);
  if (!node) return { ok: false, error: `无法删除 '${abs}': 没有那个文件或目录`, code: 'notfound' };
  const parent = getDir(s, dirname(abs));
  if (!parent) return { ok: false, error: '没有那个文件或目录', code: 'notfound' };
  if (parent.attrs.i || node.attrs.i) return { ok: false, error: '不允许的操作', code: 'opnotperm' };
  if (node.type === 'dir') {
    if (Object.keys(node.children).length > 0 && !recursive) return { ok: false, error: '目录非空', code: 'nonempty' };
    if (containsImmutable(node)) return { ok: false, error: '不允许的操作', code: 'opnotperm' };
  }
  if (!isRoot(s)) {
    if (!hasPerm(s, parent, 'w') || !hasPerm(s, parent, 'x')) return { ok: false, error: '权限不够', code: 'perm' };
    // 粘滞位目录（如 /tmp）：只有文件所有者、目录所有者或 root 能删除
    if ((parent.mode & 0o1000) && node.owner !== s.currentUser && parent.owner !== s.currentUser) {
      return { ok: false, error: '不允许的操作', code: 'opnotperm' };
    }
  }
  delete parent.children[basename(abs)];
  return { ok: true };
}

export function copyNodeDeep(node: FsNode, newOwner?: string, newGroup?: string): FsNode {
  const cloned: FsNode = JSON.parse(JSON.stringify(node));
  cloned.mtimeDays = 0;
  delete cloned.mtimeLabel;
  if (newOwner !== undefined) cloned.owner = newOwner;
  if (newGroup !== undefined) cloned.group = newGroup;
  return cloned;
}

export function countFiles(dir: DirNode): number {
  let n = 0;
  for (const c of Object.values(dir.children)) {
    n += c.type === 'dir' ? countFiles(c) : 1;
  }
  return n;
}

export type { FileNode };
