import type { CmdFunc } from '../ctx';
import type { VmState } from '../types';
import { basename, getNode, resolvePath } from '../vfs';
import { NOW_MS, daysSinceEpoch, humanBytes, humanMB } from '../util';
import { getFileContent } from '../content';
import { applyFstab, syncQuotaEnabled, swapTotalMB } from './disk';
import { normalizeBlockPath } from '../block';

const err = (msg: string, ok = false) => ({ out: msg, ok });

/* ---------------- ps / pidof / kill / killall / top ---------------- */

export const psCmd: CmdFunc = ({ s, args }) => {
  const showAll = args.some((a) => a.includes('e') || a.includes('a')) || args.length === 0;
  const list = showAll ? s.processes : s.processes.filter((p) => p.cmd.includes('bash') || p.pid === 1400);
  const lines = ['UID          PID    PPID  C STIME TTY          TIME CMD'];
  for (const p of list) {
    lines.push(`${p.user.padEnd(8)} ${String(p.pid).padStart(6)} ${String(p.ppid).padStart(6)}  ${String(p.cpu).padStart(2)} 10:00 ?        00:00:00 ${p.cmd}`);
  }
  return { out: lines.join('\n') };
};

function procBaseName(cmd: string): string {
  const first = cmd.split(/\s+/)[0] ?? '';
  return basename(first);
}

export const pidofCmd: CmdFunc = ({ s, args }) => {
  const name = args[0];
  if (!name) return err('pidof: 缺少进程名');
  const pids = s.processes
    .filter((p) => procBaseName(p.cmd) === name || p.cmd.split(/\s+/).includes(name))
    .map((p) => p.pid);
  if (pids.length === 0) return { out: '', ok: false };
  return { out: pids.join(' ') };
};

export const killCmd: CmdFunc = ({ s, args }) => {
  if (args.includes('-l')) {
    return {
      out: ' 1) SIGHUP       2) SIGINT       3) SIGQUIT      4) SIGILL       5) SIGTRAP\n 6) SIGABRT      7) SIGBUS       8) SIGFPE       9) SIGKILL     10) SIGUSR1\n11) SIGSEGV     12) SIGUSR2     13) SIGPIPE     14) SIGALRM     15) SIGTERM',
    };
  }
  const nums = args.filter((a) => !a.startsWith('-'));
  const pid = parseInt(nums[0] ?? '', 10);
  if (!Number.isFinite(pid)) return err('kill: 用法：kill [-9] PID');
  const idx = s.processes.findIndex((p) => p.pid === pid);
  if (idx === -1) return err(`kill: (${pid}) - 没有那个进程`);
  s.processes.splice(idx, 1);
  return { ok: true };
};

export const killallCmd: CmdFunc = ({ s, args }) => {
  const name = args.find((a) => !a.startsWith('-'));
  if (!name) return err('killall: 缺少进程名');
  const before = s.processes.length;
  s.processes = s.processes.filter((p) => procBaseName(p.cmd) !== name);
  if (s.processes.length === before) return err(`${name}: 没有找到进程`);
  return { ok: true };
};

export const topCmd: CmdFunc = ({ s }) => {
  const lines: string[] = [];
  lines.push(`top - 10:00:00 up 1:23,  1 user,  load average: 0.00, 0.01, 0.05`);
  lines.push(`任务: ${s.processes.length} total,   1 running, ${s.processes.length - 1} sleeping,   0 stopped,   0 zombie`);
  lines.push('%Cpu(s):  1.0 us,  0.5 sy,  0.0 ni, 98.5 id,  0.0 wa');
  lines.push(`MiB Mem :   1836.0 total,   1040.0 free,    512.0 used,    284.0 buff/cache`);
  lines.push(`MiB Swap:   ${swapTotalMB(s).toFixed(1)} total,   ${swapTotalMB(s).toFixed(1)} free,      0.0 used.   1324.0 avail Mem`);
  lines.push('');
  lines.push('    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND');
  const sorted = s.processes.slice().sort((a, b) => b.cpu - a.cpu);
  for (const p of sorted) {
    lines.push(`${String(p.pid).padStart(7)} ${p.user.padEnd(8)}  20   0  123456  12000   8000 ${p.state}  ${String(p.cpu).padStart(4)}   0.5   0:00.12 ${p.cmd}`);
  }
  return { out: lines.join('\n') };
};

/* ---------------- free / date / cal / uname / who ---------------- */

function fmtMem(mb: number, mode: 'default' | 'm' | 'h'): string {
  if (mode === 'h') return humanMB(mb).replace('M', 'Mi');
  if (mode === 'm') return `${Math.round(mb)}`;
  return `${Math.round(mb * 1024)}`;
}

export const freeCmd: CmdFunc = ({ s, args }) => {
  const mode = args.includes('-h') ? 'h' : args.includes('-m') ? 'm' : 'default';
  const total = 1836;
  const used = 512;
  const free = 1040;
  const shared = 8;
  const buff = 284;
  const avail = 1324;
  const swapTotal = swapTotalMB(s);
  const lines: string[] = [];
  lines.push(`${' '.repeat(14)}${mode === 'h' ? 'total        used        free      shared  buff/cache   available' : 'total        used        free      shared  buff/cache   available'}`);
  lines.push(`内存：      ${fmtMem(total, mode).padStart(8)} ${fmtMem(used, mode).padStart(10)} ${fmtMem(free, mode).padStart(10)} ${fmtMem(shared, mode).padStart(10)} ${fmtMem(buff, mode).padStart(10)} ${fmtMem(avail, mode).padStart(10)}`);
  lines.push(`交换：      ${fmtMem(swapTotal, mode).padStart(8)} ${fmtMem(0, mode).padStart(10)} ${fmtMem(swapTotal, mode).padStart(10)}`);
  return { out: lines.join('\n') };
};

export const dateCmd: CmdFunc = () => {
  const d = new Date(NOW_MS);
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    out: `${d.getUTCFullYear()}年 ${d.getUTCMonth() + 1}月 ${d.getUTCDate()}日 ${weekdays[d.getUTCDay()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} CST`,
  };
};

export const calCmd: CmdFunc = ({ args }) => {
  let month = 12;
  let year = 2026;
  const nums = args.map((a) => parseInt(a, 10)).filter((n) => Number.isFinite(n));
  if (nums.length === 1) year = nums[0];
  if (nums.length >= 2) {
    month = nums[0];
    year = nums[1];
  }
  if (month < 1 || month > 12) return err('cal: 月份必须在 1 到 12 之间');
  const monthNames = ['', '一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
  const first = new Date(Date.UTC(year, month - 1, 1));
  const startDow = first.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lines = [`      ${monthNames[month]} ${year}`, '日  一  二  三  四  五  六'];
  let row = ' '.repeat(startDow * 4);
  for (let d = 1; d <= daysInMonth; d++) {
    row += String(d).padStart(2, ' ') + '  ';
    if ((startDow + d) % 7 === 0) {
      lines.push(row.trimEnd());
      row = '';
    }
  }
  if (row.trim()) lines.push(row.trimEnd());
  return { out: lines.join('\n') };
};

const KERNEL = '4.18.0-193.el8.x86_64';

export const unameCmd: CmdFunc = ({ s, args }) => {
  if (args.includes('-r')) return { out: KERNEL };
  if (args.includes('-a'))
    return { out: `Linux ${s.hostname} ${KERNEL} #1 SMP Fri May 8 10:59:12 UTC 2020 x86_64 x86_64 x86_64 GNU/Linux` };
  return { out: 'Linux' };
};

export const whoCmd: CmdFunc = ({ s }) => {
  const lines = ['root     pts/0        2026-12-22 10:00 (192.168.10.1)'];
  if (s.currentUser !== 'root') lines.push(`${s.currentUser.padEnd(9)}pts/1        2026-12-22 10:00 (:0)`);
  return { out: lines.join('\n') };
};

export const hostnamectlCmd: CmdFunc = ({ s, args }) => {
  if (args[0] === 'set-hostname') {
    const name = args[1];
    if (!name) return err('hostnamectl: 缺少主机名');
    s.hostname = name;
    return { ok: true };
  }
  return {
    out: `   Static hostname: ${s.hostname}\n         Icon name: computer-vm\n           Chassis: vm\n        Machine ID: 8f2a1b3c4d5e6f7a8b9c0d1e2f3a4b5c\n           Boot ID: 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d\n    Virtualization: vmware\n  Operating System: Red Hat Enterprise Linux 8.2 (Ootpa)\n       CPE OS Name: cpe:/o:redhat:enterprise_linux:8.2:GA\n            Kernel: Linux ${KERNEL}\n      Architecture: x86-64`,
  };
};

/* ---------------- alias / unalias / history / clear / man / whereis / rpm ---------------- */

export const aliasCmd: CmdFunc = ({ s, args }) => {
  if (args.length === 0) {
    return { out: Object.entries(s.aliases).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `alias ${k}='${v}'`).join('\n') };
  }
  for (const a of args) {
    const eq = a.indexOf('=');
    if (eq > 0) {
      const name = a.slice(0, eq).trim();
      const val = a.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      s.aliases[name] = val;
    } else if (s.aliases[a]) {
      return { out: `alias ${a}='${s.aliases[a]}'` };
    } else {
      return err(`bash: alias: ${a}: 未找到`);
    }
  }
  return { ok: true };
};

export const unaliasCmd: CmdFunc = ({ s, args }) => {
  if (args.includes('-a')) {
    s.aliases = {};
    return { ok: true };
  }
  for (const a of args) {
    if (!(a in s.aliases)) return err(`bash: unalias: ${a}: 未找到`);
    delete s.aliases[a];
  }
  return { ok: true };
};

export const historyCmd: CmdFunc = ({ s }) => ({
  out: s.history.map((h, i) => `${String(i + 1).padStart(4)}  ${h}`).join('\n'),
});

export const clearCmd: CmdFunc = () => ({ clear: true });

const MAN_PAGES: Record<string, string> = {
  ls: 'ls - 列出目录内容\n用法：ls [选项]... [文件]...\n常用选项：-a 全部文件  -l 长格式  -t 按时间  -R 递归  -F 类型后缀',
  cd: 'cd - 切换当前目录\n用法：cd [目录]  （无参数回家目录；cd - 回上次目录）',
  cp: 'cp - 复制文件或目录\n用法：cp [选项] 源 目标\n-r/-R 递归复制目录  -a 保留属性  -i 覆盖前询问  -u 仅源较新时复制',
  mv: 'mv - 移动或重命名\n用法：mv [选项] 源 目标',
  rm: 'rm - 删除文件或目录\n用法：rm [选项] 文件...\n-r 递归  -f 强制不提示  -i 删除前询问',
  chmod: 'chmod - 修改权限\n用法：chmod [选项] 模式 文件...\n数字法：r=4 w=2 x=1（如 644、755、2770）；符号法：u/g/o/a +/-/= rwx',
  useradd: 'useradd - 创建新用户\n用法：useradd [选项] 用户名\n-u UID -g 主组 -G 附属组 -d 家目录 -s Shell -c 注释 -m 创建家目录',
  usermod: 'usermod - 修改用户\n用法：usermod [选项] 用户名\n-G 覆盖附属组  -aG 追加附属组  -d 家目录（配合 -m 迁移）  -L 锁定  -U 解锁',
  tar: 'tar - 打包/压缩/解压\n用法：tar 参数 文件名\n-c 打包 -x 解包 -t 查看 -v 显示过程 -f 指定包文件 -z gzip -C 解压目录',
  fdisk: 'fdisk - 磁盘分区工具\n用法：fdisk -l | fdisk 设备\n交互按键：p 打印 n 新建 d 删除 t 改类型 w 写入退出 q 不保存退出',
  mount: 'mount - 挂载文件系统\n用法：mount [-t 类型] [-o 选项] 设备 挂载点；mount 无参数列出挂载；mount -a 按 fstab 挂载',
  find: 'find - 按条件查找文件\n用法：find [路径] [表达式]（-name 文件名 -type f/d -mtime 天数 -exec 命令 {} \\;）',
  grep: 'grep - 在文件中查找匹配的行\n用法：grep [选项] 模式 [文件]\n-v 反向 -n 行号 -i 忽略大小写 -A/-B/-C 上下文',
  mdadm: 'mdadm - 管理软 RAID\n用法：mdadm --create /dev/md0 --level=5 --raid-devices=N --spare-devices=S 设备...\n--detail 查看；--fail/--remove/--add 管理成员；-S 停止；--zero-superblock 清除',
  xfs_quota: "xfs_quota - 管理 XFS 磁盘配额\n用法：xfs_quota -x -c 'limit bsoft=250m bhard=300m isoft=0 ihard=0 用户' /home\n      xfs_quota -x -c report /home",
};

export const manCmd: CmdFunc = ({ args }) => {
  const name = args.find((a) => !a.startsWith('-'));
  if (!name) return err('man: 缺少命令名');
  if (MAN_PAGES[name]) return { out: MAN_PAGES[name] };
  return { out: `${name}(1) - 模拟器未收录该命令的详细手册\n用法：${name} [选项] [参数]` };
};

export const whereisCmd: CmdFunc = ({ args }) => {
  const name = args.find((a) => !a.startsWith('-'));
  if (!name) return err('whereis: 缺少命令名');
  if (name === 'rpm') {
    return { out: 'rpm: /usr/bin/rpm /usr/lib/rpm /etc/rpm /usr/share/man/man8/rpm.8.gz' };
  }
  return { out: `${name}: /usr/bin/${name} /usr/share/man/man1/${name}.1.gz` };
};

export const rpmCmd: CmdFunc = ({ s, args }) => {
  const flag = args[0] ?? '';
  const name = args[1] ?? '';
  const pkgLabel = (p: VmState['packages'][number]) => `${p.name}-${p.version}.noarch`;
  if (flag === '-qa') {
    return { out: s.packages.map(pkgLabel).join('\n') };
  }
  if (flag === '-q') {
    const p = s.packages.find((x) => x.name === name);
    return p ? { out: pkgLabel(p) } : err(`未安装软件包 ${name}`);
  }
  if (flag === '-qi') {
    const p = s.packages.find((x) => x.name === name);
    if (!p) return err(`未安装软件包 ${name}`);
    return {
      out: `Name        : ${p.name}\nVersion     : ${p.version}\nRelease     : el8\nSummary     : ${p.summary}\nLicense     : GPL\nArchitecture: noarch`,
    };
  }
  if (flag === '-ql') {
    const p = s.packages.find((x) => x.name === name);
    if (!p) return err(`未安装软件包 ${name}`);
    return { out: p.files.join('\n') };
  }
  if (flag === '-qf') {
    const file = normalizeBlockPath(args.slice(1).join(' ').trim());
    const p = s.packages.find((x) => x.files.includes(file));
    if (!p) {
      // 兼容 ~/ 或相对路径
      const abs = resolvePath(s, file);
      const p2 = s.packages.find((x) => x.files.includes(abs));
      if (!p2) return err(`错误：没有文件由任何软件包拥有：${args.slice(1).join(' ')}`);
      return { out: pkgLabel(p2) };
    }
    return { out: pkgLabel(p) };
  }
  return err('rpm: 用法：rpm -qa | -q 包名 | -qi 包名 | -ql 包名 | -qf 文件');
};

/* ---------------- shutdown / reboot / poweroff / halt ---------------- */

function doReboot(s: VmState): string {
  const msgs = applyFstab(s);
  syncQuotaEnabled(s);
  return ['正在重启系统...', '重启完成（已按 /etc/fstab 重新挂载）', ...msgs].join('\n');
}

export const rebootCmd: CmdFunc = ({ s }) => ({ out: doReboot(s) });

export const shutdownCmd: CmdFunc = ({ s, args }) => {
  const isReboot = args.includes('-r') || args.includes('--reboot');
  const isHalt = args.includes('-h') || args.includes('-P') || args.includes('--poweroff');
  const timeArg = args.find((a) => !a.startsWith('-')) ?? 'now';
  if (isReboot) {
    if (timeArg !== 'now' && timeArg !== '+0') {
      return { out: `Shutdown scheduled for ${timeArg}, use 'shutdown -c' to cancel.` };
    }
    return { out: doReboot(s) };
  }
  if (isHalt) {
    if (timeArg === 'now' || timeArg === '+0') {
      s.poweredOn = false;
      return { out: '系统正在关机...' };
    }
    return { out: `Shutdown scheduled for ${timeArg}, use 'shutdown -c' to cancel.` };
  }
  return { out: 'shutdown: 用法：shutdown [-h|-r] 时间 [提示信息]' };
};

export const poweroffCmd: CmdFunc = ({ s }) => {
  s.poweredOn = false;
  return { out: '系统正在关机...' };
};

export const haltCmd: CmdFunc = ({ s }) => {
  s.poweredOn = false;
  return { out: '系统正在停止...' };
};

/* ---------------- timedatectl / systemctl ---------------- */

export const timedatectlCmd: CmdFunc = ({ s, args }) => {
  if (args[0] === 'list-timezones') {
    return { out: ['Asia/Shanghai', 'Asia/Tokyo', 'America/New_York', 'Europe/London', 'UTC', 'Asia/Hong_Kong'].join('\n') };
  }
  if (args[0] === 'set-timezone') {
    if (!args[1]) return err('timedatectl: 缺少时区');
    s.timezone = args[1];
    return { ok: true };
  }
  return {
    out: `               Local time: 二 2026-12-22 10:00:00 ${s.timezone === 'Asia/Shanghai' ? 'CST' : s.timezone}\n           Universal time: 二 2026-12-22 02:00:00 UTC\n                 RTC time: 二 2026-12-22 02:00:00\n                Time zone: ${s.timezone} (CST, +0800)\nSystem clock synchronized: yes\n              NTP service: active`,
  };
};

export const systemctlCmd: CmdFunc = ({ s, args }) => {
  const sub = args[0] ?? '';
  const unit = args[1] ?? '';
  if (sub === 'set-default') {
    if (!unit) return err('systemctl: 缺少 target');
    s.defaultTarget = unit;
    return { out: `Created symlink /etc/systemd/system/default.target → /usr/lib/systemd/system/${unit}.` };
  }
  if (sub === 'get-default') return { out: s.defaultTarget };
  if (unit.startsWith('firewalld')) {
    if (sub === 'stop' || sub === 'disable') {
      s.firewallEnabled = false;
      return { out: sub === 'disable' ? 'Removed /etc/systemd/system/multi-user.target.wants/firewalld.service.' : '' };
    }
    if (sub === 'start' || sub === 'enable' || sub === 'restart') {
      s.firewallEnabled = true;
      return { out: '' };
    }
    if (sub === 'status') return { out: `● firewalld.service - firewalld - dynamic firewall daemon\n   Active: ${s.firewallEnabled ? 'active (running)' : 'inactive (dead)'}` };
  }
  if (unit.startsWith('sshd')) {
    if (sub === 'stop' || sub === 'disable') {
      s.sshdRunning = false;
      return { out: '' };
    }
    if (sub === 'start' || sub === 'enable' || sub === 'restart') {
      s.sshdRunning = true;
      return { out: '' };
    }
    if (sub === 'status') return { out: `● sshd.service - OpenSSH server daemon\n   Active: ${s.sshdRunning ? 'active (running)' : 'inactive (dead)'}` };
  }
  return err(`systemctl: 不支持的调用 '${args.join(' ')}'`);
};

/* ---------------- jobs / bg / fg / screen / lsof / ifconfig / netstat / wget ---------------- */

export const jobsCmd: CmdFunc = ({ s }) => ({
  out: s.jobs.map((j, i) => `[${i + 1}]+  运行中              ${j.cmd} &`).join('\n'),
});

export const bgCmd: CmdFunc = ({ s, args }) => {
  if (s.jobs.length === 0) return err('bg: 没有作业控制');
  return { out: `[${args[0] ?? '1'}]+ ${s.jobs[0].cmd} &` };
};

export const fgCmd: CmdFunc = ({ s, args }) => {
  if (s.jobs.length === 0) return err('fg: 没有作业控制');
  const idx = parseInt((args[0] ?? '1').replace('%', ''), 10) - 1;
  const job = s.jobs.splice(Math.max(0, idx), 1)[0];
  return { out: job ? `${job.cmd}` : '' };
};

export const screenCmd: CmdFunc = ({ s, args }) => {
  if (args[0] === '-S') {
    const name = args[1] ?? 'screen';
    const id = String(2000 + s.screenSessions.length);
    s.screenSessions.push({ id, name, detached: true });
    return { out: `[detached from ${id}.${name}]` };
  }
  if (args[0] === '-ls' || args[0] === '-list') {
    if (s.screenSessions.length === 0) return { out: 'No Sockets found.' };
    return { out: s.screenSessions.map((x) => `\t${x.id}.${x.name}\t(${x.detached ? 'Detached' : 'Attached'})`).join('\n') };
  }
  if (args[0] === '-r') {
    const sess = s.screenSessions.find((x) => x.id === args[1] || x.name === args[1]);
    if (!sess) return err(`screen: ${args[1] ?? ''}: 找不到会话`);
    sess.detached = false;
    return { out: `[已恢复会话 ${sess.id}.${sess.name}]` };
  }
  if (args[0] === '-d') {
    const sess = s.screenSessions.find((x) => x.id === args[1] || x.name === args[1]);
    if (sess) sess.detached = true;
    return { out: '' };
  }
  return { out: 'screen: 用法：screen -S 名称 | -ls | -r ID | -d ID' };
};

export const lsofCmd: CmdFunc = () => ({ out: '' });

export const ifconfigCmd: CmdFunc = ({ s }) => ({
  out: `ens33: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500\n        inet 192.168.10.31  netmask 255.255.255.0  broadcast 192.168.10.255\n        inet6 fe80::20c:29ff:feab:cd12  prefixlen 64  scopeid 0x20<link>\n        ether 00:0c:29:ab:cd:12  txqueuelen 1000  (Ethernet)\n\nlo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536\n        inet 127.0.0.1  netmask 255.0.0.0\n        inet6 ::1  prefixlen 128  scopeid 0x10<host>`,
  ok: s.sshdRunning,
});

export const netstatCmd: CmdFunc = ({ s }) => ({
  out: `Active Internet connections (only servers)\nProto Recv-Q Send-Q Local Address           Foreign Address         State       PID/Program name\n${s.sshdRunning ? 'tcp        0      0 0.0.0.0:22              0.0.0.0:*               LISTEN      1218/sshd' : ''}`,
});

export const wgetCmd: CmdFunc = () => err('wget: 当前模拟环境仅模拟本机操作，不支持联网下载');

/* ---------------- sh 简单脚本 ---------------- */

export const shCmd: CmdFunc = ({ s, args, runLine, stdin }) => {
  const file = args.find((a) => !a.startsWith('-'));
  if (!file) return err('sh: 缺少脚本文件');
  const abs = resolvePath(s, file);
  const node = getNode(s, abs);
  if (!node || node.type !== 'file') return err(`sh: ${file}: 没有那个文件或目录`);
  const content = getFileContent(s, abs, node);
  const out: string[] = [];
  let ok = true;
  const vars: Record<string, string> = {};
  const subst = (line: string) => line.replace(/\$\{?(\w+)\}?/g, (_, v: string) => vars[v] ?? '');
  const runOne = (line: string) => {
    if (!runLine) return;
    const r = runLine(subst(line), stdin);
    if (r.out) out.push(r.out);
    if (!r.ok) ok = false;
  };
  const lines = content.split('\n');
  let inLoop = false;
  let loopVar = '';
  let loopItems: string[] = [];
  let loopBody: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (!inLoop) {
      const m = /^for\s+(\w+)\s+in\s+(.+)$/.exec(line);
      if (m) {
        inLoop = true;
        loopVar = m[1];
        loopItems = m[2].replace(/;?\s*do\s*$/, '').trim().split(/\s+/).filter(Boolean);
        loopBody = [];
        continue;
      }
      runOne(line);
    } else {
      if (line === 'done') {
        for (const item of loopItems) {
          vars[loopVar] = item;
          for (const body of loopBody) runOne(body);
        }
        inLoop = false;
        loopBody = [];
      } else if (line === 'do') {
        continue;
      } else {
        loopBody.push(line);
      }
    }
  }
  return { out: out.join('\n'), ok };
};

export const sysCommands: Record<string, CmdFunc> = {
  ps: psCmd,
  pidof: pidofCmd,
  kill: killCmd,
  killall: killallCmd,
  top: topCmd,
  free: freeCmd,
  date: dateCmd,
  cal: calCmd,
  uname: unameCmd,
  who: whoCmd,
  hostnamectl: hostnamectlCmd,
  alias: aliasCmd,
  unalias: unaliasCmd,
  history: historyCmd,
  clear: clearCmd,
  man: manCmd,
  whereis: whereisCmd,
  rpm: rpmCmd,
  shutdown: shutdownCmd,
  reboot: rebootCmd,
  poweroff: poweroffCmd,
  halt: haltCmd,
  timedatectl: timedatectlCmd,
  systemctl: systemctlCmd,
  jobs: jobsCmd,
  bg: bgCmd,
  fg: fgCmd,
  screen: screenCmd,
  lsof: lsofCmd,
  ifconfig: ifconfigCmd,
  netstat: netstatCmd,
  wget: wgetCmd,
  sh: shCmd,
};

void daysSinceEpoch;
void humanBytes;
