import type { TaskExercise } from '../../vm/types';
import {
  aclHas,
  archiveHas,
  attrHas,
  ck,
  contentIncludes,
  contentOf,
  exists,
  hasFlag,
  hasMode,
  isFile,
  isDir,
  mounted,
  notExists,
  ran,
  ranHaving,
  ranWith,
  rawIncludes,
  sizeOf,
  tarOptionLetters,
  hasRecursiveForce,
  cdTargets,
  cdWentToParent,
  cdAbsoluteTo,
  cdRelativeTo,
  entryPaths,
  ranEntry,
  ranTouching,
  ranCopyTo,
  findStartAbs,
  grepContext,
} from '../../vm/checks';
import { st, task } from './helpers';

export const ppt2: TaskExercise[] = [
  task({
    id: 'P2-01',
    project: 2,
    title: '课堂小练习1：etc 目录导航与查看',
    sourceRef: 'PPT 练习 · 项目2-1 P12 课堂小练习1',
    note: 'PPT 原稿：第 5 步为 cd /boot/loader（RHEL 8 通常为 /boot/grub2，E-03）。第 2 步原题目录 “cni” 在 RHEL 8 的 /etc 下不存在，本站以 /etc/ssh 替代。',
    steps: [
      st('进入 etc 目录下，打开终端，使用命令查看当前所在的完整路径。', 'cd /etc\npwd'),
      st('使用命令切换到其子目录下（本站使用 /etc/ssh）。', 'cd ssh'),
      st('使用命令返回到父目录。', 'cd ..'),
      st('使用命令查看该目录下所有文件，包括隐藏文件。', 'ls -a'),
      st('使用绝对路径切换到 /boot/grub2 目录下。', 'cd /boot/grub2'),
    ],
    checks: [
      ck('已用 cd 进入 /etc 并用 pwd 查看路径', (_s, log) => cdTargets(log).includes('/etc') && ran(log, 'pwd')),
      ck('进入过 /etc 的子目录（/etc/ssh）', (_s, log) => cdTargets(log).includes('/etc/ssh')),
      ck('用 cd .. 返回过父目录', (_s, log) => cdWentToParent(log)),
      ck('用 ls -a 查看了包含隐藏文件的内容', (_s, log) => ranWith(log, 'ls', (argv) => hasFlag(argv, 'a'))),
      ck('当前位于 /boot/grub2', (s, log) => s.cwd === '/boot/grub2' && cdAbsoluteTo(log, '/boot/grub2')),
    ],
  }),
  task({
    id: 'P2-02',
    project: 2,
    title: '课堂小练习2：家目录与 /var/log 的路径切换',
    sourceRef: 'PPT 练习 · 项目2-1 P13 课堂小练习2',
    steps: [
      st('打开终端，使用命令直接返回到当前用户的家目录。', 'cd   （或 cd ~）'),
      st('使用绝对路径切换到 /var/log 目录下。', 'cd /var/log'),
      st('使用命令查看当前所在的完整路径，确认是否切换成功。', 'pwd'),
      st('使用相对路径退回到上一级目录（即 /var 目录）。', 'cd ..'),
      st('使用命令以长格式显示当前目录下所有文件和目录的详细信息。', 'ls -l'),
    ],
    checks: [
      ck('曾无参数 cd 回家目录', (_s, log) =>
        log.some((e) => e.ok && e.argv[0] === 'cd' && (e.argv.length === 1 || /^~\/?$/.test(e.argv[1] ?? '')))),
      ck('用绝对路径进入过 /var/log', (_s, log) => cdAbsoluteTo(log, '/var/log')),
      ck('用 pwd 查看过路径', (_s, log) => ran(log, 'pwd')),
      ck('用 ls -l 查看了长格式', (_s, log) => ranWith(log, 'ls', (argv) => hasFlag(argv, 'l'))),
      ck('当前位于 /var', (s) => s.cwd === '/var'),
    ],
  }),
  task({
    id: 'P2-03',
    project: 2,
    title: '课堂小练习3：根目录与递归查看',
    sourceRef: 'PPT 练习 · 项目2-1 P14 课堂小练习3',
    steps: [
      st('使用绝对路径直接切换到系统的根目录 / 下。', 'cd /'),
      st('使用命令查看该目录下包含隐藏文件在内的所有内容。', 'ls -a'),
      st('使用相对路径切换到 boot 目录下的 grub2 子目录中。', 'cd boot/grub2'),
      st('使用命令查看当前所在的完整路径。', 'pwd'),
      st('使用命令以递归的方式显示当前目录及其所有子目录中的所有内容。', 'ls -R'),
    ],
    checks: [
      ck('用 cd / 进入根目录', (_s, log) => cdAbsoluteTo(log, '/')),
      ck('用 ls -a 查看隐藏文件', (_s, log) => ranWith(log, 'ls', (argv) => hasFlag(argv, 'a'))),
      ck('用相对路径 cd boot/grub2 进入目录', (_s, log) => cdRelativeTo(log, '/boot/grub2')),
      ck('用 pwd 查看了路径', (_s, log) => ran(log, 'pwd')),
      ck('用 ls -R 递归查看', (_s, log) => ranWith(log, 'ls', (argv) => hasFlag(argv, 'R'))),
      ck('当前位于 /boot/grub2', (s) => s.cwd === '/boot/grub2'),
    ],
  }),
  task({
    id: 'P2-04',
    project: 2,
    title: '课堂小练习4：/usr 目录层级相对路径',
    sourceRef: 'PPT 练习 · 项目2-1 P15 课堂小练习4',
    steps: [
      st('使用绝对路径进入存放帮助和说明文档的 /usr/share 目录。', 'cd /usr/share'),
      st('思考层级关系，使用相对路径，从当前位置切换到 /usr/bin 目录。', 'cd ../bin'),
      st('使用命令验证自己当前所处的完整路径。', 'pwd'),
      st('使用绝对路径切换到普通用户家目录的存放地 /home 目录。', 'cd /home'),
      st('使用相对路径，退回到上一级目录（即系统的根目录 /）。', 'cd ..'),
    ],
    checks: [
      ck('用绝对路径进入 /usr/share', (_s, log) => cdAbsoluteTo(log, '/usr/share')),
      ck('用相对路径进入 ../bin', (_s, log) => cdRelativeTo(log, '/usr/bin')),
      ck('用 pwd 验证路径', (_s, log) => ran(log, 'pwd')),
      ck('进入了 /home 并退回上一级', (_s, log) => cdAbsoluteTo(log, '/home') && cdRelativeTo(log, '/')),
      ck('当前位于根目录 /', (s) => s.cwd === '/'),
    ],
  }),
  task({
    id: 'P2-05',
    project: 2,
    title: '课堂小练习5：head / tail / cat / more / ls 组合',
    sourceRef: 'PPT 练习 · 项目2-1 P21 课堂小练习5',
    steps: [
      st('在不打开文件的情况下，显示 /etc/passwd 文件的前 5 行内容。', 'head -n 5 /etc/passwd'),
      st('接着，显示同一个文件的最后 5 行内容。', 'tail -n 5 /etc/passwd'),
      st('使用一个命令确定你当前的工作目录，接着切换到 /etc 目录下，不使用绝对路径（先回家目录或确认当前路径后用相对路径）。', 'pwd\ncd ~\ncd ../etc'),
      st('返回到你的家目录，再使用一条命令列出你家目录下所有的目录和子目录中的文件，包括隐藏文件。', 'cd\nls -laR   （或 ls -alR）'),
      st('切换到目录 /usr/local/bin，再使用相对路径切换到 /usr/local/share。', 'cd /usr/local/bin\ncd ../share'),
      st('使用 more 命令查看 /etc/fstab 文件的内容，并尝试前进几页。', 'more /etc/fstab'),
      st('使用带有参数的命令，查看 /etc/profile 文件的全部内容，并且要求在每一行前面显示行号。', 'cat -n /etc/profile'),
      st('在不打开文件的情况下，直接输出 /etc/passwd 文件的最后 12 行内容。', 'tail -n 12 /etc/passwd'),
      st('使用特殊的参数查看 /etc/passwd 文件，要求跳过开头的部分，直接从第 16 行开始一直显示到文件末尾。', 'tail -n +16 /etc/passwd'),
    ],
    checks: [
      ck('用 head -n 5 查看前 5 行', (_s, log) => ranEntry(log, 'head', (e) => /(^|\s)(-n\s*5|-5)(\s|$)/.test(e.raw) && entryPaths(e).includes('/etc/passwd'))),
      ck('用 tail -n 5 查看最后 5 行', (_s, log) => ranEntry(log, 'tail', (e) => /(^|\s)(-n\s*5|-5)(\s|$)/.test(e.raw) && entryPaths(e).includes('/etc/passwd'))),
      ck('用 pwd 确认路径并用相对路径进入 /etc', (_s, log) => ran(log, 'pwd') && cdRelativeTo(log, '/etc')),
      ck('用 ls -laR（含 a 与 R）递归列出隐藏文件', (_s, log) => ranWith(log, 'ls', (argv) => hasFlag(argv, 'a') && hasFlag(argv, 'R'))),
      ck('从 /usr/local/bin 用相对路径切到 ../share', (_s, log) => cdTargets(log).includes('/usr/local/bin') && cdRelativeTo(log, '/usr/local/share')),
      ck('用 more 查看过 /etc/fstab', (_s, log) => ranTouching(log, 'more', '/etc/fstab')),
      ck('用 cat -n 查看 /etc/profile（每行编号）', (_s, log) => ranEntry(log, 'cat', (e) => hasFlag(e.argv, 'n') && entryPaths(e).includes('/etc/profile'))),
      ck('用 tail -n 12 查看最后 12 行', (_s, log) => ranEntry(log, 'tail', (e) => /(^|\s)(-n\s*12|-12)(\s|$)/.test(e.raw) && entryPaths(e).includes('/etc/passwd'))),
      ck('用 tail -n +16 从第 16 行显示到末尾', (_s, log) => ranEntry(log, 'tail', (e) => e.raw.includes('+16') && entryPaths(e).includes('/etc/passwd'))),
    ],
  }),
  task({
    id: 'P2-06',
    project: 2,
    title: '课堂小练习6：MyProjects 创建 / 复制 / 删除',
    sourceRef: 'PPT 练习 · 项目2-1 P29 课堂小练习6',
    steps: [
      st('在家目录下创建一个新目录 MyProjects，在 MyProjects 内部创建两个子目录 ProjectA 和 ProjectB。', 'mkdir ~/MyProjects\nmkdir ~/MyProjects/ProjectA ~/MyProjects/ProjectB'),
      st('在 MyProjects 目录下创建一个文本文件 README.txt，写入内容 "Welcome to MyProjects"。', 'echo "Welcome to MyProjects" > ~/MyProjects/README.txt'),
      st('使用 cp 命令将 README.txt 复制到 ProjectA 和 ProjectB 目录下。', 'cp ~/MyProjects/README.txt ~/MyProjects/ProjectA/\ncp ~/MyProjects/README.txt ~/MyProjects/ProjectB/'),
      st('使用 cat 命令查看 ProjectA 和 ProjectB 目录下 README.txt 文件的内容，确保复制成功。', 'cat ~/MyProjects/ProjectA/README.txt\ncat ~/MyProjects/ProjectB/README.txt'),
      st('尝试使用 rmdir 删除 MyProjects（会失败，体会非空目录不能删）；先删除两个子目录下的 README.txt，再删除 ProjectA、ProjectB，最后删除 MyProjects。', 'rmdir ~/MyProjects\nrm ~/MyProjects/README.txt ~/MyProjects/ProjectA/README.txt ~/MyProjects/ProjectB/README.txt\nrmdir ~/MyProjects/ProjectA ~/MyProjects/ProjectB\nrmdir ~/MyProjects'),
      st('清理：确保所有创建的文件和目录都已被删除，家目录恢复原状。', 'ls -la ~'),
    ],
    checks: [
      ck('创建并写出了 Welcome to MyProjects', (_s, log) => rawIncludes(log, 'Welcome to MyProjects') && rawIncludes(log, 'README.txt')),
      ck('用 cp 复制到 ProjectA 与 ProjectB', (_s, log) =>
        ranCopyTo(log, '/root/MyProjects/README.txt', '/root/MyProjects/ProjectA') &&
        ranCopyTo(log, '/root/MyProjects/README.txt', '/root/MyProjects/ProjectB')),
      ck('用 cat 查看了两个 README.txt', (_s, log) =>
        ranTouching(log, 'cat', '/root/MyProjects/ProjectA/README.txt') &&
        ranTouching(log, 'cat', '/root/MyProjects/ProjectB/README.txt')),
      ck('尝试过 rmdir MyProjects（非空失败）', (_s, log) =>
        log.some((e) => e.argv[0] === 'rmdir' && entryPaths(e).includes('/root/MyProjects'))),
      ck('家目录 MyProjects 已清理干净', (s) => notExists(s, '/root/MyProjects')),
    ],
  }),
  task({
    id: 'P2-07',
    project: 2,
    title: '课堂小练习7：SysBackup 配置备份',
    sourceRef: 'PPT 练习 · 项目2-1 P30 课堂小练习7',
    steps: [
      st('在家目录下创建父目录 SysBackup，进入后创建 Config 和 Logs 两个子目录。', 'mkdir ~/SysBackup\nmkdir ~/SysBackup/Config ~/SysBackup/Logs'),
      st('在 SysBackup 下创建 network.conf，写入 "IP=192.168.1.100"。', 'echo "IP=192.168.1.100" > ~/SysBackup/network.conf'),
      st('用 cp 将 network.conf 复制到 Config；再复制到 Logs 并同时重命名为 network.conf.bak。', 'cp ~/SysBackup/network.conf ~/SysBackup/Config/\ncp ~/SysBackup/network.conf ~/SysBackup/Logs/network.conf.bak'),
      st('用 ls -l 确认 Logs 下的备份文件已重命名，并用 cat 查看 Config 下配置文件内容。', 'ls -l ~/SysBackup/Logs/\ncat ~/SysBackup/Config/network.conf'),
      st('退回家目录，尝试直接 rmdir 删除整个 SysBackup，观察错误提示（体会 rmdir 的安全机制）。', 'cd\nrmdir ~/SysBackup'),
    ],
    checks: [
      ck('/root/SysBackup/Config/network.conf 内容正确', (s) => contentOf(s, '/root/SysBackup/Config/network.conf') === 'IP=192.168.1.100\n'),
      ck('/root/SysBackup/Logs/network.conf.bak 已重命名且内容正确', (s) => contentOf(s, '/root/SysBackup/Logs/network.conf.bak') === 'IP=192.168.1.100\n'),
      ck('用 ls -l 查看了 Logs 目录', (_s, log) => ranTouching(log, 'ls', '/root/SysBackup/Logs', (argv) => hasFlag(argv, 'l'))),
      ck('用 cat 查看了 Config 下的文件', (_s, log) => ranTouching(log, 'cat', '/root/SysBackup/Config/network.conf')),
      ck('SysBackup 仍存在（rmdir 非空目录失败）', (s) => isDir(s, '/root/SysBackup')),
    ],
  }),
  task({
    id: 'P2-08',
    project: 2,
    title: '课堂小练习8：WorkSpace 文件复制与查看',
    sourceRef: 'PPT 练习 · 项目2-1 P31 课堂小练习8',
    steps: [
      st('打开终端，确认当前完整路径，并确保已退回家目录。', 'pwd\ncd ~'),
      st('在家目录下创建 WorkSpace 目录，内部创建 Data 和 EmptyTemp 两个子目录。', 'mkdir ~/WorkSpace\nmkdir ~/WorkSpace/Data ~/WorkSpace/EmptyTemp'),
      st('使用绝对路径，将系统核心配置文件 /etc/profile 复制到 Data 目录中。', 'cp /etc/profile ~/WorkSpace/Data/'),
      st('进入 Data 目录，先查看 profile 文件的前 6 行内容，再查看最后 8 行内容。', 'cd ~/WorkSpace/Data\nhead -n 6 profile\ntail -n 8 profile'),
      st('退回到上一级目录（WorkSpace），使用专门删除空目录的命令将 EmptyTemp 安全删除。', 'cd ..\nrmdir EmptyTemp'),
      st('用 ls 确认 WorkSpace 下只剩 Data，且 Data 中有 profile。', 'ls ~/WorkSpace\nls ~/WorkSpace/Data'),
    ],
    checks: [
      ck('cp 复制了 /etc/profile 到 Data', (_s, log) =>
        ranCopyTo(log, '/etc/profile', '/root/WorkSpace/Data') &&
        ranEntry(log, 'cp', (e) => e.argv.slice(1).includes('/etc/profile'))),
      ck('/root/WorkSpace/Data/profile 存在', (s) => contentOf(s, '/root/WorkSpace/Data/profile') === contentOf(s, '/etc/profile')),
      ck('用 head -n 6 查看前 6 行', (_s, log) => ranEntry(log, 'head', (e) => /(^|\s)(-n\s*6|-6)(\s|$)/.test(e.raw) && entryPaths(e).some((p) => p === '/root/WorkSpace/Data/profile' || p.endsWith('/profile')))),
      ck('用 tail -n 8 查看最后 8 行', (_s, log) => ranEntry(log, 'tail', (e) => /(^|\s)(-n\s*8|-8)(\s|$)/.test(e.raw) && entryPaths(e).some((p) => p === '/root/WorkSpace/Data/profile'))),
      ck('EmptyTemp 已用 rmdir 删除', (s, log) => notExists(s, '/root/WorkSpace/EmptyTemp') && ranTouching(log, 'rmdir', '/root/WorkSpace/EmptyTemp')),
    ],
  }),
  task({
    id: 'P2-09',
    project: 2,
    title: '课堂小练习9：时间、改名、移动、删除与查询',
    sourceRef: 'PPT 练习 · 项目2-1 P39 课堂小练习9',
    steps: [
      st('在家目录建立空文件 test_file，并用特定参数把存取和修改时间改为 2026 年 8 月 8 日，验证是否成功。', 'cd ~\ntouch test_file\ntouch -d 20260808 test_file\nls -l test_file'),
      st('在当前目录下直接将 test_file 重命名为 backup_file。', 'mv test_file backup_file'),
      st('将 backup_file 移动到 /tmp 目录下。', 'mv backup_file /tmp/'),
      st('删除 /tmp 目录下的 backup_file，要求系统不要弹出任何确认提示。', 'rm -f /tmp/backup_file'),
      st('作为系统管理员，查询 /etc/passwd 是由哪个软件包安装产生的。', 'rpm -qf /etc/passwd'),
      st('查出系统中 rpm 命令的可执行文件存放的具体位置。', 'whereis rpm'),
    ],
    checks: [
      ck('用 touch -d 20260808 修改过时间', (_s, log) => ranWith(log, 'touch', (argv) => argv.join(' ').includes('20260808'))),
      ck('用 ls -l 验证过 test_file 时间', (_s, log) => ranTouching(log, 'ls', '/root/test_file', (argv) => hasFlag(argv, 'l'))),
      ck('用 mv 改名并移动到 /tmp', (_s, log) =>
        ranEntry(log, 'mv', (e) => {
          const p = entryPaths(e);
          const dest = p[p.length - 1] ?? '';
          return p.slice(0, -1).some((s) => s === '/root/backup_file' || s === '/root/test_file') && (dest === '/tmp' || dest === '/tmp/backup_file');
        })),
      ck('用 rm -f 无提示删除了 /tmp/backup_file', (_s, log) =>
        log.some((e) => e.argv[0] === 'rm' && hasFlag(e.argv, 'f') && entryPaths(e).includes('/tmp/backup_file'))),
      ck('用 rpm -qf 反查 /etc/passwd 所属软件包', (_s, log) => ranEntry(log, 'rpm', (e) => e.argv.join(' ').includes('-qf') && entryPaths(e).includes('/etc/passwd'))),
      ck('用 whereis 查找 rpm 位置', (_s, log) => ranWith(log, 'whereis', (argv) => argv.slice(1).includes('rpm'))),
      ck('文件均已清理（家目录与 /tmp 无残留）', (s) => notExists(s, '/root/test_file') && notExists(s, '/root/backup_file') && notExists(s, '/tmp/backup_file')),
    ],
  }),
  task({
    id: 'P2-10',
    project: 2,
    title: '课堂小练习10：find 与 grep 基础',
    sourceRef: 'PPT 练习 · 项目2-1 P46 课堂小练习10',
    note: 'PPT 原稿第 1 题“查找所有包含 if 的文件”未说明按文件名还是内容，本站按文件名查找（E-15）。',
    steps: [
      st('查找当前目录下所有文件名包含 "if" 的文件。', 'cd ~\nfind . -name "*if*"'),
      st('查找 /etc 目录下所有以 .conf 结尾的文件。', 'find /etc -name "*.conf"'),
      st('查找当前目录下所有的“目录”（不找普通文件）。', 'find . -type d'),
      st('查找当前目录下修改时间在 5 天以前的普通文件。', 'find . -type f -mtime +5'),
      st('在 /etc/passwd 文件中查找包含 "root" 的行。', 'grep root /etc/passwd'),
      st('在 /etc/ssh/sshd_config 中查找不以 # 开头（非注释）也不是空行的有效配置行。', 'grep -v "^#" /etc/ssh/sshd_config | grep -v "^$"'),
    ],
    checks: [
      ck('用 find -name 查找过 *if* 文件', (_s, log) =>
        ranWith(log, 'find', (argv) => (argv.includes('-name') || argv.includes('-iname')) && argv.join(' ').includes('*if*'))),
      ck('用 find /etc -name "*.conf" 查找', (_s, log) =>
        ranEntry(log, 'find', (e) => findStartAbs(e) === '/etc' && e.argv.join(' ').includes('*.conf'))),
      ck('用 find . -type d 查找目录', (_s, log) => ranWith(log, 'find', (argv) => {
        const i = argv.indexOf('-type');
        return i >= 0 && argv[i + 1] === 'd';
      })),
      ck('用 find . -type f -mtime 查找 5 天前的普通文件', (_s, log) => ranWith(log, 'find', (argv) => {
        const i = argv.indexOf('-type');
        return i >= 0 && argv[i + 1] === 'f' && argv.includes('-mtime');
      })),
      ck('用 grep 在 /etc/passwd 中查找 root', (_s, log) => ranEntry(log, 'grep', (e) => entryPaths(e).includes('/etc/passwd') && e.argv.join(' ').includes('root'))),
      ck('用 grep -v 过滤注释行与空行', (_s, log) =>
        ranWith(log, 'grep', (argv) => hasFlag(argv, 'v') && argv.join(' ').includes('^#')) &&
        ranWith(log, 'grep', (argv) => hasFlag(argv, 'v') && argv.join(' ').includes('^$'))),
    ],
  }),
  task({
    id: 'P2-11',
    project: 2,
    title: '课堂小练习11：find -exec 与 grep 正则 / 过滤',
    sourceRef: 'PPT 练习 · 项目2-1 P47 课堂小练习11',
    steps: [
      st('查找 /etc 目录下所有以 .conf 结尾的文件。', 'find /etc -name "*.conf"'),
      st('用一条组合命令，在 /tmp 中寻找修改时间为 5 天以前的普通文件并直接删除（利用 -exec）。', 'find /tmp -type f -mtime +5 -exec rm {} \\;'),
      st('在 /etc/passwd 中搜索包含 "root" 的行，并同时显示目标行前面 2 行和后面 2 行。', 'grep -2 root /etc/passwd    （或 grep -C 2 root /etc/passwd）'),
      st('在 /etc/passwd 中精准查找仅仅只包含 "admin" 这 5 个字符的行（精确匹配行首和行尾）。', 'grep "^admin$" /etc/passwd'),
      st('读取 /etc/ssh/sshd_config，过滤掉所有以 # 开头的注释行以及空白行，把剩下的有效配置保存到当前目录下的 sshd_bak.conf。', 'cd ~\ngrep -v "^#" /etc/ssh/sshd_config | grep -v "^$" > sshd_bak.conf'),
    ],
    checks: [
      ck('用 find /etc -name "*.conf" 查找', (_s, log) =>
        ranEntry(log, 'find', (e) => findStartAbs(e) === '/etc' && e.argv.join(' ').includes('*.conf'))),
      ck('用 find -exec 删除了 /tmp 中 5 天前的旧文件', (s, log) =>
        notExists(s, '/tmp/old_install.log') && notExists(s, '/tmp/core.dump') && isFile(s, '/tmp/notes.tmp') &&
        ranEntry(log, 'find', (e) => findStartAbs(e) === '/tmp' && e.argv.includes('-exec'))),
      ck('用 grep 显示 root 行前后各 2 行（-2 或 -C 2）', (_s, log) =>
        ranEntry(log, 'grep', (e) => grepContext(e.argv, 2) && entryPaths(e).includes('/etc/passwd'))),
      ck('用 grep "^admin$" 精确匹配', (_s, log) =>
        ranEntry(log, 'grep', (e) => e.argv.join(' ').includes('^admin$') && entryPaths(e).includes('/etc/passwd'))),
      ck('当前目录生成了 sshd_bak.conf，且只含有效配置行', (s, log) => {
        const c = contentOf(s, '/root/sshd_bak.conf') ?? contentOf(s, '/tmp/sshd_bak.conf') ?? contentOf(s, '/root/Backup/sshd_bak.conf');
        return c !== null && c.includes('Port 22') && !c.split('\n').some((l) => l.startsWith('#') || l.trim() === '') && rawIncludes(log, 'sshd_bak.conf');
      }),
    ],
  }),
  task({
    id: 'P2-12',
    project: 2,
    title: '课堂任务1：复杂目录操作和文件管理（/tmp/ProjectX）',
    sourceRef: 'PPT 练习 · 项目2-1 P52 课堂任务1',
    steps: [
      st('使用 pwd 查看当前目录，然后使用 cd 进入 /tmp 目录。', 'pwd\ncd /tmp'),
      st('在 /tmp 中创建一个名为 ProjectX 的目录；在其内创建两个子目录 Docs 和 Data。', 'mkdir ProjectX\nmkdir ProjectX/Docs ProjectX/Data'),
      st('在 Docs 目录中，用 touch 创建三个空文件：report.txt、summary.txt、log.txt。', 'touch ProjectX/Docs/report.txt ProjectX/Docs/summary.txt ProjectX/Docs/log.txt'),
      st('使用 ls -l 分别在 ProjectX 和其子目录中查看详细列表。', 'ls -l ProjectX\nls -l ProjectX/Docs'),
      st('使用 cp 将 /etc/passwd 复制到 Data 目录下，重命名为 userlist.txt。', 'cp /etc/passwd ProjectX/Data/userlist.txt'),
      st('使用 cat 或 less 查看 userlist.txt 的内容。', 'cat ProjectX/Data/userlist.txt'),
      st('使用 mv 将 log.txt 移动到 Data 目录。', 'mv ProjectX/Docs/log.txt ProjectX/Data/'),
      st('返回 /tmp，使用 ls -R 查看 ProjectX 目录及其所有子目录和文件。', 'cd /tmp\nls -R ProjectX'),
      st('使用 rmdir 或 rm -r 命令删除整个 ProjectX 目录。', 'rm -r ProjectX    （或 rm -rf ProjectX）'),
    ],
    checks: [
      ck('创建了 ProjectX 及三个空文件', (_s, log) =>
        ranTouching(log, 'mkdir', '/tmp/ProjectX') &&
        ['report.txt', 'summary.txt', 'log.txt'].every((f) => ranTouching(log, 'touch', `/tmp/ProjectX/Docs/${f}`))),
      ck('复制了 /etc/passwd 为 Data/userlist.txt 并查看', (_s, log) =>
        ranCopyTo(log, '/etc/passwd', '/tmp/ProjectX/Data') &&
        (ranTouching(log, 'cat', '/tmp/ProjectX/Data/userlist.txt') || ranTouching(log, 'less', '/tmp/ProjectX/Data/userlist.txt'))),
      ck('用 mv 将 log.txt 移到 Data', (_s, log) =>
        ranEntry(log, 'mv', (e) => {
          const p = entryPaths(e);
          const dest = p[p.length - 1] ?? '';
          return p.slice(0, -1).includes('/tmp/ProjectX/Docs/log.txt') && (dest === '/tmp/ProjectX/Data' || dest === '/tmp/ProjectX/Data/log.txt');
        })),
      ck('用 ls -R 递归查看并清理删除 ProjectX', (s, log) =>
        notExists(s, '/tmp/ProjectX') && ranTouching(log, 'ls', '/tmp/ProjectX', (argv) => hasFlag(argv, 'R'))),
    ],
  }),
  task({
    id: 'P2-13',
    project: 2,
    title: '课堂小练习12：tar 打包压缩与恢复',
    sourceRef: 'PPT 练习 · 项目2-2 P6 课堂小练习12',
    steps: [
      st('在当前用户家目录下创建 my_config 文件夹，内部创建两个测试文件 sys.conf 和 net.conf。', 'mkdir ~/my_config\ntouch ~/my_config/sys.conf ~/my_config/net.conf'),
      st('用一条命令将 my_config 目录及其内容打包并压缩为 config_bak.tar.gz。', 'cd ~\ntar -czvf config_bak.tar.gz my_config'),
      st('删除原有 my_config 目录，模拟数据丢失。', 'rm -rf my_config'),
      st('用一条命令将 config_bak.tar.gz 解压到当前目录，恢复丢失的数据。', 'tar -xzvf config_bak.tar.gz'),
      st('用 ls 确认 my_config 及两个文件已恢复。', 'ls -l my_config'),
    ],
    checks: [
      ck('已用 tar -czvf 生成 config_bak.tar.gz', (s, log) => exists(s, '/root/config_bak.tar.gz') && ranWith(log, 'tar', (argv) => {
        const o = tarOptionLetters(argv);
        return o.includes('c') && o.includes('z');
      })),
      ck('归档内包含 my_config 的两个文件', (s) => archiveHas(s, '/root/config_bak.tar.gz', 'my_config/sys.conf') && archiveHas(s, '/root/config_bak.tar.gz', 'my_config/net.conf')),
      ck('用 rm -rf 删除过原目录并重新解压恢复', (s, log) =>
        exists(s, '/root/my_config/sys.conf') && exists(s, '/root/my_config/net.conf') &&
        ranEntry(log, 'rm', (e) => hasRecursiveForce(e.argv) && entryPaths(e).some((p) => p === '/root/my_config')) &&
        ranWith(log, 'tar', (argv) => tarOptionLetters(argv).includes('x'))),
    ],
  }),
  task({
    id: 'P2-14',
    project: 2,
    title: '课堂任务2：数据备份、文件搜索和内容处理（Backup）',
    sourceRef: 'PPT 练习 · 项目2-2 P7 课堂任务2',
    steps: [
      st('在用户的家目录中创建名为 Backup 的目录。', 'cd ~\nmkdir Backup'),
      st('将 /etc 目录备份到 Backup 目录中。', 'cp -r /etc Backup/'),
      st('在 Backup 目录中搜索所有 .conf 结尾的文件，并将结果输出到 conf_files.txt。', 'find ~/Backup -name "*.conf" > ~/conf_files.txt'),
      st('在 conf_files.txt 中搜索包含关键字 "test" 的行。', 'grep test ~/conf_files.txt'),
      st('用 dd 从 /dev/urandom 创建一个 1MB 的文件，存储在 Backup 目录下，命名为 random_data。', 'dd if=/dev/urandom of=~/Backup/random_data bs=1M count=1'),
      st('检查 random_data 文件的大小和内容。', 'ls -lh ~/Backup/random_data\ncat ~/Backup/random_data'),
      st('用 tar 将整个 Backup 目录压缩成一个归档文件。', 'tar -czvf Backup.tar.gz Backup'),
      st('将这个归档文件移动到 /tmp 目录。', 'mv Backup.tar.gz /tmp/'),
      st('在 /tmp 目录下解压归档文件，验证文件内容是否完整。', 'cd /tmp\ntar -xzvf Backup.tar.gz\nls /tmp/Backup'),
    ],
    checks: [
      ck('Backup 目录中已有 etc 备份', (s, log) => isDir(s, '/root/Backup/etc') && ranCopyTo(log, '/etc', '/root/Backup')),
      ck('生成了 1MB 的 random_data', (s) => sizeOf(s, '/root/Backup/random_data') === 1024 * 1024),
      ck('conf_files.txt 已生成并包含 .conf 查找结果', (s, log) => {
        const a = contentOf(s, '/root/conf_files.txt');
        const b = contentOf(s, '/root/Backup/conf_files.txt');
        const c = a ?? b ?? '';
        return c.includes('man_db.conf') && rawIncludes(log, 'conf_files.txt');
      }),
      ck('用 grep 在 conf_files.txt 中搜索过 test', (_s, log) => ranWith(log, 'grep', (argv) => argv.join(' ').includes('test') && argv.join(' ').includes('conf_files'))),
      ck('归档已移动到 /tmp 并解压出 Backup', (s, log) => {
        const moved = exists(s, '/tmp/Backup.tar.gz') || exists(s, '/tmp/Backup.tar');
        const extracted = exists(s, '/tmp/Backup/etc') && exists(s, '/tmp/Backup/random_data');
        return moved && extracted && rawIncludes(log, 'tar');
      }),
    ],
  }),
  task({
    id: 'P2-15',
    project: 2,
    title: '课堂小练习13：系统信息、别名、进程与 tar',
    sourceRef: 'PPT 练习 · 项目2-2 P28 课堂小练习13',
    steps: [
      st('使用命令获取系统当前日期和时间；再以人类易读格式查看当前内存使用情况。', 'date\nfree -h'),
      st('为查看内存的命令创建别名 chkmem，并直接输入 chkmem 测试是否生效。', 'alias chkmem="free -h"\nchkmem'),
      st('使用组合命令，查看系统中目前正在运行的 sshd 的详细进程信息。', 'ps -ef | grep sshd'),
      st('将 /etc/ssh/ 目录整体打包压缩保存到当前用户家目录，命名为 ssh_bak.tar.gz。', 'tar -czvf ~/ssh_bak.tar.gz /etc/ssh'),
      st('备份完成后，在不解压的情况下查看 ssh_bak.tar.gz 内包含哪些文件。', 'tar -tzvf ~/ssh_bak.tar.gz'),
    ],
    checks: [
      ck('用 date 和 free -h 查看了时间与内存', (_s, log) => ran(log, 'date') && ranWith(log, 'free', (argv) => hasFlag(argv, 'h'))),
      ck('已创建并测试别名 chkmem（= free -h）', (s, log) => s.aliases.chkmem === 'free -h' && rawIncludes(log, 'chkmem')),
      ck('用 ps -ef | grep sshd 查看进程', (_s, log) => ranWith(log, 'ps', (argv) => hasFlag(argv, 'e') && hasFlag(argv, 'f')) && rawIncludes(log, 'sshd')),
      ck('已生成 ~/ssh_bak.tar.gz 且包含 sshd_config', (s, log) => exists(s, '/root/ssh_bak.tar.gz') && archiveHas(s, '/root/ssh_bak.tar.gz', 'sshd_config') &&
        ranWith(log, 'tar', (argv) => tarOptionLetters(argv).includes('c') && argv.join(' ').includes('ssh_bak.tar.gz'))),
      ck('用 tar -tzvf 不解压查看了包内容', (_s, log) => ranWith(log, 'tar', (argv) => {
        const o = tarOptionLetters(argv);
        return o.includes('t') && o.includes('v') && argv.join(' ').includes('ssh_bak.tar.gz');
      })),
    ],
  }),
  task({
    id: 'P2-16',
    project: 2,
    title: '课堂小练习14：vim 新建 server_env.conf',
    sourceRef: 'PPT 练习 · 项目2-2 P32 课堂小练习14',
    steps: [
      st('使用 vim 编辑器在当前目录（家目录）下新建并打开名为 server_env.conf 的文件。', 'cd ~\nvim server_env.conf'),
      st('思考 vim 的模式切换：打开文件后处于命令模式，按什么键进入输入模式打字？打完字按什么键退回命令模式？', '按 i（或 a、o）进入输入模式；按 Esc 退回命令模式。'),
      st('在 vim 中进入末行模式，输入命令显示行号。', '按 Esc 后输入 :set nu 回车'),
      st('确认配置无误后，使用一条 vim 指令保存并退出。', ':wq    （或 :wq!）'),
      st('想回顾刚才敲了哪些命令，使用一条命令显示最近执行过的历史命令列表。', 'history'),
    ],
    checks: [
      ck('用 vim 打开/新建了 server_env.conf', (s, log) => s.history.some((h) => h.includes('vim') && h.includes('server_env.conf')) && log.some((e) => e.argv[0] === 'vim' && e.argv.join(' ').includes('server_env.conf'))),
      ck('server_env.conf 已保存到 /root', (s) => isFile(s, '/root/server_env.conf')),
      ck('用 history 查看了历史命令', (_s, log) => ran(log, 'history')),
    ],
  }),
  task({
    id: 'P2-17',
    project: 2,
    title: '课堂任务3：第二章综合练习（SysReport）',
    sourceRef: 'PPT 练习 · 项目2-2 P33 课堂任务3',
    steps: [
      st('在家目录下创建 SysReport 综合目录，内部创建 State 和 Logs 两个子目录。', 'mkdir -p ~/SysReport/State ~/SysReport/Logs'),
      st('用系统信息命令把人类易读格式的内存信息用覆盖重定向（>）保存到 SysReport/State/mem_info.txt。', 'free -h > ~/SysReport/State/mem_info.txt'),
      st('用文本过滤命令从 /etc/passwd 中找出所有包含 "root" 的行，用追加重定向（>>）写入 SysReport/State/core_user.txt。', 'grep root /etc/passwd >> ~/SysReport/State/core_user.txt'),
      st('用 dd 从“零生成器”设备提取数据，在 SysReport/Logs 下生成精确 50MB 的 disk_test.log（块大小 1M，计数 50）。', 'dd if=/dev/zero of=~/SysReport/Logs/disk_test.log bs=1M count=50'),
      st('用 tar 将整个 SysReport 目录打包压缩为 SysReport_bak.tar.gz 存放在家目录下。', 'cd ~\ntar -czvf SysReport_bak.tar.gz SysReport'),
      st('将压缩包移动到 /tmp，切换到 /tmp 后在不解压的情况下查看包内是否包含 disk_test.log 等文件。', 'mv SysReport_bak.tar.gz /tmp/\ncd /tmp\ntar -tzvf SysReport_bak.tar.gz'),
      st('核验无误后，强制递归删除家目录下的原 SysReport 目录。', 'rm -rf ~/SysReport'),
    ],
    checks: [
      ck('生成了 mem_info.txt（free -h 覆盖重定向）', (_s, log) => rawIncludes(log, 'mem_info.txt') && ranWith(log, 'free', (argv) => hasFlag(argv, 'h'))),
      ck('core_user.txt 已通过 grep root 追加写入', (_s, log) => rawIncludes(log, 'core_user.txt') && ranEntry(log, 'grep', (e) => e.argv.join(' ').includes('root') && entryPaths(e).includes('/etc/passwd'))),
      ck('用 dd 生成了 50MB 的 disk_test.log', (_s, log) => ranWith(log, 'dd', (argv) => argv.join(' ').includes('disk_test.log') && argv.join(' ').includes('1M') && argv.join(' ').includes('50')) && rawIncludes(log, '/dev/zero')),
      ck('压缩包已移动到 /tmp，内含 disk_test.log', (s, log) => exists(s, '/tmp/SysReport_bak.tar.gz') && archiveHas(s, '/tmp/SysReport_bak.tar.gz', 'disk_test.log') && ranWith(log, 'tar', (argv) => tarOptionLetters(argv).includes('t'))),
      ck('家目录下原 SysReport 已用 rm -rf 删除', (s, log) => notExists(s, '/root/SysReport') && ranWith(log, 'rm', (argv) => hasRecursiveForce(argv) && argv.join(' ').includes('SysReport'))),
    ],
  }),
];

void contentIncludes;
void hasMode;
void aclHas;
void attrHas;
void mounted;
