import type { Exercise } from '../../vm/types';
import {
  aclHas,
  archiveHas,
  attrHas,
  ck,
  contentOf,
  exists,
  fstabHas,
  fsType,
  group,
  hasFlag,
  hasMode,
  isDir,
  isFile,
  mounted,
  notExists,
  ownerIs,
  partitionOf,
  ran,
  ranWith,
  rawIncludes,
  raidMemberState,
  raidOf,
  sizeOf,
  swapActive,
  tarOptionLetters,
  user,
  userInGroup,
  cdTargets,
  entryPaths,
  mdadmAction,
  ranEntry,
  ranMkfs,
  ranTouching,
} from '../../vm/checks';
import { choice, opts, st, task } from './helpers';

const orig = (proj: 1 | 2 | 3 | 4 | 5) => `原创题 · 项目${proj} 巩固题`;

/* ============================ 原创选择题（13 题） ============================ */

export const originalChoices: Exercise[] = [
  choice({
    id: 'O1-01',
    source: 'original',
    project: 1,
    title: 'RHEL 8 默认组合',
    sourceRef: orig(1),
    prompt: 'RHEL 8 默认使用的初始化进程与默认文件系统分别是：',
    options: opts(
      ['A', 'SysVinit + Ext4'],
      ['B', 'systemd + XFS'],
      ['C', 'systemd + Ext4'],
      ['D', 'Upstart + XFS'],
    ),
    answer: 'B',
    explanation: 'RHEL 8 采用 systemd 作为初始化进程（PID 1），默认文件系统为 XFS；RHEL 6 默认 Ext4。',
  }),
  choice({
    id: 'O1-02',
    source: 'original',
    project: 1,
    title: '定时关机命令',
    sourceRef: orig(1),
    prompt: '希望系统在 22:00 准时关机，应使用哪条命令？',
    options: opts(
      ['A', 'shutdown -h now'],
      ['B', 'shutdown -r 22:00'],
      ['C', 'shutdown -h 22:00'],
      ['D', 'poweroff +22:00'],
    ),
    answer: 'C',
    explanation: 'shutdown -h 时间 表示定时关机：now 立即、+m m 分钟后、hh:mm 绝对时间；-r 是重启。',
  }),
  choice({
    id: 'O2-01',
    source: 'original',
    project: 2,
    title: '管道 / 分号 / & 辨析',
    sourceRef: orig(2),
    prompt: '想把左边命令的输出结果直接作为右边命令的输入数据，应使用哪个符号？',
    options: opts(['A', ';'], ['B', '|'], ['C', '&'], ['D', '>']),
    answer: 'B',
    explanation: '| 是管道（数据流）；; 是顺序执行多条命令；& 是放入后台；> 是覆盖重定向。',
  }),
  choice({
    id: 'O2-02',
    source: 'original',
    project: 2,
    title: 'tar 解压到指定目录',
    sourceRef: orig(2),
    prompt: '把 home.tar.gz 解压到 /root 目录，正确的命令是：',
    options: opts(
      ['A', 'tar -czvf home.tar.gz /root'],
      ['B', 'tar -xzvf home.tar.gz -C /root'],
      ['C', 'tar -tvf home.tar.gz -C /root'],
      ['D', 'tar -xzvf /root home.tar.gz'],
    ),
    answer: 'B',
    explanation: '-x 解压、-z gzip、-v 显示过程、-f 指定包文件、-C 指定解压目录；-c 是打包、-t 是查看。',
  }),
  choice({
    id: 'O3-01',
    source: 'original',
    project: 3,
    title: '/etc/passwd 字段与 UID',
    sourceRef: orig(3),
    prompt: '/etc/passwd 文件中，第 3、6、7 个字段依次是：',
    options: opts(
      ['A', '用户名、UID、主目录'],
      ['B', 'UID、主目录、登录 Shell'],
      ['C', 'GID、Shell、主目录'],
      ['D', 'UID、描述信息、Shell'],
    ),
    answer: 'B',
    explanation: '七个字段：用户名:口令占位:UID:GID:描述:主目录:登录 Shell。',
  }),
  choice({
    id: 'O3-02',
    source: 'original',
    project: 3,
    title: '追加附属组',
    sourceRef: orig(3),
    prompt: '要把用户 tom 加入附属组 project_x，同时不丢失他原有的附属组，应使用：',
    options: opts(
      ['A', 'usermod -G project_x tom'],
      ['B', 'usermod -aG project_x tom'],
      ['C', 'groupmod -aG project_x tom'],
      ['D', 'gpasswd -G project_x tom'],
    ),
    answer: 'B',
    explanation: 'usermod -G 会覆盖原有附属组；-aG 才是追加。groupmod 用于改组属性，gpasswd -a 也可以加人。',
  }),
  choice({
    id: 'O4-01',
    source: 'original',
    project: 4,
    title: 'umask 027 的默认权限',
    sourceRef: orig(4),
    prompt: '执行 umask 027 后，新建文件和新建目录的默认权限分别是：',
    options: opts(
      ['A', '文件 640、目录 750'],
      ['B', '文件 664、目录 775'],
      ['C', '文件 644、目录 755'],
      ['D', '文件 600、目录 700'],
    ),
    answer: 'A',
    explanation: '文件基数 666 去掉 027 → 640；目录基数 777 去掉 027 → 750。',
  }),
  choice({
    id: 'O4-02',
    source: 'original',
    project: 4,
    title: 'ls -l 权限末尾的 +',
    sourceRef: orig(4),
    prompt: 'ls -l 显示的文件权限位末尾是加号（+），例如 -rw-rw-r--+，这表示：',
    options: opts(
      ['A', '启用了 SELinux'],
      ['B', '该文件/目录设置了 ACL'],
      ['C', '设置了 SGID 位'],
      ['D', '这是一个隐藏文件'],
    ),
    answer: 'B',
    explanation: '末尾 + 表示设置了 ACL；. 表示 SELinux 上下文（普通状态）。',
  }),
  choice({
    id: 'O5-01',
    source: 'original',
    project: 5,
    title: 'MBR 分区表',
    sourceRef: orig(5),
    prompt: '关于 MBR 分区表，下列说法正确的是：',
    options: opts(
      ['A', '最多支持 128 个分区，支持超过 2TB 的硬盘'],
      ['B', '没有主分区和扩展分区之分'],
      ['C', '最多 4 个主分区（或 3 主 + 1 扩展），最大管理 2TB 硬盘'],
      ['D', '分区表在硬盘末尾有完整备份'],
    ),
    answer: 'C',
    explanation: 'MBR 最多 4 个主分区或 3 主 + 1 扩展（逻辑分区从 5 开始），最大 2TB；A/B/D 都是 GPT 的特点。',
  }),
  choice({
    id: 'O5-02',
    source: 'original',
    project: 5,
    title: '/etc/fstab 六字段顺序',
    sourceRef: orig(5),
    prompt: '/etc/fstab 每行 6 个字段的正确顺序是：',
    options: opts(
      ['A', '设备 挂载点 文件系统类型 挂载选项 dump备份 fsck检查顺序'],
      ['B', '挂载点 设备 文件系统类型 挂载选项 fsck检查顺序 dump备份'],
      ['C', '设备 文件系统类型 挂载点 挂载选项 dump备份 fsck检查顺序'],
      ['D', '设备 挂载点 挂载选项 文件系统类型 dump备份 fsck检查顺序'],
    ),
    answer: 'A',
    explanation: '示例：/dev/sdb1  /newFS  xfs  defaults  0  0。',
  }),
  choice({
    id: 'O5-03',
    source: 'original',
    project: 5,
    title: 'RAID5 容量与容错',
    sourceRef: orig(5),
    prompt: '用 4 块 1TB 硬盘创建 RAID5，实际可用容量与容错能力是：',
    options: opts(
      ['A', '4TB，允许坏 2 块盘'],
      ['B', '3TB，允许坏 1 块盘'],
      ['C', '2TB，两组互为镜像'],
      ['D', '3TB，允许坏 2 块盘'],
    ),
    answer: 'B',
    explanation: 'RAID5 校验数据分布在各盘上，利用率 (N-1)/N：4×1TB 可用 3TB，允许单个硬盘出错。',
  }),
  choice({
    id: 'O5-04',
    source: 'original',
    project: 5,
    title: 'LVM 命令与删除顺序',
    sourceRef: orig(5),
    prompt: '删除 LVM 时正确的顺序是：',
    options: opts(
      ['A', 'pvremove → vgremove → lvremove（物理卷 → 卷组 → 逻辑卷）'],
      ['B', 'lvremove → vgremove → pvremove（逻辑卷 → 卷组 → 物理卷）'],
      ['C', 'vgremove → lvremove → pvremove（卷组 → 逻辑卷 → 物理卷）'],
      ['D', '顺序任意，不需要先卸载'],
    ),
    answer: 'B',
    explanation: '删除必须按 逻辑卷 → 卷组 → 物理卷，并且先 umount 正在使用的逻辑卷。',
  }),
  choice({
    id: 'O5-05',
    source: 'original',
    project: 5,
    title: '磁盘配额概念',
    sourceRef: orig(5),
    prompt: '关于磁盘配额（quota），下列说法正确的是：',
    options: opts(
      ['A', '超过软限制后立即禁止写入'],
      ['B', '硬限制是绝对上限，写入超过硬限制的部分无法写入'],
      ['C', 'inode 限制的是磁盘容量，block 限制的是文件数量'],
      ['D', '任何文件系统都能直接使用配额，无需在 fstab 中启用'],
    ),
    answer: 'B',
    explanation: 'soft 可暂时超过并进入宽限期；hard 是绝对上限；inode 限制文件数量、block 限制容量；需独立文件系统并在挂载选项启用 uquota/grpquota。',
  }),
];

/* ============================ 原创实操题（12 题） ============================ */

export const originalTasks: Exercise[] = [
  task({
    id: 'O1-T01',
    source: 'original',
    project: 1,
    title: '系统信息与运行目标',
    sourceRef: orig(1),
    steps: [
      st('查看当前内核版本。', 'uname -r'),
      st('查看 RHEL 发行版本信息。', 'cat /etc/redhat-release'),
      st('把主机名修改为 Web01。', 'hostnamectl set-hostname Web01'),
      st('把默认运行目标设为多用户文本界面，并查看确认。', 'systemctl set-default multi-user.target\nsystemctl get-default'),
    ],
    checks: [
      ck('内核版本已通过 uname -r 查看', (_s, log) => ranWith(log, 'uname', (argv) => argv.includes('-r') || argv.includes('-a'))),
      ck('查看了 /etc/redhat-release', (_s, log) => ['cat', 'head', 'tail', 'less', 'more'].some((n) => ranTouching(log, n, '/etc/redhat-release'))),
      ck('主机名已改为 Web01', (s) => s.hostname === 'Web01'),
      ck('默认运行目标已设为 multi-user.target 并查看', (s, log) =>
        s.defaultTarget === 'multi-user.target' &&
        ranWith(log, 'systemctl', (argv) => argv.join(' ').includes('set-default') && argv.join(' ').includes('multi-user.target')) &&
        ranWith(log, 'systemctl', (argv) => argv.join(' ').includes('get-default'))),
    ],
  }),
  task({
    id: 'O2-T01',
    source: 'original',
    project: 2,
    title: '生成 report.txt（前 5 行 + 最后 3 行）',
    sourceRef: orig(2),
    steps: [
      st('把 /etc/passwd 的前 5 行写入 /root/report.txt（覆盖写入）。', 'head -n 5 /etc/passwd > ~/report.txt'),
      st('把 /etc/passwd 的最后 3 行追加到 /root/report.txt。', 'tail -n 3 /etc/passwd >> ~/report.txt'),
      st('查看 report.txt 确认内容共 8 行。', 'cat ~/report.txt\nwc -l ~/report.txt'),
    ],
    checks: [
      ck('report.txt 内容 = passwd 前 5 行 + 最后 3 行（共 8 行）', (s) => {
        const out = contentOf(s, '/root/report.txt');
        const pw = contentOf(s, '/etc/passwd');
        if (out === null || pw === null) return false;
        const pwLines = pw.trimEnd().split('\n');
        const expected = [...pwLines.slice(0, 5), ...pwLines.slice(-3)].join('\n');
        return out.trimEnd() === expected;
      }),
      ck('用 head -n 5 与 tail -n 3 分别截取并写入了 report.txt', (_s, log) =>
        ranEntry(log, 'head', (e) => /(^|\s)(-n\s*5|-5)(\s|$)/.test(e.raw) && entryPaths(e).includes('/etc/passwd')) &&
        ranEntry(log, 'tail', (e) => /(^|\s)(-n\s*3|-3)(\s|$)/.test(e.raw) && entryPaths(e).includes('/etc/passwd')) &&
        rawIncludes(log, 'report.txt')),
      ck('用 cat 查看了 report.txt', (_s, log) => ranTouching(log, 'cat', '/root/report.txt')),
    ],
  }),
  task({
    id: 'O2-T02',
    source: 'original',
    project: 2,
    title: '查找与打包：conf_files.txt 与 ssh_bak.tar.gz',
    sourceRef: orig(2),
    steps: [
      st('在 /etc 下查找所有 .conf 结尾的文件，把结果保存到 ~/conf_files.txt。', 'find /etc -name "*.conf" > ~/conf_files.txt'),
      st('查看 conf_files.txt 的内容。', 'cat ~/conf_files.txt'),
      st('把 /etc/ssh 打包压缩为 ~/ssh_bak.tar.gz。', 'tar -czvf ~/ssh_bak.tar.gz /etc/ssh'),
      st('在不解压的情况下查看 ssh_bak.tar.gz 包内的文件。', 'tar -tzvf ~/ssh_bak.tar.gz'),
    ],
    checks: [
      ck('conf_files.txt 包含 /etc 下的 .conf 查找结果', (s) => {
        const c = contentOf(s, '/root/conf_files.txt');
        return c !== null && c.includes('/etc/man_db.conf') && c.includes('/etc/host.conf');
      }),
      ck('ssh_bak.tar.gz 已生成且包含 sshd_config', (s, log) =>
        exists(s, '/root/ssh_bak.tar.gz') && archiveHas(s, '/root/ssh_bak.tar.gz', 'sshd_config') &&
        ranWith(log, 'tar', (argv) => tarOptionLetters(argv).includes('c') && argv.join(' ').includes('ssh_bak.tar.gz'))),
      ck('用 tar -tzvf 不解压查看了包内容', (_s, log) => ranWith(log, 'tar', (argv) => tarOptionLetters(argv).includes('t') && argv.join(' ').includes('ssh_bak.tar.gz'))),
    ],
  }),
  task({
    id: 'O2-T03',
    source: 'original',
    project: 2,
    title: 'vim 写配置文件 server_env.conf',
    sourceRef: orig(2),
    steps: [
      st('用 vim 创建并打开 ~/server_env.conf。', 'cd ~\nvim server_env.conf'),
      st('按 i 进入输入模式，输入两行：HOST=Server01 和 PORT=22。', '按 i 后输入：\nHOST=Server01\nPORT=22'),
      st('按 Esc 回到命令模式，进入末行模式输入 :set nu 显示行号。', 'Esc → :set nu 回车'),
      st('保存并退出。', ':wq'),
    ],
    checks: [
      ck('server_env.conf 包含 HOST=Server01 与 PORT=22', (s) => {
        const c = contentOf(s, '/root/server_env.conf') ?? '';
        return c.includes('HOST=Server01') && c.includes('PORT=22');
      }),
      ck('用 vim 打开/保存了该文件', (s, log) => s.history.some((h) => h.includes('vim') && h.includes('server_env.conf')) && log.some((e) => e.argv[0] === 'vim' && e.argv.join(' ').includes('server_env.conf'))),
    ],
  }),
  task({
    id: 'O3-T01',
    source: 'original',
    project: 3,
    title: 'deploy 账号全生命周期',
    sourceRef: orig(3),
    scenario: '流程：创建 → 设置属性与策略 → 加入附属组 → 锁定 → 确认后删除并清理组。',
    steps: [
      st('创建组 ops，GID 为 3100。', 'groupadd -g 3100 ops'),
      st('创建用户 deploy：UID 3100、主组 ops、家目录 /home/deploy、Shell /sbin/nologin、注释 Deployment_User。', 'useradd -u 3100 -g ops -d /home/deploy -s /sbin/nologin -c "Deployment_User" deploy'),
      st('为 deploy 设置初始密码（如 123456）。', 'echo "123456" | passwd --stdin deploy'),
      st('设置密码策略：最短 2 天、最长 30 天、过期前 5 天提醒。', 'chage -m 2 -M 30 -W 5 deploy'),
      st('创建 audit 组，把 deploy 加入 audit 附属组，用 id 验证。', 'groupadd audit\nusermod -aG audit deploy\nid deploy'),
      st('锁定 deploy 账号。', 'usermod -L deploy    （或 passwd -l deploy）'),
      st('确认后把 deploy 连同家目录一起删除，最后删除 ops 和 audit 组。', 'userdel -r deploy\ngroupdel ops\ngroupdel audit'),
    ],
    checks: [
      ck('创建过 ops(3100) 与 deploy（UID 3100、主组 ops、nologin、注释 Deployment_User）', (_s, log) =>
        ranWith(log, 'groupadd', (argv) => argv.join(' ').includes('3100') && argv.includes('ops')) &&
        ranWith(log, 'useradd', (argv) => {
          const j = argv.join(' ');
          return j.includes('3100') && j.includes('ops') && j.includes('/home/deploy') && j.includes('/sbin/nologin') && j.includes('Deployment_User');
        })),
      ck('设置过密码，并用 chage 设置了 2/30/5 天策略', (_s, log) =>
        log.some((e) => e.raw.includes('deploy') && (e.argv[0] === 'passwd' || e.argv[0] === 'echo')) &&
        ranWith(log, 'chage', (argv) => argv.join(' ').includes('-m 2') && argv.join(' ').includes('-M 30') && argv.join(' ').includes('-W 5'))),
      ck('加入 audit 组（不存在先创建）并用 id 验证', (_s, log) =>
        ranWith(log, 'groupadd', (argv) => argv.includes('audit')) &&
        ranWith(log, 'usermod', (argv) => argv.join(' ').includes('audit') && argv.join(' ').includes('deploy')) &&
        ranWith(log, 'id', (argv) => argv.includes('deploy'))),
      ck('锁定过账号，并连同家目录删除 deploy，最后删除两个组', (s, log) =>
        !user(s, 'deploy') && notExists(s, '/home/deploy') && !group(s, 'ops') && !group(s, 'audit') &&
        (log.some((e) => e.argv[0] === 'usermod' && e.argv.includes('-L')) || log.some((e) => e.argv[0] === 'passwd' && e.argv.includes('-l'))) &&
        log.some((e) => e.argv[0] === 'userdel' && e.argv.includes('-r') && e.argv.includes('deploy')) &&
        ranWith(log, 'groupdel', (argv) => argv.includes('ops')) && ranWith(log, 'groupdel', (argv) => argv.includes('audit'))),
    ],
  }),
  task({
    id: 'O4-T01',
    source: 'original',
    project: 4,
    title: '共享目录 /srv/share 的权限与 ACL',
    sourceRef: orig(4),
    steps: [
      st('创建组 devs，GID 为 3200。', 'groupadd -g 3200 devs'),
      st('创建目录 /srv/share，属主 root、属组 devs，权限设为 750。', 'mkdir -p /srv/share\nchown root:devs /srv/share\nchmod 750 /srv/share'),
      st('在 /srv/share 下创建 readme.txt。', 'touch /srv/share/readme.txt'),
      st('为用户 user2 追加对 readme.txt 的读写 ACL，并用 ls -l 确认权限位末尾出现 +。', 'setfacl -m u:user2:rw /srv/share/readme.txt\nls -l /srv/share/readme.txt'),
      st('为 readme.txt 设置不可修改属性 +i。', 'chattr +i /srv/share/readme.txt'),
    ],
    checks: [
      ck('devs 组存在且 GID=3200', (s) => group(s, 'devs')?.gid === 3200),
      ck('/srv/share 属主 root:devs，权限 750', (s) => ownerIs(s, '/srv/share', 'root', 'devs') && hasMode(s, '/srv/share', '750')),
      ck('readme.txt 上 user2 拥有读写 ACL（rw-）', (s) => aclHas(s, '/srv/share/readme.txt', 'u', 'user2', 'rw-')),
      ck('readme.txt 带不可修改属性 i', (s) => attrHas(s, '/srv/share/readme.txt', 'i')),
      ck('用 ls -l 查看了 readme.txt', (_s, log) => ranTouching(log, 'ls', '/srv/share/readme.txt', (argv) => hasFlag(argv, 'l')) || ranTouching(log, 'ls', '/srv/share', (argv) => hasFlag(argv, 'l'))),
    ],
  }),
  task({
    id: 'O4-T02',
    source: 'original',
    project: 4,
    title: 'umask 027 与默认权限',
    sourceRef: orig(4),
    steps: [
      st('把当前 shell 的 umask 设为 027。', 'umask 027\numask   # 应显示 0027'),
      st('在家目录创建文件 newf.txt 和目录 newd。', 'cd ~\ntouch newf.txt\nmkdir newd'),
      st('用 ls -ld 确认权限分别为 640 和 750。', 'ls -ld ~/newf.txt ~/newd'),
    ],
    checks: [
      ck('umask 已设为 0027', (s) => s.umask === '0027'),
      ck('newf.txt 权限为 640', (s) => hasMode(s, '/root/newf.txt', '640')),
      ck('newd 权限为 750', (s) => hasMode(s, '/root/newd', '750')),
    ],
  }),
  task({
    id: 'O5-T01',
    source: 'original',
    project: 5,
    title: '/dev/nvme0n3 上线：数据分区 + swap + 自动挂载',
    sourceRef: orig(5),
    needsCleanDisk: true,
    steps: [
      st('对 /dev/nvme0n3 分区：p1 10G（类型 83，作为数据盘）；p2 2G（类型 82，作为 swap）。', 'fdisk /dev/nvme0n3\nn → p → 1 → 回车 → +10G\nn → p → 2 → 回车 → +2G\nt → 2 → 82\nw'),
      st('把 /dev/nvme0n3p1 格式化为 xfs。', 'mkfs.xfs /dev/nvme0n3p1'),
      st('创建挂载点 /mnt/app 并挂载 p1。', 'mkdir -p /mnt/app\nmount /dev/nvme0n3p1 /mnt/app'),
      st('对 p2 执行 mkswap 并 swapon 激活。', 'mkswap /dev/nvme0n3p2\nswapon /dev/nvme0n3p2'),
      st('写入 /etc/fstab，使 p1 开机自动挂载、p2 开机自动激活为 swap；执行 reboot 后分别用 df -Th 和 free -h 验证。', 'echo "/dev/nvme0n3p1 /mnt/app xfs defaults 0 0" >> /etc/fstab\necho "/dev/nvme0n3p2 swap swap defaults 0 0" >> /etc/fstab\nreboot\ndf -Th\nfree -h'),
    ],
    checks: [
      ck('nvme0n3p1 约 10G（类型 83），p2 约 2G（类型 82）', (s) => {
        const p1 = partitionOf(s, 'nvme0n3', 1);
        const p2 = partitionOf(s, 'nvme0n3', 2);
        return !!p1 && p1.typeId === '83' && p1.sizeMB >= 10230 && p1.sizeMB <= 10240 && !!p2 && p2.typeId === '82' && p2.sizeMB >= 2000 && p2.sizeMB <= 2048;
      }),
      ck('p1 为 xfs 且已挂载到 /mnt/app（重启后仍有效）', (s) => fsType(s, '/dev/nvme0n3p1') === 'xfs' && mounted(s, '/dev/nvme0n3p1', '/mnt/app')),
      ck('/etc/fstab 配置了 p1 自动挂载与 p2 swap', (s) => fstabHas(s, '/dev/nvme0n3p1', '/mnt/app', 'xfs') && fstabHas(s, '/dev/nvme0n3p2', 'swap', 'swap')),
      ck('swap 已激活并执行过 reboot 验证', (s, log) => swapActive(s, '/dev/nvme0n3p2') && log.some((e) => e.argv[0] === 'reboot' || (e.argv[0] === 'shutdown' && e.argv.includes('-r')))),
    ],
  }),
  task({
    id: 'O5-T02',
    source: 'original',
    project: 5,
    title: 'LVM 上线、扩容与清理',
    sourceRef: orig(5),
    needsCleanDisk: true,
    steps: [
      st('在 /dev/sdd 上创建两个 500MB 主分区 sdd1、sdd2，类型均为 8e（Linux LVM）。', 'fdisk /dev/sdd\nn → p → 1 → 回车 → +500M\nn → p → 2 → 回车 → +500M\nt → 1 → 8e → t → 2 → 8e\nw'),
      st('把两个分区创建为物理卷。', 'pvcreate /dev/sdd1 /dev/sdd2'),
      st('用 sdd1 创建卷组 vg0，再创建 200MB 的逻辑卷 lv0。', 'vgcreate vg0 /dev/sdd1\nlvcreate -L 200M -n lv0 vg0'),
      st('为逻辑卷创建 xfs 文件系统，创建 /mnt/lv0 并挂载。', 'mkfs.xfs /dev/vg0/lv0\nmkdir -p /mnt/lv0\nmount /dev/vg0/lv0 /mnt/lv0'),
      st('把 sdd2 加入卷组 vg0，并将 lv0 扩容 100MB，用 lvs / lsblk 查看结果。', 'vgextend vg0 /dev/sdd2\nlvextend -L +100M /dev/vg0/lv0\nlvs\nlsblk'),
      st('卸载 lv0，按 LV → VG → PV 顺序清理（lvremove 时输入 y 或加 -f）。', 'umount /dev/vg0/lv0\nlvremove -f /dev/vg0/lv0\nvgremove vg0\npvremove /dev/sdd1 /dev/sdd2'),
    ],
    checks: [
      ck('sdd1、sdd2 为 500MB 且类型 8e', (s) => [1, 2].every((n) => {
        const p = partitionOf(s, 'sdd', n);
        return !!p && p.typeId === '8e' && Math.abs(p.sizeMB - 500) <= 2;
      })),
      ck('完成过 pvcreate、vgcreate vg0、lvcreate(-L 200M -n lv0)', (_s, log) =>
        ranWith(log, 'pvcreate', (argv) => argv.join(' ').includes('/dev/sdd1') && argv.join(' ').includes('/dev/sdd2')) &&
        ranWith(log, 'vgcreate', (argv) => argv.join(' ').includes('vg0') && argv.join(' ').includes('/dev/sdd1')) &&
        ranWith(log, 'lvcreate', (argv) => argv.join(' ').includes('200M') && argv.join(' ').includes('lv0') && argv.join(' ').includes('vg0'))),
      ck('完成过 mkfs.xfs、挂载、vgextend 与 lvextend +100M', (_s, log) =>
        ranMkfs(log, '/dev/vg0/lv0', 'xfs') &&
        ranWith(log, 'mount', (argv) => argv.join(' ').includes('/dev/vg0/lv0') && argv.join(' ').includes('/mnt/lv0')) &&
        ranWith(log, 'vgextend', (argv) => argv.join(' ').includes('vg0') && argv.join(' ').includes('/dev/sdd2')) &&
        ranWith(log, 'lvextend', (argv) => argv.join(' ').toLowerCase().includes('+100m') && argv.join(' ').includes('/dev/vg0/lv0'))),
      ck('已按顺序卸载并删除 LV → VG → PV（最终清理干净）', (s, log) =>
        s.lvm.lvs.length === 0 && s.lvm.vgs.length === 0 && s.lvm.pvs.length === 0 &&
        ranWith(log, 'umount', (argv) => argv.join(' ').includes('/dev/vg0/lv0')) &&
        ran(log, 'lvremove') && ranWith(log, 'vgremove', (argv) => argv.includes('vg0')) &&
        ranWith(log, 'pvremove', (argv) => argv.join(' ').includes('/dev/sdd1') && argv.join(' ').includes('/dev/sdd2'))),
    ],
  }),
  task({
    id: 'O5-T03',
    source: 'original',
    project: 5,
    title: '软 RAID5 搭建（3 活动盘 + 1 备用盘）',
    sourceRef: orig(5),
    needsCleanDisk: true,
    steps: [
      st('在 /dev/sdc、/dev/sdd、/dev/nvme0n2、/dev/nvme0n3 上各建 1 个 500MB 主分区，类型 fd，得到 sdc1、sdd1、nvme0n2p1、nvme0n3p1。', '对每块盘：fdisk /dev/设备 → n → p → 1 → 回车 → +500M → t → 1 → fd → w'),
      st('创建 RAID5 阵列 /dev/md0：3 个活动盘 + 1 个备用盘。', 'mdadm --create /dev/md0 --level=5 --raid-devices=3 --spare-devices=1 /dev/sdc1 /dev/sdd1 /dev/nvme0n2p1 /dev/nvme0n3p1'),
      st('在 /dev/md0 上创建 xfs 文件系统。', 'mkfs.xfs /dev/md0'),
      st('创建挂载点 /media/md0 并挂载，用 mdadm --detail 确认 3 个活动盘 + 1 个备用盘。', 'mkdir -p /media/md0\nmount /dev/md0 /media/md0\nmdadm --detail /dev/md0'),
    ],
    checks: [
      ck('4 个分区均为 500MB 且类型 fd', (s) => {
        const items: [string, number][] = [['sdc', 1], ['sdd', 1], ['nvme0n2', 1], ['nvme0n3', 1]];
        return items.every(([d, n]) => {
          const p = partitionOf(s, d, n);
          return !!p && p.typeId === 'fd' && Math.abs(p.sizeMB - 500) <= 2;
        });
      }),
      ck('/dev/md0 为 RAID5：3 活动 + 1 备用', (s) => {
        const arr = raidOf(s, 'md0');
        if (!arr) return false;
        return arr.level === 5 && arr.raidDevices === 3 && arr.members.filter((m) => m.state === 'active').length === 3 && arr.members.filter((m) => m.state === 'spare').length === 1;
      }),
      ck('/dev/md0 已格式化为 xfs 并挂载到 /media/md0', (s, log) => fsType(s, '/dev/md0') === 'xfs' && mounted(s, '/dev/md0', '/media/md0') && ranWith(log, 'mdadm', (argv) => mdadmAction(argv, 'detail'))),
    ],
  }),
  task({
    id: 'O-C01',
    source: 'original',
    project: 4,
    title: '原创综合实操一：新项目上线准备（项目2+3+4）',
    sourceRef: '原创题 · 综合实操',
    scenario: '为新项目创建组、用户、共享目录（SGID + ACL），用新用户验证写入，最后打包归档并清理原目录。',
    steps: [
      st('创建组 project_x（GID 3500）与用户 dev01（UID 3500、主组 project_x、Shell /bin/bash、注释 Project_Dev、家目录 /home/dev01）。', 'groupadd -g 3500 project_x\nuseradd -u 3500 -g project_x -s /bin/bash -c "Project_Dev" dev01'),
      st('为 dev01 设置初始密码 123456；用 chage 设置最短 2 天、最长 60 天、提前 7 天提醒。', 'echo "123456" | passwd --stdin dev01\nchage -m 2 -M 60 -W 7 dev01'),
      st('创建 /srv/project_x，属主 root:project_x，权限 2770（SGID）；写入 README.txt 内容 "Project X"；给 user2 追加读 ACL。', 'mkdir -p /srv/project_x\nchown root:project_x /srv/project_x\nchmod 2770 /srv/project_x\necho "Project X" > /srv/project_x/README.txt\nsetfacl -m u:user2:r /srv/project_x/README.txt'),
      st('用 su - dev01 切换身份，在 /srv/project_x 下创建 note.txt（验证组成员可写且文件属组继承 project_x），然后 exit 回到 root。', 'su - dev01\ntouch /srv/project_x/note.txt\nls -l /srv/project_x/note.txt\nexit'),
      st('把 /srv/project_x 打包压缩到 /tmp/project_x.tar.gz 并列出包内容，最后删除原目录 /srv/project_x。', 'tar -czvf /tmp/project_x.tar.gz /srv/project_x\ntar -tzvf /tmp/project_x.tar.gz\nrm -rf /srv/project_x'),
    ],
    checks: [
      ck('dev01：UID 3500、主组 project_x(3500)、Shell /bin/bash、注释 Project_Dev、家目录 /home/dev01', (s) => {
        const u = user(s, 'dev01');
        const g = group(s, 'project_x');
        return !!u && !!g && u.uid === 3500 && g.gid === 3500 && u.gid === 3500 && u.shell === '/bin/bash' && u.comment === 'Project_Dev' && u.home === '/home/dev01';
      }),
      ck('dev01 已设密码，密码策略为最短 2 / 最长 60 / 警告 7 天', (s) => {
        const u = user(s, 'dev01');
        return !!u && u.passwordSet && u.minDays === 2 && u.maxDays === 60 && u.warnDays === 7;
      }),
      ck('配置过共享目录权限 2770 与 user2 的读 ACL', (_s, log) =>
        rawIncludes(log, '2770') &&
        log.some((e) => e.argv[0] === 'chown' && e.argv.some((a) => /^root[:.]project_x$/.test(a))) &&
        log.some((e) => e.argv[0] === 'setfacl' && e.argv.join(' ').includes('user2'))),
      ck('dev01 身份下在共享目录创建过 note.txt', (_s, log) =>
        log.some((e) => e.argv[0] === 'su' && e.argv.includes('dev01')) &&
        ranWith(log, 'touch', (argv) => argv.join(' ').includes('note.txt'))),
      ck('归档 /tmp/project_x.tar.gz 含 README.txt 与 note.txt，原目录已删除', (s, log) =>
        exists(s, '/tmp/project_x.tar.gz') &&
        archiveHas(s, '/tmp/project_x.tar.gz', 'project_x/README.txt') &&
        archiveHas(s, '/tmp/project_x.tar.gz', 'project_x/note.txt') &&
        notExists(s, '/srv/project_x') &&
        ranWith(log, 'tar', (argv) => tarOptionLetters(argv).includes('t') && argv.join(' ').includes('project_x.tar.gz'))),
    ],
  }),
  task({
    id: 'O-C02',
    source: 'original',
    project: 5,
    title: '原创综合实操二：数据盘上线与备份（项目4+5）',
    sourceRef: '原创题 · 综合实操',
    scenario: '数据盘 /dev/sdd 分区、格式化、挂载、自动挂载、swap 激活；在数据盘上做目录权限、chattr +a、tar 备份，并重启验证。',
    steps: [
      st('对 /dev/sdd 分区：sdd1 10G（类型 83）、sdd2 2G（类型 82）。', 'fdisk /dev/sdd\nn → p → 1 → 回车 → +10G\nn → p → 2 → 回车 → +2G\nt → 2 → 82\nw'),
      st('格式化 sdd1 为 xfs；mkswap sdd2 并 swapon 激活。', 'mkfs.xfs /dev/sdd1\nmkswap /dev/sdd2\nswapon /dev/sdd2'),
      st('创建 /mnt/data 并挂载 sdd1；把 sdd1 与 swap 写入 /etc/fstab，执行 reboot 验证。', 'mkdir -p /mnt/data\nmount /dev/sdd1 /mnt/data\necho "/dev/sdd1 /mnt/data xfs defaults 0 0" >> /etc/fstab\necho "/dev/sdd2 swap swap defaults 0 0" >> /etc/fstab\nreboot'),
      st('创建 /mnt/data/backup 目录（权限 750），在其中创建 log.txt；给 log.txt 加只可追加属性 +a，并追加内容 "ok"。', 'mkdir -p /mnt/data/backup\nchmod 750 /mnt/data/backup\ntouch /mnt/data/backup/log.txt\nchattr +a /mnt/data/backup/log.txt\necho "ok" >> /mnt/data/backup/log.txt'),
      st('把 /mnt/data/backup 打包为 /tmp/backup.tar.gz 并列出包内容；再次执行 reboot，用 df -Th 与 free -h 验证自动挂载和 swap。', 'tar -czvf /tmp/backup.tar.gz /mnt/data/backup\ntar -tzvf /tmp/backup.tar.gz\nreboot\ndf -Th\nfree -h'),
    ],
    checks: [
      ck('sdd1 约 10G（fstype xfs），sdd2 约 2G 且类型 82', (s) => {
        const p1 = partitionOf(s, 'sdd', 1);
        const p2 = partitionOf(s, 'sdd', 2);
        return !!p1 && p1.typeId === '83' && p1.sizeMB >= 10230 && p1.sizeMB <= 10240 && fsType(s, '/dev/sdd1') === 'xfs' && !!p2 && p2.typeId === '82' && p2.sizeMB >= 2000 && p2.sizeMB <= 2048;
      }),
      ck('/dev/sdd1 已自动挂载到 /mnt/data（fstab 生效），sdd2 为活动 swap', (s) => fstabHas(s, '/dev/sdd1', '/mnt/data', 'xfs') && mounted(s, '/dev/sdd1', '/mnt/data') && swapActive(s, '/dev/sdd2')),
      ck('/mnt/data/backup 权限 750，log.txt 带 +a 属性且已追加 ok', (s) => hasMode(s, '/mnt/data/backup', '750') && attrHas(s, '/mnt/data/backup/log.txt', 'a') && (contentOf(s, '/mnt/data/backup/log.txt') ?? '').includes('ok')),
      ck('/tmp/backup.tar.gz 包含 backup/log.txt', (s, log) => exists(s, '/tmp/backup.tar.gz') && archiveHas(s, '/tmp/backup.tar.gz', 'backup/log.txt') && ranWith(log, 'tar', (argv) => tarOptionLetters(argv).includes('t'))),
      ck('执行过 reboot 并用 df -Th、free -h 验证', (_s, log) =>
        log.some((e) => e.argv[0] === 'reboot' || (e.argv[0] === 'shutdown' && e.argv.includes('-r'))) &&
        ranWith(log, 'df', (argv) => hasFlag(argv, 'T')) && ranWith(log, 'free', (argv) => hasFlag(argv, 'h'))),
    ],
  }),
];

void isDir;
void isFile;
void mountCheckUnused();
function mountCheckUnused(): void {
  void raidMemberState;
  void sizeOf;
  void userInGroup;
  void ownerIs;
}
