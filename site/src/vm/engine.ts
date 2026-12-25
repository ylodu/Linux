import type {
  CmdCtx,
  CmdFunc,
  CmdResult,
  InteractiveEdquota,
  InteractiveFdisk,
  InteractiveLvRemove,
  InteractivePager,
  InteractivePasswd,
  InteractiveState,
} from './ctx';
import type { CommandLogEntry, Partition, VmState } from './types';
import { fsCommands } from './commands/fs';
import { permCommands } from './commands/perm';
import { userCommands } from './commands/user';
import { diskCommands, fdiskListText } from './commands/disk';
import { doLvRemove, storageCommands } from './commands/storage';
import { sysCommands } from './commands/sys';
import { getHome, resolvePath, getNode, dirname } from './vfs';
import { getFileContent } from './content';
import { humanMB, parseSizeMB, daysSinceEpoch } from './util';
import { TYPE_NAMES } from './block';
import { writeTextFile } from './ops';
import { parseQuotaKB } from './quota';
import { rebootSystem } from './reboot';

const COMMANDS: Record<string, CmdFunc> = {
  ...fsCommands,
  ...permCommands,
  ...userCommands,
  ...diskCommands,
  ...storageCommands,
  ...sysCommands,
};

/* =====================================================================
 *  词法分析与解析
 * ===================================================================== */

export interface Token {
  type: 'word' | 'op';
  value: string;
}

export function tokenize(line: string): Token[] {
  const tokens: Token[] = [];
  let cur = '';
  let hasCur = false;
  let quote: '"' | "'" | null = null;
  const pushWord = () => {
    if (hasCur) {
      tokens.push({ type: 'word', value: cur });
      cur = '';
      hasCur = false;
    }
  };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === '\\' && i + 1 < line.length) {
      cur += line[i + 1];
      hasCur = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasCur = true;
      continue;
    }
    if (/\s/.test(ch)) {
      pushWord();
      continue;
    }
    if (ch === '|' || ch === ';' || ch === '&' || ch === '>') {
      pushWord();
      if (ch === '>' && line[i + 1] === '>') {
        tokens.push({ type: 'op', value: '>>' });
        i++;
      } else {
        tokens.push({ type: 'op', value: ch });
      }
      continue;
    }
    cur += ch;
    hasCur = true;
  }
  pushWord();
  return tokens;
}

export interface Stage {
  argv: string[];
  redirect?: { type: '>' | '>>'; target: string };
}

export interface Pipeline {
  stages: Stage[];
  background: boolean;
}

export function parseLine(tokens: Token[]): Pipeline[] {
  const pipelines: Pipeline[] = [];
  let stages: Stage[] = [];
  let argv: string[] = [];
  let redirect: Stage['redirect'];
  const endStage = () => {
    if (argv.length > 0 || redirect) {
      stages.push({ argv, redirect });
    }
    argv = [];
    redirect = undefined;
  };
  const endPipeline = (background: boolean) => {
    endStage();
    if (stages.length > 0) pipelines.push({ stages, background });
    stages = [];
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'word') {
      argv.push(t.value);
      continue;
    }
    if (t.value === '|') {
      endStage();
    } else if (t.value === ';') {
      endPipeline(false);
    } else if (t.value === '&') {
      endPipeline(true);
    } else if (t.value === '>' || t.value === '>>') {
      const next = tokens[i + 1];
      if (next && next.type === 'word') {
        redirect = { type: t.value, target: next.value };
        i++;
      }
    }
  }
  endPipeline(false);
  return pipelines;
}

interface RunOutcome {
  out: string;
  ok: boolean;
  clear?: boolean;
  refresh?: boolean;
  vim?: { path: string; content: string };
  logs: CommandLogEntry[];
}

function expandAliases(s: VmState, argv: string[]): string[] {
  let result = argv.slice();
  for (let depth = 0; depth < 5; depth++) {
    const alias = s.aliases[result[0]];
    if (!alias) break;
    const aliasTokens = tokenize(alias).filter((t) => t.type === 'word').map((t) => t.value);
    if (aliasTokens.length === 0) break;
    result = [...aliasTokens, ...result.slice(1)];
  }
  return result;
}

function runStage(
  s: VmState,
  stage: Stage,
  stdin: string,
  fullRaw: string,
  logs: CommandLogEntry[],
  openInteractive?: (st: InteractiveState) => void,
): RunOutcome {
  const argv = expandAliases(s, stage.argv);
  if (argv.length === 0) return { out: '', ok: true, logs };
  const cwdBefore = s.cwd;
  const userBefore = s.currentUser;
  const name = argv[0];
  const args = argv.slice(1);
  const fn = COMMANDS[name];
  let res: CmdResult;
  const ctx: CmdCtx = {
    s,
    name,
    args,
    stdin,
    raw: fullRaw,
    openInteractive,
    run: (subArgv, subStdin) => runArgvInternal(s, subArgv, subStdin ?? ''),
    runLine: (line, subStdin) => runLineInternal(s, line, subStdin ?? ''),
  };
  if (!fn) {
    res = { out: `bash: ${name}: 未找到命令`, ok: false };
  } else {
    try {
      res = fn(ctx);
    } catch (e) {
      res = { out: `${name}: 内部错误：${e instanceof Error ? e.message : String(e)}`, ok: false };
    }
  }
  let out = res.out ?? '';
  const ok = res.ok !== false;
  logs.push({ raw: fullRaw, argv, ok, cwd: cwdBefore, user: userBefore });
  if (stage.redirect && !res.vim) {
    const abs = resolvePath(s, stage.redirect.target);
    const content = out ? out + (out.endsWith('\n') ? '' : '\n') : '';
    const wr = writeTextFile(s, abs, content, { append: stage.redirect.type === '>>' });
    if (!wr.ok) {
      return { out: `${name}: ${wr.error}`, ok: false, logs };
    }
    out = wr.warning ? wr.warning : '';
  }
  return { out, ok, clear: res.clear, refresh: res.refresh, vim: res.vim, logs };
}

function runArgvInternal(s: VmState, argv: string[], stdin: string): { out: string; ok: boolean } {
  const logs: CommandLogEntry[] = [];
  const r = runStage(s, { argv }, stdin, argv.join(' '), logs);
  return { out: r.out, ok: r.ok };
}

function runLineInternal(s: VmState, line: string, stdin: string): { out: string; ok: boolean } {
  const tokens = tokenize(line);
  const pipelines = parseLine(tokens);
  const outputs: string[] = [];
  let ok = true;
  let inStd = stdin;
  for (const p of pipelines) {
    for (let i = 0; i < p.stages.length; i++) {
      const isLast = i === p.stages.length - 1;
      const logs: CommandLogEntry[] = [];
      const r = runStage(s, p.stages[i], inStd, line, logs);
      if (!r.ok) ok = false;
      inStd = r.out;
      if (isLast && r.out) outputs.push(r.out);
    }
  }
  return { out: outputs.join('\n'), ok };
}

function runLine(
  s: VmState,
  fullRaw: string,
  openInteractive?: (st: InteractiveState) => void,
): RunOutcome & { pipelines: Pipeline[] } {
  const tokens = tokenize(fullRaw);
  const pipelines = parseLine(tokens);
  const outputs: string[] = [];
  const logs: CommandLogEntry[] = [];
  let ok = true;
  let clear = false;
  let refresh = false;
  for (const p of pipelines) {
    if (p.background) {
      const id = s.jobs.length + 1;
      const cmd = p.stages.map((st) => st.argv.join(' ')).join(' | ');
      s.jobs.push({ id, cmd });
      outputs.push(`[${id}] ${1500 + id}`);
      continue;
    }
    let stdin = '';
    for (let i = 0; i < p.stages.length; i++) {
      const isLast = i === p.stages.length - 1;
      const r = runStage(s, p.stages[i], stdin, fullRaw, logs, openInteractive);
      s.commandLog.push(...r.logs);
      if (!r.ok) ok = false;
      if (r.clear) clear = true;
      if (r.refresh) refresh = true;
      stdin = r.out;
      if (isLast && r.out) outputs.push(r.out);
    }
  }
  return { out: outputs.join('\n'), ok, clear, refresh, logs, pipelines };
}

/* =====================================================================
 *  交互式 fdisk
 * ===================================================================== */

function usedEndMB(st: InteractiveFdisk): number {
  if (st.pendingKind === 'logical') {
    const ext = st.draft.find((p) => p.kind === 'extended');
    let end = ext ? ext.startMB : 1;
    for (const p of st.draft) {
      if (p.kind === 'logical') end = Math.max(end, p.startMB + p.sizeMB);
    }
    return end;
  }
  let end = 1;
  for (const p of st.draft) {
    if (p.kind !== 'logical') end = Math.max(end, p.startMB + p.sizeMB);
  }
  return end;
}

function nextLogicalNumber(st: InteractiveFdisk): number {
  const logicals = st.draft.filter((p) => p.kind === 'logical').map((p) => p.number);
  return logicals.length ? Math.max(...logicals) + 1 : 5;
}

function maxPartNum(st: InteractiveFdisk): number {
  return st.draft.length ? Math.max(...st.draft.map((p) => p.number)) : 1;
}

function printDraft(diskPath: string, st: InteractiveFdisk, diskSizeMB: number, label: string): string {
  const lines: string[] = [];
  lines.push(`Disk ${diskPath}：${humanMB(diskSizeMB)}，${diskSizeMB * 1024 * 1024} 字节，${diskSizeMB * 2048} 个扇区`);
  lines.push(`磁盘标签类型：${label}`);
  if (st.draft.length === 0) {
    lines.push('设备不包含可识别的分区表。');
    return lines.join('\n');
  }
  lines.push('设备           启动       起点       末尾       扇区   大小 Id 类型');
  for (const p of st.draft.slice().sort((a, b) => a.number - b.number)) {
    const dev = st.diskName.startsWith('nvme') ? `/dev/${st.diskName}p${p.number}` : `/dev/${st.diskName}${p.number}`;
    const start = Math.round(p.startMB * 2048);
    const sectorsP = Math.round(p.sizeMB * 2048);
    const end = start + sectorsP - 1;
    lines.push(
      `${dev.padEnd(15)}${''.padEnd(6)}${String(start).padEnd(11)}${String(end).padEnd(11)}${String(sectorsP).padEnd(9)} ${humanMB(p.sizeMB).padEnd(5)}${p.typeId} ${TYPE_NAMES[p.typeId] ?? 'Linux'}`,
    );
  }
  return lines.join('\n');
}

const FDISK_TYPES_LIST = ` 0 空           24 NEC DOS        81 Minix / 旧 Linux 82 Linux swap / Solaris
83 Linux         8e Linux LVM      fd Linux raid autodetect
 ee GPT           ef EFI (FAT-12/16/32)`;

/* =====================================================================
 *  VmSession
 * ===================================================================== */

export interface ExecOutput {
  output: string;
  ok: boolean;
  clear?: boolean;
  refresh?: boolean;
  vim?: { path: string; content: string };
}

export interface VimState {
  path: string;
  content: string;
}

export class VmSession {
  state: VmState;
  interactive: InteractiveState | null = null;
  vim: VimState | null = null;

  constructor(state: VmState) {
    this.state = state;
  }

  getPrompt(): string {
    const s = this.state;
    if (!s.poweredOn) return '';
    if (this.interactive) return this.interactivePrompt(this.interactive);
    const home = getHome(s);
    let cwdDisp = s.cwd;
    if (s.cwd === home) cwdDisp = '~';
    else if (s.cwd.startsWith(home + '/')) cwdDisp = '~' + s.cwd.slice(home.length);
    const sym = s.currentUser === 'root' ? '#' : '$';
    return `[${s.currentUser}@${s.hostname} ${cwdDisp}]${sym} `;
  }

  private interactivePrompt(st: InteractiveState): string {
    const s = this.state;
    if (st.kind === 'fdisk') {
      const disk = s.disks[st.diskName];
      const maxSec = disk ? disk.sizeMB * 2048 : 0;
      switch (st.step) {
        case 'menu':
          return '命令(输入 m 获取帮助)：';
        case 'n-type':
          return '选择 (默认 p)：';
        case 'n-partnum': {
          const used = new Set(st.draft.map((p) => p.number));
          let def = 1;
          for (let i = 1; i <= 4; i++) {
            if (!used.has(i)) {
              def = i;
              break;
            }
          }
          return `分区号 (1-4, 默认 ${def})：`;
        }
        case 'n-start': {
          const start = Math.round(usedEndMB(st) * 2048);
          return `第一个扇区 (${start}-${maxSec - 1}, 默认 ${start})：`;
        }
        case 'n-end': {
          const start = Math.round((st.pendingStartMB ?? 1) * 2048);
          return `上个扇区，+sectors 或 +size{K,M,G,T,P} (${start}-${maxSec - 1}, 默认 ${maxSec - 1})：`;
        }
        case 'd-partnum':
          return `分区号 (1-${maxPartNum(st)}, 默认 ${maxPartNum(st)})：`;
        case 't-partnum':
          return `分区号 (1-${maxPartNum(st)}, 默认 ${maxPartNum(st)})：`;
        case 't-hex':
          return 'Hex 代码(输入 L 列出所有代码)：';
        default:
          return '';
      }
    }
    if (st.kind === 'passwd') return st.step === 'new' ? '新的 密码：' : '重新输入新的 密码：';
    if (st.kind === 'pager') {
      return st.lessMode
        ? '--More--（回车下一行 / 空格下一页 / b 上一页 / q 退出）'
        : '--More--（回车下一行 / 空格下一页 / q 退出）';
    }
    if (st.kind === 'lvremove') {
      return `Do you really want to remove active logical volume ${st.lv}? [y/n]: `;
    }
    if (st.kind === 'edquota') {
      const s = this.state;
      const cur = this.edquotaCurrent(st);
      if (st.mode === 'grace') {
        return st.step === 0
          ? `Block grace period（天，当前 ${s.quotas.graceDays.block}，回车保持不变）：`
          : `Inode grace period（天，当前 ${s.quotas.graceDays.inode}，回车保持不变）：`;
      }
      const labels = ['blocks soft', 'blocks hard', 'inodes soft', 'inodes hard'];
      return `${labels[st.step]}（当前 ${cur[st.step]}，回车保持不变）：`;
    }
    return '';
  }

  private edquotaCurrent(st: InteractiveEdquota): number[] {
    const s = this.state;
    const lim =
      st.mode === 'group'
        ? s.quotas.groupQuotas[st.target] ?? { bsoftKB: 0, bhardKB: 0, isoft: 0, ihard: 0 }
        : st.mode === 'user'
          ? s.quotas.userQuotas[st.target] ?? { bsoftKB: 0, bhardKB: 0, isoft: 0, ihard: 0 }
          : { bsoftKB: s.quotas.graceDays.block, bhardKB: s.quotas.graceDays.inode, isoft: 0, ihard: 0 };
    return [lim.bsoftKB, lim.bhardKB, lim.isoft, lim.ihard];
  }

  reset(newState: VmState): void {
    this.state = newState;
    this.interactive = null;
    this.vim = null;
  }

  cancelInteractive(): void {
    this.interactive = null;
  }

  boot(): ExecOutput {
    const out = rebootSystem(this.state);
    this.interactive = null;
    this.vim = null;
    return { output: out, ok: true, refresh: true };
  }

  saveVim(content: string): string {
    if (!this.vim) return '';
    const p = this.vim.path;
    const res = writeTextFile(this.state, p, content, {});
    this.vim = null;
    if (!res.ok) return `E212: 无法打开并写入文件：${res.error}`;
    return `"${p}" ${content.split('\n').length}L, ${content.length}B 已写入`;
  }

  discardVim(): void {
    this.vim = null;
  }

  execute(raw: string): ExecOutput {
    const s = this.state;
    if (!s.poweredOn) {
      return { output: '系统已关机。请点击“重新开机”。', ok: false };
    }
    if (this.vim) {
      return { output: '', ok: true };
    }
    if (this.interactive) {
      const res = this.handleInteractive(raw);
      return { output: res.out, ok: res.ok };
    }
    const line = raw;
    const trimmed = line.trim();
    if (!trimmed) return { output: '', ok: true };
    s.history.push(trimmed);

    // vim 特殊处理（仅顶层简单调用）
    const vimMatch = /^vim\s+(.+?)\s*$/.exec(trimmed);
    if (vimMatch) {
      const fileArg = vimMatch[1].replace(/^["']|["']$/g, '');
      const abs = resolvePath(s, fileArg);
      const node = getNode(s, abs);
      if (node && node.type === 'dir') {
        s.commandLog.push({ raw: trimmed, argv: ['vim', fileArg], ok: false });
        return { output: `E502: "${fileArg}" 是一个目录`, ok: false };
      }
      if (node && node.type === 'file' && node.attrs.i) {
        s.commandLog.push({ raw: trimmed, argv: ['vim', fileArg], ok: false });
        return { output: `E212: 无法打开并写入文件：不允许的操作`, ok: false };
      }
      const content = node && node.type === 'file' ? getFileContent(s, abs, node) : '';
      this.vim = { path: abs, content };
      s.commandLog.push({ raw: trimmed, argv: ['vim', fileArg], ok: true });
      return { output: '', ok: true, vim: this.vim };
    }

    const r = runLine(s, trimmed, (st) => {
      this.interactive = st;
    });
    return { output: r.out, ok: r.ok, clear: r.clear, refresh: r.refresh };
  }

  private handleInteractive(raw: string): { out: string; ok: boolean } {
    const st = this.interactive!;
    if (st.kind === 'fdisk') return this.handleFdisk(st, raw);
    if (st.kind === 'passwd') return this.handlePasswd(st, raw);
    if (st.kind === 'pager') return this.handlePager(st, raw);
    if (st.kind === 'edquota') return this.handleEdquota(st, raw);
    if (st.kind === 'lvremove') return this.handleLvremove(st, raw);
    this.interactive = null;
    return { out: '', ok: true };
  }

  private handlePasswd(st: InteractivePasswd, raw: string): { out: string; ok: boolean } {
    const s = this.state;
    const rec = s.users[st.user];
    if (!rec) {
      this.interactive = null;
      return { out: `passwd: 未知的用户名 '${st.user}'`, ok: false };
    }
    const value = raw.replace(/\r$/, '');
    if (st.step === 'new') {
      if (!value) return { out: '密码为空，请重新输入。', ok: false };
      st.first = value;
      st.step = 'confirm';
      return { out: '', ok: true };
    }
    if (value !== st.first) {
      st.step = 'new';
      st.first = undefined;
      return { out: '抱歉，密码不匹配。请重新输入。', ok: false };
    }
    rec.passwordSet = true;
    rec.locked = false;
    rec.lastChangeDays = daysSinceEpoch();
    this.interactive = null;
    return { out: 'passwd：所有的身份验证令牌已经成功更新。', ok: true };
  }

  private handlePager(st: InteractivePager, raw: string): { out: string; ok: boolean } {
    const key = raw.replace(/\r$/, '');
    const page = 20;
    if (key === 'q' || key === 'Q') {
      this.interactive = null;
      return { out: '', ok: true };
    }
    if (key === 'b' || key === 'B') {
      if (!st.lessMode) return { out: 'more 只能向下翻页，按 q 退出。', ok: true };
      const start = Math.max(0, st.pos - page * 2);
      const end = Math.min(st.lines.length, start + page);
      st.pos = end;
      return { out: st.lines.slice(start, end).join('\n'), ok: true };
    }
    const step = key === ' ' ? page : 1;
    const end = Math.min(st.lines.length, st.pos + step);
    const out = st.lines.slice(st.pos, end).join('\n');
    st.pos = end;
    if (st.pos >= st.lines.length) this.interactive = null;
    return { out, ok: true };
  }

  private handleEdquota(st: InteractiveEdquota, raw: string): { out: string; ok: boolean } {
    const s = this.state;
    const cur = this.edquotaCurrent(st);
    const text = raw.trim();
    if (st.mode === 'grace') {
      if (st.step === 0) {
        let v = cur[0];
        if (text !== '') {
          const parsed = parseInt(text.replace(/days?/i, ''), 10);
          if (!Number.isFinite(parsed) || parsed < 0) return { out: '无效的天数，请重新输入。', ok: false };
          v = parsed;
        }
        st.values[0] = v;
        st.step = 1;
        return { out: '', ok: true };
      }
      let v = cur[1];
      if (text !== '') {
        const parsed = parseInt(text.replace(/days?/i, ''), 10);
        if (!Number.isFinite(parsed) || parsed < 0) return { out: '无效的天数，请重新输入。', ok: false };
        v = parsed;
      }
      s.quotas.graceDays.block = st.values[0] ?? cur[0];
      s.quotas.graceDays.inode = v;
      this.interactive = null;
      return { out: `edquota：宽限期已设为 block=${s.quotas.graceDays.block}days, inode=${s.quotas.graceDays.inode}days`, ok: true };
    }
    // user / group: blocks soft, blocks hard, inodes soft, inodes hard
    let v = cur[st.step];
    if (text !== '') {
      if (st.step <= 1) {
        const parsed = parseQuotaKB(text);
        if (parsed === null || parsed < 0) return { out: '无效的数值，请重新输入（单位为 KB，可带 k/m/g 后缀）。', ok: false };
        v = parsed;
      } else {
        const parsed = parseInt(text, 10);
        if (!Number.isFinite(parsed) || parsed < 0) return { out: '无效的数值，请重新输入。', ok: false };
        v = parsed;
      }
    }
    st.values[st.step] = v;
    st.step++;
    if (st.step < 4) return { out: '', ok: true };
    const lim = { bsoftKB: st.values[0] ?? 0, bhardKB: st.values[1] ?? 0, isoft: st.values[2] ?? 0, ihard: st.values[3] ?? 0 };
    if (st.mode === 'group') s.quotas.groupQuotas[st.target] = lim;
    else s.quotas.userQuotas[st.target] = lim;
    this.interactive = null;
    return { out: `edquota：已更新 ${st.mode === 'group' ? '组' : '用户'} ${st.target} 的配额（blocks soft=${lim.bsoftKB}, hard=${lim.bhardKB}）`, ok: true };
  }

  private handleLvremove(st: InteractiveLvRemove, raw: string): { out: string; ok: boolean } {
    const a = raw.trim().toLowerCase();
    if (a === 'y' || a === 'yes') {
      const msg = doLvRemove(this.state, st.vg, st.lv);
      this.interactive = null;
      const ok = !msg.includes('in use');
      return { out: msg.trim(), ok };
    }
    if (a === 'n' || a === 'no' || a === '') {
      this.interactive = null;
      return { out: '已取消。', ok: true };
    }
    return { out: '请输入 y 或 n。', ok: false };
  }

  private handleFdisk(st: InteractiveFdisk, raw: string): { out: string; ok: boolean } {
    const s = this.state;
    const disk = s.disks[st.diskName];
    if (!disk) {
      this.interactive = null;
      return { out: 'fdisk: 设备不存在', ok: false };
    }
    const input = raw.trim();
    const maxSector = disk.sizeMB * 2048;

    const finishWithMenu = (): InteractiveFdisk => {
      st.step = 'menu';
      return st;
    };

    if (st.step === 'menu') {
      const cmd = input.toLowerCase();
      if (cmd === 'p') {
        return { out: printDraft(disk.path, st, disk.sizeMB, disk.label), ok: true };
      }
      if (cmd === 'm') {
        return {
          out: '帮助：\n  p  打印分区表\n  n  添加新分区\n  d  删除分区\n  t  更改分区类型\n  l  列出已知分区类型\n  w  写入分区表并退出\n  q  不退出，放弃更改',
          ok: true,
        };
      }
      if (cmd === 'l') return { out: FDISK_TYPES_LIST, ok: true };
      if (cmd === 'q') {
        this.interactive = null;
        return { out: '已放弃更改。', ok: true };
      }
      if (cmd === 'w') {
        disk.partitions = JSON.parse(JSON.stringify(st.draft)) as Partition[];
        this.interactive = null;
        return { out: `分区表已更改并写入 ${disk.path}。\n正在同步磁盘。\n\n${fdiskListText(s).split('\n').filter((l) => l.includes(disk.name)).slice(0, 12).join('\n')}`, ok: true };
      }
      if (cmd === 'n') {
        const primaries = st.draft.filter((p) => p.kind === 'primary').length;
        const hasExt = st.draft.some((p) => p.kind === 'extended');
        if (!hasExt) {
          if (primaries >= 4) {
            return { out: '所有主分区都在使用中。如果还想创建更多分区，请先删除一个分区并替换为扩展分区。', ok: true };
          }
          st.step = 'n-type';
          return {
            out: `分区类型\n   p   主分区 (${primaries}个主分区，0个扩展分区，${4 - primaries}空闲)\n   e   扩展分区 (逻辑分区容器)`,
            ok: true,
          };
        }
        const slots = 4 - primaries - 1;
        if (slots > 0) {
          st.step = 'n-type';
          return {
            out: `分区类型\n   p   主分区 (${primaries}个主分区，1个扩展分区，${slots}空闲)\n   l   逻辑分区 (编号从 5 开始)`,
            ok: true,
          };
        }
        // 只能建逻辑分区
        st.pendingKind = 'logical';
        st.pendingNumber = nextLogicalNumber(st);
        st.step = 'n-start';
        return { out: `所有主分区都在使用中。\n添加逻辑分区 ${st.pendingNumber}`, ok: true };
      }
      if (cmd === 'd') {
        if (st.draft.length === 0) return { out: '没有分区可删除。', ok: true };
        st.step = 'd-partnum';
        return { out: '', ok: true };
      }
      if (cmd === 't') {
        if (st.draft.length === 0) return { out: '尚未创建分区。', ok: true };
        st.step = 't-partnum';
        return { out: '', ok: true };
      }
      if (cmd === '') return { out: '', ok: true };
      return { out: '未知命令：输入 m 获取帮助。', ok: true };
    }

    if (st.step === 'n-type') {
      let kind: 'primary' | 'extended' | 'logical';
      const hasExt = st.draft.some((p) => p.kind === 'extended');
      const c = input === '' ? 'p' : input.toLowerCase();
      if (c === 'p') kind = 'primary';
      else if (c === 'e') {
        if (hasExt) return { out: '只能创建一个扩展分区。', ok: false };
        kind = 'extended';
      } else if (c === 'l') {
        if (!hasExt) return { out: '尚未创建扩展分区，无法创建逻辑分区。', ok: false };
        kind = 'logical';
      } else {
        return { out: '无效的选择，请输入 p、e 或 l。', ok: false };
      }
      st.pendingKind = kind;
      if (kind === 'logical') {
        st.pendingNumber = nextLogicalNumber(st);
        st.step = 'n-start';
        return { out: `添加逻辑分区 ${st.pendingNumber}`, ok: true };
      }
      st.step = 'n-partnum';
      return { out: '', ok: true };
    }

    if (st.step === 'n-partnum') {
      const used = new Set(st.draft.map((p) => p.number));
      let def = 1;
      for (let i = 1; i <= 4; i++) {
        if (!used.has(i)) {
          def = i;
          break;
        }
      }
      const n = input === '' ? def : parseInt(input, 10);
      if (!Number.isFinite(n) || n < 1 || n > 4 || used.has(n)) {
        return { out: `无效的分区号，请输入 1-4 之间的空闲编号。`, ok: false };
      }
      st.pendingNumber = n;
      st.step = 'n-start';
      return { out: '', ok: true };
    }

    if (st.step === 'n-start') {
      const defStartSector = Math.round(usedEndMB(st) * 2048);
      let sect = defStartSector;
      if (input !== '') {
        const parsed = parseInt(input, 10);
        if (!Number.isFinite(parsed) || parsed < defStartSector || parsed >= maxSector) {
          return { out: `无效的扇区，请输入 ${defStartSector}-${maxSector - 1} 之间的值。`, ok: false };
        }
        sect = parsed;
      }
      st.pendingStartMB = Math.round((sect / 2048) * 100) / 100;
      st.step = 'n-end';
      return { out: '', ok: true };
    }

    if (st.step === 'n-end') {
      const startMB = st.pendingStartMB ?? 1;
      let sizeMB: number | null = null;
      if (input === '') {
        sizeMB = disk.sizeMB - startMB;
      } else if (input.startsWith('+')) {
        sizeMB = parseSizeMB(input);
      } else {
        const endSect = parseInt(input, 10);
        if (Number.isFinite(endSect) && endSect > startMB * 2048) {
          sizeMB = Math.round((endSect / 2048 - startMB) * 100) / 100;
        }
      }
      if (sizeMB === null || !Number.isFinite(sizeMB) || sizeMB <= 0) {
        return { out: '无效的分区大小（示例：+500M 或 +2G）。', ok: false };
      }
      const kind = st.pendingKind ?? 'primary';
      if (startMB + sizeMB > disk.sizeMB + 0.01) {
        if (startMB + sizeMB - disk.sizeMB <= 2) {
          sizeMB = disk.sizeMB - startMB;
        } else {
          return { out: `分区超出磁盘容量（剩余约 ${humanMB(disk.sizeMB - startMB)}）。`, ok: false };
        }
      }
      if (kind === 'logical') {
        const ext = st.draft.find((p) => p.kind === 'extended');
        if (ext) {
          const extEnd = ext.startMB + ext.sizeMB;
          if (startMB + sizeMB > extEnd + 0.01) {
            if (startMB + sizeMB - extEnd <= 2) sizeMB = extEnd - startMB;
            else return { out: `逻辑分区超出扩展分区范围（扩展分区末尾约 ${humanMB(extEnd)}）。`, ok: false };
          }
        }
      }
      const num = st.pendingNumber ?? 1;
      const typeId = kind === 'extended' ? '5' : '83';
      const part: Partition = {
        number: num,
        startMB,
        sizeMB: Math.round(sizeMB),
        kind,
        typeId,
      };
      st.draft.push(part);
      finishWithMenu();
      const typeText = kind === 'extended' ? '扩展' : 'Linux';
      return { out: `创建了一个新分区 ${num}，类型为“${typeText}”，大小为 ${humanMB(part.sizeMB)}。`, ok: true };
    }

    if (st.step === 'd-partnum') {
      const def = maxPartNum(st);
      const n = input === '' ? def : parseInt(input, 10);
      const idx = st.draft.findIndex((p) => p.number === n);
      if (idx === -1) return { out: `分区号无效（可选 1-${maxPartNum(st)}）。`, ok: false };
      const removed = st.draft[idx];
      st.draft.splice(idx, 1);
      if (removed.kind === 'extended') {
        for (let i = st.draft.length - 1; i >= 0; i--) {
          if (st.draft[i].kind === 'logical') st.draft.splice(i, 1);
        }
      }
      finishWithMenu();
      return { out: `分区 ${n} 已删除。`, ok: true };
    }

    if (st.step === 't-partnum') {
      const def = maxPartNum(st);
      const n = input === '' ? def : parseInt(input, 10);
      if (!st.draft.some((p) => p.number === n)) return { out: `分区号无效（可选 1-${maxPartNum(st)}）。`, ok: false };
      st.pendingTarget = n;
      st.step = 't-hex';
      return { out: `已选择分区 ${n}`, ok: true };
    }

    if (st.step === 't-hex') {
      const code = input.toLowerCase();
      if (code === 'l' || code === '') return { out: FDISK_TYPES_LIST, ok: true };
      const part = st.draft.find((p) => p.number === st.pendingTarget);
      if (!part) {
        finishWithMenu();
        return { out: '未找到分区。', ok: false };
      }
      const oldName = TYPE_NAMES[part.typeId] ?? 'Linux';
      if (!TYPE_NAMES[code] && !/^[0-9a-f]{2}$/.test(code)) {
        return { out: '未知的分区类型代码（输入 l 列出所有代码）。', ok: false };
      }
      part.typeId = code;
      finishWithMenu();
      return { out: `已将分区“${oldName}”的类型更改为“${TYPE_NAMES[code] ?? 'Linux'}”。`, ok: true };
    }

    finishWithMenu();
    return { out: '', ok: true };
  }
}

/** 供测试与检查使用：执行一行并返回最终状态下的输出 */
export function runOneShot(state: VmState, line: string): { session: VmSession; out: ExecOutput } {
  const session = new VmSession(state);
  return { session, out: session.execute(line) };
}

/** 辅助：解析脚本/检查时可用的命令名集合 */
export function commandNames(): string[] {
  return Object.keys(COMMANDS).sort();
}

void getFileContent;
