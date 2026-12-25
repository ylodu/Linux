import type { CmdFunc } from '../ctx';
import type { ArchiveEntry, DirNode, FileNode, FsNode, VmState } from '../types';
import {
  basename,
  canModifyNode,
  canTraverse,
  dirname,
  getDir,
  getHome,
  getNode,
  hasAcl,
  hasPerm,
  isRoot,
  joinPath,
  makeDir,
  modeToRwx,
  resolvePath,
  walk,
} from '../vfs';
import { DAY_MS, NOW_MS, globToRegExp, humanBytes, mtimeText, parseBytes } from '../util';
import { getFileContent, linesOf } from '../content';
import { primaryGroupOf, removeNodeAt, writeTextFile } from '../ops';
import { checkQuotaWrite } from '../quota';

const err = (msg: string, ok = false) => ({ out: msg, ok });

function currentGroup(s: VmState): string {
  return primaryGroupOf(s, s.currentUser);
}

function curDirMode(s: VmState): number {
  const mask = parseInt(s.umask || '0022', 8);
  return 0o777 & ~mask;
}

function curFileMode(s: VmState): number {
  const mask = parseInt(s.umask || '0022', 8);
  return 0o666 & ~mask;
}

function readTarget(s: VmState, abs: string): { text: string; ok: true } | { error: string; ok: false } {
  const node = getNode(s, abs);
  if (!node) return { ok: false, error: `没有那个文件或目录` };
  if (node.type === 'dir') return { ok: false, error: `是一个目录` };
  if (!canTraverse(s, abs, 'r')) return { ok: false, error: `权限不够` };
  return { ok: true, text: getFileContent(s, abs, node) };
}

/* ---------------- pwd / cd ---------------- */

export const pwdCmd: CmdFunc = ({ s }) => ({ out: s.cwd });

export const cdCmd: CmdFunc = ({ s, args }) => {
  const arg = args[0];
  let target: string;
  if (!arg || arg === '~') target = getHome(s);
  else if (arg === '-') target = s.previousCwd;
  else target = resolvePath(s, arg);
  const rawNode = getNode(s, target);
  if (!rawNode) return err(`cd: ${arg}: 没有那个文件或目录`);
  if (rawNode.type !== 'dir') return err(`cd: ${arg}: 不是目录`);
  const node = getDir(s, target);
  if (!node) return err(`cd: ${arg}: 不是目录`);
  if (!canTraverse(s, target, 'x')) return err(`cd: ${arg}: 权限不够`);
  if (target !== s.cwd) s.previousCwd = s.cwd;
  s.cwd = target;
  return { ok: true };
};

/* ---------------- ls ---------------- */

function lsEntry(s: VmState, abs: string, name: string, node: FsNode, long: boolean, flags: Set<string>): string {
  if (!long) {
    let out = name;
    if (flags.has('F')) {
      if (node.type === 'dir') out += '/';
      else if (node.mode & 0o111) out += '*';
    }
    return out;
  }
  const typeCh = node.type === 'dir' ? 'd' : '-';
  const perm = modeToRwx(node.mode) + (hasAcl(node) ? '+' : '.');
  const links = node.type === 'dir' ? 2 : 1;
  let size = node.type === 'dir' ? 4096 : node.size;
  if (abs === '/etc/passwd' || abs === '/etc/shadow' || abs === '/etc/group' || abs === '/etc/gshadow') {
    size = getFileContent(s, abs, node as FileNode).length;
  }
  const sizeStr = flags.has('h') ? humanBytes(size) : String(size);
  return `${typeCh}${perm} ${links} ${node.owner} ${node.group} ${sizeStr} ${mtimeText(node.mtimeDays, node.mtimeLabel)} ${name}`;
}

const LS_KNOWN_FLAGS = new Set(['a', 'l', 't', 'F', 'R', 'd', 'h', 'g', '1']);

export const lsCmd: CmdFunc = ({ s, args }) => {
  const flags = new Set<string>();
  const paths: string[] = [];
  for (const a of args) {
    if (a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (!LS_KNOWN_FLAGS.has(ch)) return err(`ls: 无效选项 -- '${ch}'`);
        flags.add(ch);
      }
    } else paths.push(a);
  }
  if (paths.length === 0) paths.push('');
  const long = flags.has('l');
  const showAll = flags.has('a');
  const recursive = flags.has('R');
  const out: string[] = [];
  let hadError = false;

  const listDir = (abs: string, displayArg: string, showHeader: boolean) => {
    const dir = getDir(s, abs);
    if (!dir) return;
    if (!hasPerm(s, dir, 'r')) {
      out.push(`ls: 无法打开目录 '${displayArg}': 权限不够`);
      hadError = true;
      return;
    }
    let entries = Object.entries(dir.children).filter(([n]) => showAll || !n.startsWith('.'));
    if (flags.has('t')) entries.sort((a, b) => a[1].mtimeDays - b[1].mtimeDays || a[0].localeCompare(b[0]));
    else entries.sort((a, b) => a[0].localeCompare(b[0]));
    if (showHeader) out.push(`${displayArg}:`);
    if (long) {
      const total = entries.reduce((acc, [, n]) => acc + Math.max(4, Math.ceil((n.type === 'dir' ? 4 : n.size) / 1024) * 4), 0);
      out.push(`总用量 ${total}`);
      for (const [name, node] of entries) out.push(lsEntry(s, joinPath(abs, name), name, node, true, flags));
    } else {
      if (entries.length) out.push(entries.map(([name, node]) => lsEntry(s, joinPath(abs, name), name, node, false, flags)).join('  '));
    }
    if (recursive) {
      for (const [name, node] of entries) {
        if (node.type === 'dir') {
          out.push('');
          listDir(joinPath(abs, name), joinPath(abs, name), true);
        }
      }
    }
  };

  const multi = paths.length > 1;
  for (const p of paths) {
    const abs = p === '' ? s.cwd : resolvePath(s, p);
    const node = getNode(s, abs);
    const label = p === '' ? '.' : p;
    if (!node) {
      out.push(`ls: 无法访问 '${label}': 没有那个文件或目录`);
      hadError = true;
      continue;
    }
    if (!canTraverse(s, abs)) {
      out.push(`ls: 无法访问 '${label}': 权限不够`);
      hadError = true;
      continue;
    }
    if (node.type === 'file') {
      out.push(lsEntry(s, abs, label, node, long, flags));
    } else if (flags.has('d')) {
      const baseName = label === '.' ? '.' : basename(abs);
      out.push(lsEntry(s, abs, baseName, node, long, flags));
    } else {
      if (multi) {
        if (out.length) out.push('');
        out.push(`${label}:`);
      }
      listDir(abs, label, recursive && !multi);
    }
  }
  return { out: out.join('\n'), ok: !hadError };
};

/* ---------------- mkdir / rmdir ---------------- */

export const mkdirCmd: CmdFunc = ({ s, args }) => {
  let parents = false;
  const paths: string[] = [];
  for (const a of args) {
    if (a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (ch === 'p') parents = true;
        else if (ch === 'v') continue;
        else return err(`mkdir: 无效选项 -- '${ch}'`);
      }
    } else paths.push(a);
  }
  const out: string[] = [];
  let ok = true;
  for (const p of paths) {
    const abs = resolvePath(s, p);
    const existing = getNode(s, abs);
    if (existing) {
      if (parents && existing.type === 'dir') continue;
      out.push(`mkdir: 无法创建目录"${p}": 文件已存在`);
      ok = false;
      continue;
    }
    if (parents) {
      const segs = abs.split('/').filter(Boolean);
      let curPath = '';
      let failed = false;
      for (let i = 0; i < segs.length; i++) {
        const nextPath = `${curPath}/${segs[i]}`;
        const n = getNode(s, nextPath);
        if (n) {
          if (n.type !== 'dir') {
            out.push(`mkdir: 无法创建目录"${p}": 不是目录`);
            ok = false;
            failed = true;
            break;
          }
        } else {
          const par = getDir(s, curPath || '/');
          if (!par) {
            failed = true;
            ok = false;
            break;
          }
          if (par.attrs.i || (!isRoot(s) && (!hasPerm(s, par, 'w') || !hasPerm(s, par, 'x')))) {
            out.push(`mkdir: 无法创建目录"${p}": 权限不够`);
            ok = false;
            failed = true;
            break;
          }
          par.children[segs[i]] = makeDir(s.currentUser, currentGroup(s), curDirMode(s));
        }
        curPath = nextPath;
      }
      if (failed) continue;
    } else {
      const par = getDir(s, dirname(abs));
      if (!par) {
        out.push(`mkdir: 无法创建目录"${p}": 没有那个文件或目录`);
        ok = false;
        continue;
      }
      if (par.attrs.i) {
        out.push(`mkdir: 无法创建目录"${p}": 不允许的操作`);
        ok = false;
        continue;
      }
      if (!isRoot(s) && (!hasPerm(s, par, 'w') || !hasPerm(s, par, 'x'))) {
        out.push(`mkdir: 无法创建目录"${p}": 权限不够`);
        ok = false;
        continue;
      }
      par.children[basename(abs)] = makeDir(s.currentUser, currentGroup(s), curDirMode(s));
    }
  }
  return { out: out.join('\n'), ok };
};

export const rmdirCmd: CmdFunc = ({ s, args }) => {
  const parents = args.includes('-p');
  const paths = args.filter((a) => !a.startsWith('-'));
  const out: string[] = [];
  let ok = true;
  for (const p of paths) {
    let abs = resolvePath(s, p);
    for (;;) {
      const node = getDir(s, abs);
      if (!node) {
        out.push(`rmdir: 删除 '${p}' 失败：没有那个文件或目录`);
        ok = false;
        break;
      }
      if (Object.keys(node.children).length > 0) {
        out.push(`rmdir: 删除 '${p}' 失败：目录非空`);
        ok = false;
        break;
      }
      if (node.attrs.i) {
        out.push(`rmdir: 删除 '${p}' 失败：不允许的操作`);
        ok = false;
        break;
      }
      const res = removeNodeAt(s, abs, false);
      if (!res.ok) {
        out.push(`rmdir: 删除 '${p}' 失败：${res.error}`);
        ok = false;
        break;
      }
      if (!parents) break;
      const next = dirname(abs);
      if (next === '/' || next === abs) break;
      abs = next;
    }
  }
  return { out: out.join('\n'), ok };
};

/* ---------------- touch ---------------- */

export const touchCmd: CmdFunc = ({ s, args }) => {
  let dateStr: string | undefined;
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-d') dateStr = args[++i];
    else if (a.startsWith('-d') && a.length > 2) dateStr = a.slice(2);
    else if (a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (!'amcf'.includes(ch)) return err(`touch: 无效选项 -- '${ch}'`);
      }
    } else files.push(a);
  }
  if (files.length === 0) return err('touch: 缺少文件操作数');
  const out: string[] = [];
  let ok = true;
  let mtimeDays = 0;
  let mtimeLabel: string | undefined;
  let mtimeMs: number | undefined;
  if (dateStr) {
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(dateStr);
    if (!m) return err(`touch: 无效的日期格式 '${dateStr}'`);
    const y = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10);
    const d = parseInt(m[3], 10);
    mtimeMs = Date.UTC(y, mo - 1, d);
    mtimeDays = Math.max(0, Math.round((NOW_MS - mtimeMs) / DAY_MS));
    mtimeLabel = `${y}年 ${mo}月 ${d}日`;
  }
  for (const f of files) {
    const abs = resolvePath(s, f);
    const node = getNode(s, abs);
    if (node) {
      const mod = canModifyNode(node);
      if (!mod.ok) {
        out.push(`touch: 无法 touch '${f}': ${mod.reason}`);
        ok = false;
        continue;
      }
      if (!isRoot(s) && node.type === 'file' && !hasPerm(s, node, 'w')) {
        out.push(`touch: 无法 touch '${f}': 权限不够`);
        ok = false;
        continue;
      }
      node.mtimeDays = dateStr ? mtimeDays : 0;
      if (dateStr) node.mtimeLabel = mtimeLabel;
      else delete node.mtimeLabel;
    } else {
      const res = writeTextFile(s, abs, '', { mode: curFileMode(s) });
      if (!res.ok) {
        out.push(`touch: 无法创建 '${f}': ${res.error}`);
        ok = false;
      }
    }
  }
  return { out: out.join('\n'), ok };
};

/* ---------------- cp / mv / rm ---------------- */

function isDirAt(s: VmState, abs: string): boolean {
  const n = getNode(s, abs);
  return !!n && n.type === 'dir';
}

const CP_KNOWN_FLAGS = new Set(['r', 'R', 'a', 'i', 'f', 'u', 'v']);

export const cpCmd: CmdFunc = ({ s, args }) => {
  const flags = new Set<string>();
  const operands: string[] = [];
  for (const a of args) {
    if (a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (!CP_KNOWN_FLAGS.has(ch)) return err(`cp: 无效选项 -- '${ch}'`);
        flags.add(ch);
      }
    } else operands.push(a);
  }
  if (operands.length < 2) return err('cp: 缺少文件操作数');
  const recursive = flags.has('r') || flags.has('R') || flags.has('a');
  const preserve = flags.has('a');
  const destArg = operands[operands.length - 1];
  const srcs = operands.slice(0, -1);
  const destAbs = resolvePath(s, destArg);
  const destNode = getNode(s, destAbs);
  const out: string[] = [];
  let ok = true;

  const copyOne = (srcAbs: string, srcArg: string, targetAbs: string) => {
    const srcNode = getNode(s, srcAbs);
    if (!srcNode) {
      out.push(`cp: 无法获取'${srcArg}'的源文件状态: 没有那个文件或目录`);
      ok = false;
      return;
    }
    if (srcNode.type === 'dir' && !recursive) {
      out.push(`cp: 未指定 -r；略过目录'${srcArg}'`);
      ok = false;
      return;
    }
    if (!canTraverse(s, srcAbs, 'r')) {
      out.push(`cp: 无法读取'${srcArg}': 权限不够`);
      ok = false;
      return;
    }
    const existing = getNode(s, targetAbs);
    if (srcNode.type === 'dir' && existing && existing.type === 'file') {
      out.push(`cp: 无法用目录 '${srcArg}' 覆盖非目录 '${destArg}'`);
      ok = false;
      return;
    }
    if (flags.has('u') && existing && existing.type === 'file' && srcNode.type === 'file') {
      if (srcNode.mtimeDays >= existing.mtimeDays) return; // 源不比目标新，不复制
    }
    if (srcNode.type === 'file') {
      if (existing && existing.type === 'dir') return; // 已在调用处纠正
      if (existing) {
        const mod = canModifyNode(existing);
        if (!mod.ok) {
          out.push(`cp: 无法创建普通文件 '${targetAbs}': ${mod.reason}`);
          ok = false;
          return;
        }
      }
      const text = getFileContent(s, srcAbs, srcNode);
      const res = writeTextFile(s, targetAbs, text, {
        mode: preserve ? srcNode.mode : 0o644,
        owner: preserve ? srcNode.owner : undefined,
        size: srcNode.size,
      });
      if (!res.ok) {
        out.push(`cp: 无法创建普通文件 '${targetAbs}': ${res.error}`);
        ok = false;
      } else if (res.warning) out.push(res.warning);
      return;
    }
    // 目录递归复制
    const destPar = getDir(s, dirname(targetAbs));
    if (!destPar) {
      out.push(`cp: 无法创建目录 '${targetAbs}': 没有那个文件或目录`);
      ok = false;
      return;
    }
    const newDir = existing && existing.type === 'dir' ? existing : makeDir(preserve ? srcNode.owner : s.currentUser, preserve ? srcNode.group : currentGroup(s), srcNode.mode);
    if (!existing) destPar.children[basename(targetAbs)] = newDir;
    for (const [name, child] of Object.entries(srcNode.children)) {
      const childSrc = joinPath(srcAbs, name);
      const childDst = joinPath(targetAbs, name);
      if (child.type === 'dir') {
        copyOne(childSrc, joinPath(srcArg, name), childDst);
      } else {
        const en = getNode(s, childDst);
        if (en && en.type === 'file') {
          const mod = canModifyNode(en);
          if (!mod.ok) {
            out.push(`cp: 无法创建普通文件 '${childDst}': ${mod.reason}`);
            ok = false;
            continue;
          }
        }
        const res = writeTextFile(s, childDst, getFileContent(s, childSrc, child), {
          mode: preserve ? child.mode : 0o644,
          owner: preserve ? child.owner : undefined,
          size: child.size,
        });
        if (!res.ok) {
          out.push(`cp: 无法创建普通文件 '${childDst}': ${res.error}`);
          ok = false;
        }
      }
    }
  };

  for (const srcArg of srcs) {
    const srcAbs = resolvePath(s, srcArg);
    const targetIsDir = destNode && destNode.type === 'dir';
    const targetAbs = targetIsDir || srcs.length > 1 ? joinPath(destAbs, basename(srcAbs)) : destAbs;
    if (!destNode && srcs.length > 1) {
      out.push(`cp: 目标 '${destArg}' 不是目录`);
      ok = false;
      continue;
    }
    if (srcAbs === targetAbs) {
      out.push(`cp: '${srcArg}' 与 '${destArg}' 为同一文件`);
      ok = false;
      continue;
    }
    copyOne(srcAbs, srcArg, targetAbs);
  }
  return { out: out.join('\n'), ok };
};

export const mvCmd: CmdFunc = ({ s, args }) => {
  const operands: string[] = [];
  for (const a of args) {
    if (a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (!'ifv'.includes(ch)) return err(`mv: 无效选项 -- '${ch}'`);
      }
    } else operands.push(a);
  }
  if (operands.length < 2) return err('mv: 缺少文件操作数');
  const destArg = operands[operands.length - 1];
  const srcs = operands.slice(0, -1);
  const destAbs = resolvePath(s, destArg);
  const destNode = getNode(s, destAbs);
  const out: string[] = [];
  let ok = true;

  for (const srcArg of srcs) {
    const srcAbs = resolvePath(s, srcArg);
    const srcNode = getNode(s, srcAbs);
    if (!srcNode) {
      out.push(`mv: 无法获取'${srcArg}'的文件状态: 没有那个文件或目录`);
      ok = false;
      continue;
    }
    const targetIsDir = destNode && destNode.type === 'dir';
    const targetAbs = targetIsDir || srcs.length > 1 ? joinPath(destAbs, basename(srcAbs)) : destAbs;
    const targetPar = getDir(s, dirname(targetAbs));
    if (!targetPar) {
      out.push(`mv: 无法将 '${srcArg}' 移动至 '${destArg}': 没有那个文件或目录`);
      ok = false;
      continue;
    }
    if (srcAbs === targetAbs) {
      out.push(`mv: '${srcArg}' 与 '${destArg}' 为同一文件`);
      ok = false;
      continue;
    }
    if (srcNode.type === 'dir' && (targetAbs === srcAbs || targetAbs.startsWith(srcAbs + '/'))) {
      out.push(`mv: 无法将 '${srcArg}' 移动至自身的子目录 '${destArg}'`);
      ok = false;
      continue;
    }
    if (targetPar.attrs.i || srcNode.attrs.i) {
      out.push(`mv: 无法移动 '${srcArg}': 不允许的操作`);
      ok = false;
      continue;
    }
    const existingTarget = getNode(s, targetAbs);
    if (existingTarget) {
      if (existingTarget.type === 'dir' && srcNode.type === 'file') {
        // 已由 targetIsDir 分支处理；此处不会发生
      }
      if (existingTarget.type === 'dir' && srcNode.type === 'dir') {
        // 目标目录已存在，把源目录“移入”其内部由上面的 basename 分支处理
      }
      if (!targetIsDir) {
        if (existingTarget.type === 'dir') {
          out.push(`mv: 无法用非目录 '${srcArg}' 覆盖目录 '${destArg}'`);
          ok = false;
          continue;
        }
        const mod = canModifyNode(existingTarget, false);
        if (!mod.ok) {
          out.push(`mv: 无法移动 '${srcArg}': ${mod.reason}`);
          ok = false;
          continue;
        }
      }
    }
    if (!isRoot(s) && (!hasPerm(s, targetPar, 'w') || !hasPerm(s, targetPar, 'x'))) {
      out.push(`mv: 无法移动 '${srcArg}': 权限不够`);
      ok = false;
      continue;
    }
    const oldPar = getDir(s, dirname(srcAbs));
    if (!oldPar) {
      ok = false;
      continue;
    }
    if (!isRoot(s) && (!hasPerm(s, oldPar, 'w') || !hasPerm(s, oldPar, 'x'))) {
      out.push(`mv: 无法移动 '${srcArg}': 权限不够`);
      ok = false;
      continue;
    }
    delete oldPar.children[basename(srcAbs)];
    // 如果目标已存在且不是目录（覆盖）
    if (!targetIsDir && targetPar.children[basename(targetAbs)]) {
      targetPar.children[basename(targetAbs)] = srcNode;
    } else {
      targetPar.children[basename(targetAbs)] = srcNode;
    }
  }
  return { out: out.join('\n'), ok };
};

export const rmCmd: CmdFunc = ({ s, args }) => {
  const flags = new Set<string>();
  const paths: string[] = [];
  for (const a of args) {
    if (a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (!'rRfiv'.includes(ch)) return err(`rm: 无效选项 -- '${ch}'`);
        flags.add(ch);
      }
    } else paths.push(a);
  }
  const recursive = flags.has('r') || flags.has('R');
  const force = flags.has('f');
  if (paths.length === 0) {
    return force ? { ok: true } : err('rm: 缺少操作数');
  }
  const out: string[] = [];
  let ok = true;
  for (const p of paths) {
    const abs = resolvePath(s, p);
    const node = getNode(s, abs);
    if (!node) {
      if (!force) {
        out.push(`rm: 无法删除'${p}': 没有那个文件或目录`);
        ok = false;
      }
      continue;
    }
    if (abs === '/') {
      out.push(`rm: 拒绝删除 '/': 不允许的操作`);
      ok = false;
      continue;
    }
    if (node.type === 'dir' && !recursive) {
      out.push(`rm: 无法删除'${p}': 是一个目录`);
      ok = false;
      continue;
    }
    const res = removeNodeAt(s, abs, recursive);
    if (!res.ok) {
      if (res.code === 'notfound' && force) continue;
      out.push(`rm: 无法删除'${p}': ${res.error}`);
      ok = false;
    }
  }
  return { out: out.join('\n'), ok };
};

/* ---------------- echo ---------------- */

export const echoCmd: CmdFunc = ({ args }) => ({ out: args.join(' ') });

/* ---------------- cat / head / tail ---------------- */

export const catCmd: CmdFunc = ({ s, args, stdin }) => {
  const numberAll = args.includes('-n');
  const numberNonBlank = args.includes('-b');
  const files = args.filter((a) => !(a.startsWith('-') && a.length > 1));
  const out: string[] = [];
  let ok = true;
  const render = (text: string) => {
    if (!numberAll && !numberNonBlank) {
      out.push(text.replace(/\n$/, ''));
      return;
    }
    const lines = linesOf(text);
    let counter = 0;
    const res: string[] = [];
    for (const line of lines) {
      if (numberNonBlank) {
        if (line.trim() !== '') {
          counter++;
          res.push(`${String(counter).padStart(6)}\t${line}`);
        } else res.push(line);
      } else {
        counter++;
        res.push(`${String(counter).padStart(6)}\t${line}`);
      }
    }
    out.push(res.join('\n'));
  };
  if (files.length === 0) {
    if (stdin) render(stdin);
    return { out: out.join('\n'), ok };
  }
  for (const f of files) {
    const abs = resolvePath(s, f);
    const r = readTarget(s, abs);
    if (!r.ok) {
      out.push(`cat: ${f}: ${r.error}`);
      ok = false;
      continue;
    }
    render(r.text);
  }
  return { out: out.join('\n'), ok };
};

function parseHeadTail(
  args: string[],
  cmd: string,
): { n: number; bytes?: number; fromStart: boolean; files: string[]; error?: string } {
  let n = 10;
  let bytes: number | undefined;
  let fromStart = false;
  const files: string[] = [];
  const fail = (error: string) => ({ n, bytes, fromStart, files, error });
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-n') {
      const v = args[++i];
      if (v === undefined) return fail(`${cmd}: 选项 '-n' 需要参数`);
      const m = /^(\+?)(\d+)$/.exec(v);
      if (!m) return fail(`${cmd}: 无效的数字: '${v}'`);
      if (m[1]) fromStart = true;
      n = parseInt(m[2], 10);
    } else if (/^-n\+\d+$/.test(a)) {
      fromStart = true;
      n = parseInt(a.slice(3), 10);
    } else if (/^-n\d+$/.test(a)) {
      n = parseInt(a.slice(2), 10);
    } else if (/^-\d+$/.test(a)) {
      n = parseInt(a.slice(1), 10);
    } else if (a === '-c') {
      const v = args[++i];
      if (v === undefined) return fail(`${cmd}: 选项 '-c' 需要参数`);
      if (!/^\d+$/.test(v)) return fail(`${cmd}: 无效的数字: '${v}'`);
      bytes = parseInt(v, 10);
    } else if (a.startsWith('-') && a.length > 1) {
      return fail(`${cmd}: 无效选项 -- '${a}'`);
    } else files.push(a);
  }
  return { n, bytes, fromStart, files };
}

function readMany(s: VmState, files: string[], stdin: string): { text: string; ok: boolean; err?: string } {
  if (files.length === 0) return { text: stdin, ok: true };
  const parts: string[] = [];
  for (const f of files) {
    const abs = resolvePath(s, f);
    const r = readTarget(s, abs);
    if (!r.ok) return { text: '', ok: false, err: `${f}: ${r.error}` };
    parts.push(r.text);
  }
  return { text: parts.join(''), ok: true };
}

export const headCmd: CmdFunc = ({ s, args, stdin }) => {
  const p = parseHeadTail(args, 'head');
  if (p.error) return err(p.error);
  const { n, bytes, files } = p;
  const r = readMany(s, files, stdin);
  if (!r.ok) return err(`head: ${r.err}`);
  if (bytes !== undefined) {
    const text = r.text.slice(0, bytes);
    return { out: text.replace(/\n$/, '') };
  }
  const lines = linesOf(r.text);
  return { out: lines.slice(0, Math.max(0, n)).join('\n') };
};

export const tailCmd: CmdFunc = ({ s, args, stdin }) => {
  const p = parseHeadTail(args, 'tail');
  if (p.error) return err(p.error);
  const { n, bytes, fromStart, files } = p;
  const r = readMany(s, files, stdin);
  if (!r.ok) return err(`tail: ${r.err}`);
  if (bytes !== undefined) {
    const text = r.text;
    return { out: text.split('\n').join('\n').slice(-bytes) };
  }
  const lines = linesOf(r.text);
  if (fromStart) return { out: lines.slice(Math.max(0, n - 1)).join('\n') };
  return { out: lines.slice(-Math.max(0, n)).join('\n') };
};

/* ---------------- more / less ---------------- */

function pagerCmd(lessMode: boolean): CmdFunc {
  return ({ s, args, stdin, openInteractive }) => {
    const files = args.filter((a) => !a.startsWith('-'));
    let text = '';
    let title = '';
    if (files.length === 0) text = stdin;
    else {
      title = files[0];
      const abs = resolvePath(s, files[0]);
      const r = readTarget(s, abs);
      if (!r.ok) return err(`${lessMode ? 'less' : 'more'}: ${r.error}`);
      text = r.text;
    }
    const lines = linesOf(text);
    const page = 20;
    if (lines.length <= page) return { out: lines.join('\n') };
    openInteractive?.({ kind: 'pager', lines, pos: page, lessMode, title });
    return { out: lines.slice(0, page).join('\n') };
  };
}

export const moreCmd = pagerCmd(false);
export const lessCmd = pagerCmd(true);

/* ---------------- grep ---------------- */

export const grepCmd: CmdFunc = ({ s, args, stdin }) => {
  const f = { v: false, n: false, i: false, A: 0, B: 0 };
  const files: string[] = [];
  let pattern: string | null = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-v') f.v = true;
    else if (a === '-n') f.n = true;
    else if (a === '-i') f.i = true;
    else if (/^-\d+$/.test(a)) {
      const k = parseInt(a.slice(1), 10);
      f.A = k;
      f.B = k;
    } else if (a === '-A') f.A = parseInt(args[++i], 10) || 0;
    else if (a === '-B') f.B = parseInt(args[++i], 10) || 0;
    else if (a === '-C') {
      const k = parseInt(args[++i], 10) || 0;
      f.A = k;
      f.B = k;
    } else if (/^-A\d+$/.test(a)) f.A = parseInt(a.slice(2), 10);
    else if (/^-B\d+$/.test(a)) f.B = parseInt(a.slice(2), 10);
    else if (/^-C\d+$/.test(a)) {
      const k = parseInt(a.slice(2), 10);
      f.A = k;
      f.B = k;
    } else if (a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (ch === 'v') f.v = true;
        else if (ch === 'n') f.n = true;
        else if (ch === 'i') f.i = true;
      }
    } else if (pattern === null) pattern = a;
    else files.push(a);
  }
  if (pattern === null) return err('grep: 缺少搜索模式');
  let re: RegExp;
  try {
    re = new RegExp(pattern, f.i ? 'i' : '');
  } catch {
    return err(`grep: 无效的正则表达式: ${pattern}`);
  }
  const targets: { name: string; text: string }[] = [];
  if (files.length === 0) targets.push({ name: '', text: stdin });
  else {
    for (const file of files) {
      const abs = resolvePath(s, file);
      const r = readTarget(s, abs);
      if (!r.ok) return err(`grep: ${file}: ${r.error}`);
      targets.push({ name: files.length > 1 ? file : '', text: r.text });
    }
  }
  const out: string[] = [];
  for (const t of targets) {
    const lines = linesOf(t.text);
    const isMatch = lines.map((l) => {
      re.lastIndex = 0;
      const m = re.test(l);
      return f.v ? !m : m;
    });
    const marks: ('match' | 'ctx' | null)[] = lines.map(() => null);
    lines.forEach((_, idx) => {
      if (!isMatch[idx]) return;
      marks[idx] = 'match';
      for (let j = Math.max(0, idx - f.B); j <= Math.min(lines.length - 1, idx + f.A); j++) {
        if (marks[j] === null) marks[j] = 'ctx';
      }
    });
    for (let idx = 0; idx < lines.length; idx++) {
      const mark = marks[idx];
      if (!mark) continue;
      let prefix = '';
      if (t.name) prefix += `${t.name}:`;
      if (f.n) prefix += mark === 'match' ? `${idx + 1}:` : `${idx + 1}-`;
      else if (mark === 'ctx' && !t.name) prefix += '';
      out.push(`${prefix}${lines[idx]}`);
    }
  }
  return { out: out.join('\n'), ok: true };
};

/* ---------------- find ---------------- */

export const findCmd: CmdFunc = ({ s, args, run }) => {
  let startArg = '.';
  let i = 0;
  if (args[0] && !args[0].startsWith('-') && args[0] !== '{}' && args[0] !== '!') {
    startArg = args[0];
    i = 1;
  }
  const startAbs = resolvePath(s, startArg);
  if (!getNode(s, startAbs)) return err(`find: '${startArg}': 没有那个文件或目录`);
  const startNode = getNode(s, startAbs)!;
  if (!isRoot(s) && startNode.type === 'dir' && !hasPerm(s, startNode, 'r')) {
    return err(`find: '${startArg}': 权限不够`);
  }
  let namePattern: string | undefined;
  let type: string | undefined;
  let mtime: { op: string; n: number } | undefined;
  let perm: number | undefined;
  let execCmd: string[] | undefined;
  while (i < args.length) {
    const a = args[i];
    if (a === '-name' || a === '-iname') {
      namePattern = args[++i];
      i++;
    } else if (a === '-type') {
      type = args[++i];
      i++;
      if (type !== 'f' && type !== 'd') {
        return err(`find: 无效的 -type 参数 '${type ?? ''}'（有效值：f 普通文件、d 目录）`);
      }
    } else if (a === '-mtime') {
      const v = args[++i] ?? '';
      i++;
      if (v.startsWith('+')) mtime = { op: '+', n: parseInt(v.slice(1), 10) };
      else if (v.startsWith('-')) mtime = { op: '-', n: parseInt(v.slice(1), 10) };
      else mtime = { op: '=', n: parseInt(v, 10) };
    } else if (a === '-perm') {
      const v = args[++i] ?? '';
      i++;
      const parsed = parseInt(v, 8);
      if (Number.isFinite(parsed)) perm = parsed;
    } else if (a === '-exec') {
      i++;
      const cmd: string[] = [];
      let closed = false;
      while (i < args.length) {
        if (args[i] === ';' || args[i] === '+') {
          closed = true;
          break;
        }
        cmd.push(args[i]);
        i++;
      }
      if (!closed) return err('find: -exec 缺少结束符（命令末尾应写 \\; 或 + ）');
      i++; // skip ';'
      if (cmd.length === 0) return err('find: -exec 缺少要执行的命令');
      execCmd = cmd;
    } else {
      i++;
    }
  }
  const nameRe = namePattern !== undefined ? globToRegExp(namePattern) : null;
  const items = walk(s, startAbs, true);
  const out: string[] = [];
  for (const item of items) {
    const base = basename(item.path);
    const isSelf = item.rel === '';
    const testName = isSelf ? basename(startAbs) : base;
    if (nameRe && !nameRe.test(testName)) continue;
    if (type === 'f' && item.node.type !== 'file') continue;
    if (type === 'd' && item.node.type !== 'dir') continue;
    if (mtime) {
      const age = item.node.mtimeDays;
      if (mtime.op === '+' && !(age > mtime.n)) continue;
      if (mtime.op === '-' && !(age < mtime.n)) continue;
      if (mtime.op === '=' && !(age === mtime.n)) continue;
    }
    if (perm !== undefined) {
      if ((item.node.mode & 0o777) !== (perm & 0o777)) continue;
    }
    let display: string;
    if (isSelf) display = startArg === '.' ? '.' : startArg.replace(/\/+$/, '');
    else if (startArg === '.') display = `./${item.rel}`;
    else if (startArg === '/') display = `/${item.rel}`;
    else display = `${startArg.replace(/\/+$/, '')}/${item.rel}`;
    if (execCmd) {
      const substituted = execCmd.map((t) => (t === '{}' ? display : t));
      const res = run ? run(substituted) : { out: '', ok: true };
      if (res.out) out.push(res.out);
    } else {
      out.push(display);
    }
  }
  return { out: out.join('\n'), ok: true };
};

/* ---------------- tar ---------------- */

interface TarFlags {
  create: boolean;
  extract: boolean;
  list: boolean;
  verbose: boolean;
  file?: string;
  chdir?: string;
  operands: string[];
}

function parseTarArgs(args: string[]): TarFlags | null {
  const flags: TarFlags = { create: false, extract: false, list: false, verbose: false, operands: [] };
  let modeStr = '';
  let idx = 0;
  if (
    args[0] &&
    !args[0].startsWith('-') &&
    /^[a-zA-Z]+$/.test(args[0]) &&
    /[cxt]/.test(args[0]) &&
    /[fvz]/.test(args[0])
  ) {
    modeStr += args[0];
    idx = 1;
  }
  let archiveSet = false;
  for (; idx < args.length; idx++) {
    const a = args[idx];
    if (a === '-C') {
      flags.chdir = args[++idx];
      continue;
    }
    if (a.startsWith('-C') && a.length > 2) {
      flags.chdir = a.slice(2);
      continue;
    }
    if (a.startsWith('-') && /^-[a-zA-Z]+$/.test(a)) {
      modeStr += a.slice(1);
      continue;
    }
    if (!archiveSet && modeStr.includes('f')) {
      flags.file = a;
      archiveSet = true;
      continue;
    }
    flags.operands.push(a);
  }
  flags.create = modeStr.includes('c');
  flags.extract = modeStr.includes('x');
  flags.list = modeStr.includes('t');
  flags.verbose = modeStr.includes('v');
  const known = flags.create || flags.extract || flags.list;
  if (!known || !flags.file) return null;
  return flags;
}

export const tarCmd: CmdFunc = ({ s, args }) => {
  const parsed = parseTarArgs(args);
  if (!parsed) return err('tar: 选项无效或缺少包文件名（用法示例：tar -czvf home.tar.gz /home）');
  const archiveAbs = resolvePath(s, parsed.file!);
  if (parsed.create) {
    if (parsed.operands.length === 0) return err('tar: 拒绝创建一个空归档');
    const entries: ArchiveEntry[] = [];
    const addNode = (abs: string, rel: string) => {
      const node = getNode(s, abs);
      if (!node) return false;
      entries.push({
        path: rel,
        type: node.type,
        mode: node.mode,
        owner: node.owner,
        group: node.group,
        content: node.type === 'file' ? getFileContent(s, abs, node) : '',
        size: node.type === 'file' ? node.size : 0,
      });
      if (node.type === 'dir') {
        for (const [name, child] of Object.entries(node.children)) {
          addNode(joinPath(abs, name), `${rel}/${name}`);
        }
      }
      return true;
    };
    for (const op of parsed.operands) {
      const abs = resolvePath(s, op);
      const rel = basename(abs);
      if (!addNode(abs, rel)) return err(`tar: ${op}: 无法 stat: 没有那个文件或目录`);
    }
    const existing = getNode(s, archiveAbs);
    if (existing) {
      const mod = canModifyNode(existing);
      if (!mod.ok) return err(`tar: ${parsed.file}: ${mod.reason}`);
    }
    const totalSize = entries.reduce((acc, e) => acc + e.size, 0) + 512;
    const res = writeTextFile(s, archiveAbs, '', { size: totalSize });
    if (!res.ok) return err(`tar: ${parsed.file}: ${res.error}`);
    const node = getNode(s, archiveAbs);
    if (node && node.type === 'file') {
      node.archive = entries;
      node.size = totalSize;
    }
    if (parsed.verbose) return { out: entries.map((e) => e.path).join('\n') };
    return { ok: true };
  }
  const node = getNode(s, archiveAbs);
  if (!node || node.type !== 'file') return err(`tar: ${parsed.file}: 无法 open: 没有那个文件或目录`);
  if (!node.archive) return err(`tar: ${parsed.file}: 不是 tar 归档文件`);
  if (parsed.list) {
    return { out: node.archive.map((e) => e.path).join('\n') };
  }
  // extract
  const baseDir = parsed.chdir ? resolvePath(s, parsed.chdir) : s.cwd;
  const baseNode = getDir(s, baseDir);
  if (!baseNode) return err(`tar: ${parsed.chdir}: 无法 chdir: 没有那个文件或目录`);
  const extracted: string[] = [];
  for (const e of node.archive) {
    const parts = e.path.split('/').filter(Boolean);
    let curAbs = baseDir;
    for (let k = 0; k < parts.length - 1; k++) {
      const nextAbs = joinPath(curAbs, parts[k]);
      let d = getDir(s, nextAbs);
      if (!d) {
        const par = getDir(s, curAbs);
        if (!par) break;
        d = makeDir(s.currentUser, currentGroup(s), 0o755);
        par.children[parts[k]] = d;
      }
      curAbs = nextAbs;
    }
    const targetAbs = joinPath(curAbs, parts[parts.length - 1]);
    const par = getDir(s, curAbs);
    if (!par) continue;
    if (e.type === 'dir') {
      if (!getDir(s, targetAbs)) par.children[parts[parts.length - 1]] = makeDir(e.owner, e.group, e.mode);
    } else {
      const fnode: FileNode = {
        type: 'file',
        mode: e.mode,
        owner: isRoot(s) ? e.owner : s.currentUser,
        group: isRoot(s) ? e.group : currentGroup(s),
        mtimeDays: 0,
        attrs: {},
        acl: { users: {}, groups: {} },
        selinux: true,
        content: e.content,
        size: e.size,
      };
      par.children[parts[parts.length - 1]] = fnode;
    }
    extracted.push(e.path);
  }
  if (parsed.verbose) return { out: extracted.join('\n') };
  return { ok: true };
};

/* ---------------- dd ---------------- */

export const ddCmd: CmdFunc = ({ s, args }) => {
  const kv: Record<string, string> = {};
  for (const a of args) {
    const i = a.indexOf('=');
    if (i > 0) kv[a.slice(0, i)] = a.slice(i + 1);
  }
  const ifDev = kv.if;
  const ofPath = kv.of;
  if (!ifDev || !ofPath) return err('dd: 缺少 if= 或 of= 参数');
  const bs = kv.bs ? parseBytes(kv.bs) : 512;
  const count = kv.count ? parseInt(kv.count, 10) : 1;
  if (!bs || !Number.isFinite(count) || count < 0) return err('dd: 无效的块大小或块数');
  const total = bs * count;
  const ofAbs = resolvePath(s, ofPath);
  if (ofAbs.startsWith('/dev/')) return err(`dd: 无法打开 '${ofPath}': 设备写入在当前模拟器中不支持`);
  const parent = getDir(s, dirname(ofAbs));
  if (!parent) return err(`dd: 无法打开 '${ofPath}': 没有那个文件或目录`);
  if (parent.attrs.i) return err(`dd: 无法打开 '${ofPath}': 不允许的操作`);
  const existing = getNode(s, ofAbs);
  if (existing) {
    if (existing.type === 'dir') return err(`dd: 无法打开 '${ofPath}': 是一个目录`);
    const mod = canModifyNode(existing);
    if (!mod.ok) return err(`dd: 无法打开 '${ofPath}': ${mod.reason}`);
    if (!isRoot(s) && !hasPerm(s, existing, 'w')) return err(`dd: 无法打开 '${ofPath}': 权限不够`);
  } else if (!isRoot(s) && (!hasPerm(s, parent, 'w') || !hasPerm(s, parent, 'x'))) {
    return err(`dd: 无法打开 '${ofPath}': 权限不够`);
  }
  let allowed = total;
  let errorLine: string | undefined;
  let warning: string | undefined;
  if (!isRoot(s) && ofAbs.startsWith('/home/')) {
    const q = checkQuotaWrite(s, s.currentUser, total, existing ? 0 : 1);
    if (q.hardBlocked) {
      allowed = Math.max(0, Math.min(total, q.allowedBytes));
      errorLine = `dd: 写入'${ofPath}' 出错: ${q.error}`;
    }
    warning = q.warning;
  }
  // 判断输入设备
  let content = '';
  if (ifDev === '/dev/zero') content = '';
  else if (ifDev === '/dev/urandom') content = 'urandom-data';
  else {
    const inAbs = resolvePath(s, ifDev);
    const r = readTarget(s, inAbs);
    if (!r.ok) return err(`dd: 无法打开 '${ifDev}': ${r.error}`);
    content = r.text;
  }
  const partial = allowed < total;
  if (allowed > 0 || !existing) {
    const res = writeTextFile(s, ofAbs, partial ? '' : content, { size: allowed });
    if (!res.ok) return err(`dd: 无法写入 '${ofPath}': ${res.error}`);
  } else if (allowed === 0 && allowed < total) {
    // 一个字节都不能写
  }
  const writtenCount = partial ? Math.floor(allowed / bs) : count;
  const lines: string[] = [];
  if (errorLine) lines.push(errorLine);
  if (warning) lines.push(warning);
  lines.push(`记录了${partial ? writtenCount : count}+0 的读入`);
  lines.push(`记录了${partial ? writtenCount : count}+0 的写出`);
  lines.push(`${allowed} bytes (${humanBytes(allowed)}) copied`);
  return { out: lines.join('\n'), ok: !errorLine };
};

/* ---------------- wc ---------------- */

export const wcCmd: CmdFunc = ({ s, args, stdin }) => {
  const linesOnly = args.includes('-l');
  const files = args.filter((a) => !a.startsWith('-'));
  const targets: { name: string; text: string }[] = [];
  if (files.length === 0) targets.push({ name: '', text: stdin });
  else {
    for (const f of files) {
      const r = readTarget(s, resolvePath(s, f));
      if (!r.ok) return err(`wc: ${f}: ${r.error}`);
      targets.push({ name: f, text: r.text });
    }
  }
  const out: string[] = [];
  for (const t of targets) {
    const lines = linesOf(t.text).length;
    const words = t.text.trim() ? t.text.trim().split(/\s+/).length : 0;
    const bytes = t.text.length;
    out.push(linesOnly ? `${lines} ${t.name}`.trim() : `${lines} ${words} ${bytes} ${t.name}`.trim());
  }
  return { out: out.join('\n') };
};

export const fsCommands: Record<string, CmdFunc> = {
  pwd: pwdCmd,
  cd: cdCmd,
  ls: lsCmd,
  mkdir: mkdirCmd,
  rmdir: rmdirCmd,
  touch: touchCmd,
  cp: cpCmd,
  mv: mvCmd,
  rm: rmCmd,
  echo: echoCmd,
  cat: catCmd,
  head: headCmd,
  tail: tailCmd,
  more: moreCmd,
  less: lessCmd,
  grep: grepCmd,
  find: findCmd,
  tar: tarCmd,
  dd: ddCmd,
  wc: wcCmd,
};

// 保留类型引用占位
void (null as unknown as DirNode);

