export type Source = 'ppt' | 'original';
export type ProjectId = 1 | 2 | 3 | 4 | 5;

/* ---------------- 虚拟文件系统 ---------------- */

export interface FsNodeBase {
  mode: number; // 权限位（含特殊位，如 0o2770）
  owner: string;
  group: string;
  mtimeDays: number; // 距“现在”的天数，0 = 刚刚修改
  mtimeLabel?: string; // 自定义显示（如 touch -d 后的日期）
  attrs: { i?: boolean; a?: boolean; S?: boolean };
  acl: { users: Record<string, string>; groups: Record<string, string> };
  selinux: boolean;
}

export interface DirNode extends FsNodeBase {
  type: 'dir';
  children: Record<string, FsNode>;
}

export interface ArchiveEntry {
  path: string; // 相对路径
  type: 'dir' | 'file';
  mode: number;
  owner: string;
  group: string;
  content: string;
  size: number;
}

export interface FileNode extends FsNodeBase {
  type: 'file';
  content: string;
  size: number;
  archive?: ArchiveEntry[]; // tar 归档内容
}

export type FsNode = DirNode | FileNode;

/* ---------------- 用户 / 组 ---------------- */

export interface UserRecord {
  name: string;
  uid: number;
  gid: number;
  comment: string;
  home: string;
  shell: string;
  passwordSet: boolean;
  locked: boolean;
  lastChangeDays: number;
  minDays: number;
  maxDays: number;
  warnDays: number;
  inactiveDays?: number;
  expireDate?: string;
}

export interface GroupRecord {
  name: string;
  gid: number;
  members: string[];
  admins: string[];
}

/* ---------------- 磁盘 / RAID / LVM / 配额 ---------------- */

export interface Partition {
  number: number;
  startMB: number;
  sizeMB: number;
  kind: 'primary' | 'extended' | 'logical';
  typeId: string; // 83 Linux / 82 swap / 8e LVM / fd RAID / ef EFI / 5 扩展
  fstype?: string; // xfs / ext4 / ext3 / vfat / swap
}

export interface Disk {
  name: string; // sdb / nvme0n2
  path: string; // /dev/sdb
  sizeMB: number;
  label: 'dos' | 'gpt';
  partitions: Partition[];
}

export interface MountEntry {
  device: string;
  mountPoint: string;
  fstype: string;
  options: string;
}

export interface RaidMember {
  device: string;
  state: 'active' | 'spare' | 'faulty' | 'removed';
}

export interface RaidArray {
  name: string; // /dev/md0
  level: number;
  raidDevices: number;
  spareDevices: number;
  members: RaidMember[];
  state: 'clean' | 'active' | 'stopped';
  fstype?: string;
  superblockCleared: string[];
}

export interface PvRecord {
  device: string;
  vg?: string;
  sizeMB: number;
}

export interface VgRecord {
  name: string;
  pvs: string[];
  sizeMB: number;
  peSizeMB: number;
}

export interface LvRecord {
  name: string;
  vg: string;
  sizeMB: number;
  fstype?: string;
}

export interface QuotaLimit {
  bsoftKB: number;
  bhardKB: number;
  isoft: number;
  ihard: number;
}

export interface QuotaState {
  enabled: boolean;
  userQuotas: Record<string, QuotaLimit>;
  groupQuotas: Record<string, QuotaLimit>;
  graceDays: { block: number; inode: number };
  usage: Record<string, { blocksKB: number; inodes: number; group: string }>;
}

/* ---------------- 系统 ---------------- */

export interface ProcessEntry {
  pid: number;
  ppid: number;
  user: string;
  cpu: number;
  cmd: string;
  state: 'R' | 'S' | 'Z';
}

export interface PackageEntry {
  name: string;
  version: string;
  summary: string;
  files: string[];
}

export interface ScreenSession {
  id: string;
  name: string;
  detached: boolean;
}

export interface CommandLogEntry {
  raw: string;
  argv: string[];
  ok: boolean;
  /** 执行该命令时所在的目录（用于把相对路径还原成绝对路径再判定） */
  cwd?: string;
  /** 执行该命令时的用户 */
  user?: string;
}

export interface VmState {
  version: number;
  hostname: string;
  currentUser: string;
  userStack: string[];
  effectiveGid?: number;
  cwd: string;
  previousCwd: string;
  defaultTarget: string;
  umask: string;
  users: Record<string, UserRecord>;
  groups: Record<string, GroupRecord>;
  fs: DirNode;
  disks: Record<string, Disk>;
  mounts: MountEntry[];
  swaps: string[];
  swapMarked: string[];
  raids: Record<string, RaidArray>;
  lvm: { pvs: PvRecord[]; vgs: VgRecord[]; lvs: LvRecord[] };
  quotas: QuotaState;
  processes: ProcessEntry[];
  packages: PackageEntry[];
  screenSessions: ScreenSession[];
  aliases: Record<string, string>;
  firewallEnabled: boolean;
  sshdRunning: boolean;
  timezone: string;
  history: string[];
  commandLog: CommandLogEntry[];
  poweredOn: boolean;
  jobs: { id: number; cmd: string }[];
}

/* ---------------- 考点 / 练习 ---------------- */

export interface Correction {
  id: string;
  location: string;
  pptOriginal: string;
  correct: string;
  handling: string;
}

export interface NoteItem {
  id: string;
  project: ProjectId;
  section: string;
  title: string;
  isKey?: boolean;
  summary?: string;
  formulas?: string[];
  compare?: { left: string; right: string; note: string }[];
  correctionId?: string;
  source: string;
  keywords?: string[];
  elective?: boolean;
}

export interface Check {
  label: string;
  evaluate: (s: VmState, log: CommandLogEntry[]) => boolean;
}

export interface TaskStep {
  text: string;
  hint?: string;
  answer: string;
}

export interface TaskExercise {
  id: string;
  source: Source;
  project: ProjectId;
  kind: 'task';
  title: string;
  sourceRef: string;
  elective?: boolean;
  scenario?: string;
  steps: TaskStep[];
  checks: Check[];
  needsCleanDisk?: boolean;
  note?: string; // 勘误/说明（标注 PPT 原稿）
}

export interface ChoiceExercise {
  id: string;
  source: Source;
  project: ProjectId;
  kind: 'choice';
  title: string;
  sourceRef: string;
  elective?: boolean;
  groupRef?: string;
  prompt: string;
  options: { key: string; text: string }[];
  answer: string;
  explanation: string;
  note?: string;
}

export type Exercise = TaskExercise | ChoiceExercise;
