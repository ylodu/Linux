import type { CmdFunc } from '../ctx';
import type { FsNode, VmState } from '../types';
import {
  basename,
  getDir,
  getNode,
  hasPerm,
  isRoot,
  joinPath,
  modeToRwx,
  parseOctalMode,
  parseSymbolicMode,
  resolvePath,
  walk,
} from '../vfs';

const err = (msg: string, ok = false) => ({ out: msg, ok });

function eachTarget(s: VmState, abs: string, recursive: boolean, fn: (node: FsNode, path: string) => void): void {
  const node = getNode(s, abs);
  if (!node) return;
  fn(node, abs);
  if (recursive && node.type === 'dir') {
    for (const item of walk(s, abs)) {
      if (item.path === abs) continue;
      fn(item.node, item.path);
    }
  }
}

/* ---------------- chmod ---------------- */

export const chmodCmd: CmdFunc = ({ s, args }) => {
  const recursive = args.includes('-R') || args.some((a) => /^-[a-zA-Z]*R/.test(a) && a.startsWith('-') && !/^[0-7]/.test(a));
  const rest: string[] = [];
  let modeSpec: string | null = null;
  for (const a of args) {
    if (a.startsWith('-') && a.length > 1 && modeSpec === null && !/^-[rwxXst]+$/.test(a)) continue;
    if (modeSpec === null) modeSpec = a;
    else rest.push(a);
  }
  if (modeSpec === null || rest.length === 0) return err('chmod: 缺少操作数');
  const out: string[] = [];
  let ok = true;
  for (const t of rest) {
    const abs = resolvePath(s, t);
    const node = getNode(s, abs);
    if (!node) {
      out.push(`chmod: 无法访问 '${t}': 没有那个文件或目录`);
      ok = false;
      continue;
    }
    let newMode: number | null = null;
    const octal = parseOctalMode(modeSpec);
    if (octal !== null) newMode = octal;
    else {
      // 符号模式对每个节点独立计算（= 需要基于当前权限）
      newMode = parseSymbolicMode(node.mode, modeSpec);
    }
    if (newMode === null) {
      out.push(`chmod: 无效模式：'${modeSpec}'`);
      ok = false;
      break;
    }
    const apply = (n: FsNode) => {
      if (!isRoot(s) && n.owner !== s.currentUser) return false;
      n.mode = octal !== null ? octal : parseSymbolicMode(n.mode, modeSpec!) ?? n.mode;
      return true;
    };
    if (!isRoot(s) && node.owner !== s.currentUser) {
      out.push(`chmod: 更改'${t}'的权限: 操作不允许`);
      ok = false;
      continue;
    }
    let failed = false;
    eachTarget(s, abs, recursive, (n) => {
      if (!apply(n)) failed = true;
    });
    if (failed) {
      out.push(`chmod: 更改'${t}'的权限: 操作不允许`);
      ok = false;
    }
  }
  return { out: out.join('\n'), ok };
};

/* ---------------- chown / chgrp ---------------- */

export const chownCmd: CmdFunc = ({ s, args }) => {
  const recursive = args.some((a) => a.startsWith('-') && a.includes('R'));
  const rest = args.filter((a) => !(a.startsWith('-') && a.length > 1));
  if (rest.length < 2) return err('chown: 缺少操作数');
  const spec = rest[0];
  const targets = rest.slice(1);
  const [ownerPart, groupPart] = spec.includes(':') ? spec.split(':') : spec.includes('.') ? spec.split('.') : [spec, undefined];
  if (ownerPart && !s.users[ownerPart]) return err(`chown: 无效的用户: '${ownerPart}'`);
  if (groupPart && !Object.values(s.groups).some((g) => g.name === groupPart)) return err(`chown: 无效的组: '${groupPart}'`);
  if (!isRoot(s)) return err(`chown: 更改文件所有者: 操作不允许`);
  const out: string[] = [];
  let ok = true;
  for (const t of targets) {
    const abs = resolvePath(s, t);
    if (!getNode(s, abs)) {
      out.push(`chown: 无法访问 '${t}': 没有那个文件或目录`);
      ok = false;
      continue;
    }
    eachTarget(s, abs, recursive, (n) => {
      if (ownerPart) n.owner = ownerPart;
      if (groupPart) n.group = groupPart;
    });
  }
  return { out: out.join('\n'), ok };
};

export const chgrpCmd: CmdFunc = ({ s, args }) => {
  const recursive = args.some((a) => a.startsWith('-') && a.includes('R'));
  const rest = args.filter((a) => !(a.startsWith('-') && a.length > 1));
  if (rest.length < 2) return err('chgrp: 缺少操作数');
  const group = rest[0];
  if (!s.groups[group]) return err(`chgrp: 无效的组: '${group}'`);
  if (!isRoot(s)) return err('chgrp: 更改文件所属组: 操作不允许');
  const out: string[] = [];
  let ok = true;
  for (const t of rest.slice(1)) {
    const abs = resolvePath(s, t);
    if (!getNode(s, abs)) {
      out.push(`chgrp: 无法访问 '${t}': 没有那个文件或目录`);
      ok = false;
      continue;
    }
    eachTarget(s, abs, recursive, (n) => {
      n.group = group;
    });
  }
  return { out: out.join('\n'), ok };
};

/* ---------------- umask ---------------- */

export const umaskCmd: CmdFunc = ({ s, args }) => {
  if (args.length === 0) return { out: s.umask };
  const v = args[0];
  if (!/^[0-7]{1,4}$/.test(v)) return err(`umask: ${v}: 无效的八进制数`);
  s.umask = v.padStart(4, '0');
  return { ok: true };
};

/* ---------------- chattr / lsattr ---------------- */

export const chattrCmd: CmdFunc = ({ s, args }) => {
  const rest = args.filter((a) => !(a.startsWith('-') && a.length > 1 && !/^[+-][a-zA-Z]+$/.test(a)));
  let spec: string | null = null;
  const files: string[] = [];
  for (const a of args) {
    if (spec === null && /^[+-][a-zA-Z]+$/.test(a)) spec = a;
    else if (!a.startsWith('-')) files.push(a);
  }
  if (!spec || files.length === 0) return err('chattr: 缺少操作数');
  const sign = spec[0];
  const letters = spec.slice(1);
  for (const ch of letters) {
    if (!'iaS'.includes(ch)) return err(`chattr: 未知的属性 '${ch}'（支持 i、a、S）`);
  }
  const out: string[] = [];
  let ok = true;
  for (const f of files) {
    const abs = resolvePath(s, f);
    const node = getNode(s, abs);
    if (!node) {
      out.push(`chattr: 无法 stat '${f}': 没有那个文件或目录`);
      ok = false;
      continue;
    }
    for (const ch of letters) {
      if (ch === 'i') node.attrs.i = sign === '+';
      else if (ch === 'a') node.attrs.a = sign === '+';
      else if (ch === 'S') node.attrs.S = sign === '+';
    }
  }
  return { out: out.join('\n'), ok };
};

function attrStr(node: FsNode): string {
  const sFlag = node.attrs.S ? 'S' : '-';
  const aFlag = node.attrs.a ? 'a' : '-';
  const iFlag = node.attrs.i ? 'i' : '-';
  return `----${sFlag}${aFlag}${iFlag}--------------`;
}

export const lsattrCmd: CmdFunc = ({ s, args }) => {
  const showAll = args.includes('-a');
  const dirOnly = args.includes('-d');
  const recursive = args.includes('-R');
  const targets = args.filter((a) => !a.startsWith('-'));
  if (targets.length === 0) targets.push('');
  const out: string[] = [];
  let ok = true;
  const listPath = (abs: string, display: string) => {
    const node = getNode(s, abs);
    if (!node) {
      out.push(`lsattr: 无法 stat ${display}: 没有那个文件或目录`);
      ok = false;
      return;
    }
    if (node.type === 'dir' && !dirOnly) {
      for (const [name, child] of Object.entries(node.children)) {
        if (!showAll && name.startsWith('.')) continue;
        out.push(`${attrStr(child)} ${joinPath(display, name)}`);
        if (recursive && child.type === 'dir') listChildrenDeep(joinPath(abs, name), joinPath(display, name));
      }
    } else {
      out.push(`${attrStr(node)} ${display}`);
    }
  };
  const listChildrenDeep = (abs: string, display: string) => {
    const node = getDir(s, abs);
    if (!node) return;
    for (const [name, child] of Object.entries(node.children)) {
      if (!showAll && name.startsWith('.')) continue;
      out.push(`${attrStr(child)} ${joinPath(display, name)}`);
      if (recursive && child.type === 'dir') listChildrenDeep(joinPath(abs, name), joinPath(display, name));
    }
  };
  for (const t of targets) {
    const abs = t === '' ? s.cwd : resolvePath(s, t);
    listPath(abs, t === '' ? '.' : t);
  }
  return { out: out.join('\n'), ok };
};

/* ---------------- setfacl / getfacl ---------------- */

function normalizePerms(p: string): string {
  const r = p.includes('r') ? 'r' : '-';
  const w = p.includes('w') ? 'w' : '-';
  const x = p.includes('x') ? 'x' : '-';
  return r + w + x;
}

export const setfaclCmd: CmdFunc = ({ s, args }) => {
  const recursive = args.some((a) => a.startsWith('-') && a.includes('R'));
  let modSpec: string | null = null;
  let delSpec: string | null = null;
  const targets: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-m') modSpec = args[++i];
    else if (a.startsWith('-m') && a.length > 2) modSpec = a.slice(2);
    else if (a === '-x') delSpec = args[++i];
    else if (a.startsWith('-x') && a.length > 2) delSpec = a.slice(2);
    else if (a.startsWith('-') && a.length > 1) continue;
    else targets.push(a);
  }
  if ((!modSpec && !delSpec) || targets.length === 0) return err('setfacl: 缺少操作数');
  const out: string[] = [];
  let ok = true;
  const applyTo = (node: FsNode) => {
    if (modSpec) {
      for (const part of modSpec.split(',')) {
        const segs = part.split(':');
        if (segs.length < 3) continue;
        const kind = segs[0];
        const name = segs[1];
        const perms = normalizePerms(segs[2]);
        if (kind === 'u' && name) {
          if (!s.users[name]) {
            out.push(`setfacl: 选项无效 -- '${part}'`);
            ok = false;
            return;
          }
          node.acl.users[name] = perms;
        } else if (kind === 'g' && name) {
          if (!s.groups[name]) {
            out.push(`setfacl: 选项无效 -- '${part}'`);
            ok = false;
            return;
          }
          node.acl.groups[name] = perms;
        }
      }
    }
    if (delSpec) {
      const segs = delSpec.split(':');
      const kind = segs[0];
      const name = segs[1];
      if (kind === 'u') delete node.acl.users[name];
      if (kind === 'g') delete node.acl.groups[name];
    }
  };
  for (const t of targets) {
    const abs = resolvePath(s, t);
    const node = getNode(s, abs);
    if (!node) {
      out.push(`setfacl: ${t}: 没有那个文件或目录`);
      ok = false;
      continue;
    }
    eachTarget(s, abs, recursive, applyTo);
  }
  return { out: out.join('\n'), ok };
};

export function getfaclText(s: VmState, abs: string, node: FsNode): string {
  const lines: string[] = [];
  lines.push(`# file: ${abs}`);
  lines.push(`# owner: ${node.owner}`);
  lines.push(`# group: ${node.group}`);
  const ownerPerms = modeToRwx(node.mode).slice(0, 3);
  const groupPerms = modeToRwx(node.mode).slice(3, 6);
  const otherPerms = modeToRwx(node.mode).slice(6, 9);
  lines.push(`user::${ownerPerms}`);
  for (const [u, p] of Object.entries(node.acl.users)) lines.push(`user:${u}:${p}`);
  lines.push(`group::${groupPerms}`);
  for (const [g, p] of Object.entries(node.acl.groups)) lines.push(`group:${g}:${p}`);
  lines.push(`mask::rwx`);
  lines.push(`other::${otherPerms}`);
  void s;
  return lines.join('\n');
}

export const getfaclCmd: CmdFunc = ({ s, args }) => {
  const targets = args.filter((a) => !a.startsWith('-'));
  if (targets.length === 0) return err('getfacl: 缺少操作数');
  const out: string[] = [];
  let ok = true;
  for (const t of targets) {
    const abs = resolvePath(s, t);
    const node = getNode(s, abs);
    if (!node) {
      out.push(`getfacl: ${t}: 没有那个文件或目录`);
      ok = false;
      continue;
    }
    out.push(getfaclText(s, abs, node));
  }
  return { out: out.join('\n'), ok };
};

export const permCommands: Record<string, CmdFunc> = {
  chmod: chmodCmd,
  chown: chownCmd,
  chgrp: chgrpCmd,
  umask: umaskCmd,
  chattr: chattrCmd,
  lsattr: lsattrCmd,
  setfacl: setfaclCmd,
  getfacl: getfaclCmd,
};

void basename;
void hasPerm;
