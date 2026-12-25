import type { Partition, VmState } from './types';

export interface InteractiveFdisk {
  kind: 'fdisk';
  diskName: string;
  draft: Partition[];
  step:
    | 'menu'
    | 'n-type'
    | 'n-partnum'
    | 'n-start'
    | 'n-end'
    | 'd-partnum'
    | 't-partnum'
    | 't-hex';
  pendingKind?: 'primary' | 'extended' | 'logical';
  pendingNumber?: number;
  pendingStartMB?: number;
  pendingTarget?: number;
}

export interface InteractivePasswd {
  kind: 'passwd';
  user: string;
  step: 'new' | 'confirm';
  first?: string;
}

export interface InteractivePager {
  kind: 'pager';
  lines: string[];
  pos: number;
  lessMode: boolean;
  title: string;
}

export interface InteractiveEdquota {
  kind: 'edquota';
  mode: 'user' | 'group' | 'grace';
  target: string;
  step: number;
  values: number[];
}

export interface InteractiveLvRemove {
  kind: 'lvremove';
  device: string;
  vg: string;
  lv: string;
}

export type InteractiveState =
  | InteractiveFdisk
  | InteractivePasswd
  | InteractivePager
  | InteractiveEdquota
  | InteractiveLvRemove;

export interface CmdCtx {
  s: VmState;
  name: string;
  args: string[];
  stdin: string;
  raw: string;
  openInteractive?: (st: InteractiveState) => void;
  /** find -exec / sh 脚本内部复用：执行一条简单命令并返回输出 */
  run?: (argv: string[], stdin?: string) => { out: string; ok: boolean };
  /** sh 脚本内部复用：按一整行执行（含引号/管道） */
  runLine?: (line: string, stdin?: string) => { out: string; ok: boolean };
}

export interface CmdResult {
  out?: string;
  ok?: boolean;
  clear?: boolean;
  /** 重启/开机：终端清屏并只显示本次重启输出，刷新整个虚拟机运行状态 */
  refresh?: boolean;
  vim?: { path: string; content: string };
}

export type CmdFunc = (ctx: CmdCtx) => CmdResult;
