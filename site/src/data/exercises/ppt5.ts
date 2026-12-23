import type { TaskExercise } from '../../vm/types';
import {
  ck,
  exists,
  fstabHas,
  fstabQuotaEnabled,
  fsType,
  group,
  hasFlag,
  isDir,
  isFile,
  lvOf,
  mounted,
  partitionOf,
  partitionsOf,
  pvOf,
  quotaUsageOf,
  raidMemberState,
  raidOf,
  ran,
  ranWith,
  rawIncludes,
  sizeOf,
  swapActive,
  user,
  vgOf,
} from '../../vm/checks';
import { st, task } from './helpers';

export const ppt5: TaskExercise[] = [
  task({
    id: 'P5-01',
    project: 5,
    title: '课堂练习1：/dev/sdc 三主分区 + xfs/ext4 + 挂载',
    sourceRef: 'PPT 练习 · 项目5-1 P41-43 课堂练习1',
    needsCleanDisk: true,
    steps: [
      st('使用 lsblk 列出所有可用块设备，记录未分区的硬盘设备名称。', 'lsblk'),
      st('对 /dev/sdc 用 fdisk 创建三个主分区，每个 500MB。', 'fdisk /dev/sdc\nn → p → 1 → 回车 → +500M\nn → p → 2 → 回车 → +500M\nn → p → 3 → 回车 → +500M\nw'),
      st('格式化：前两个主分区为 XFS，最后一个为 Ext4。', 'mkfs.xfs /dev/sdc1\nmkfs.xfs /dev/sdc2\nmkfs.ext4 /dev/sdc3'),
      st('以自己名字命名的目录（示例 /phj）下创建 part1、part2、part3 子文件夹，把三个分区分别挂载进去。', 'mkdir -p /phj/part1 /phj/part2 /phj/part3\nmount /dev/sdc1 /phj/part1\nmount /dev/sdc2 /phj/part2\nmount /dev/sdc3 /phj/part3'),
      st('验证挂载：df -hT 或 lsblk。', 'df -hT'),
    ],
    checks: [
      ck('lsblk 查看过块设备', (_s, log) => ran(log, 'lsblk')),
      ck('/dev/sdc 有三个 500MB 主分区（sdc1~sdc3）', (s) => {
        const ps = partitionsOf(s, 'sdc');
        return [1, 2, 3].every((n) => {
          const p = ps.find((x) => x.number === n);
          return !!p && p.kind === 'primary' && Math.abs(p.sizeMB - 500) <= 2;
        });
      }),
      ck('sdc1、sdc2 为 xfs，sdc3 为 ext4', (s) => fsType(s, '/dev/sdc1') === 'xfs' && fsType(s, '/dev/sdc2') === 'xfs' && fsType(s, '/dev/sdc3') === 'ext4'),
      ck('三个分区已挂载到 /phj/part1~3', (s) => mounted(s, '/dev/sdc1', '/phj/part1') && mounted(s, '/dev/sdc2', '/phj/part2') && mounted(s, '/dev/sdc3', '/phj/part3')),
      ck('用 df -hT 验证了挂载', (_s, log) => ranWith(log, 'df', (argv) => hasFlag(argv, 'h') && hasFlag(argv, 'T'))),
    ],
  }),
  task({
    id: 'P5-02',
    project: 5,
    title: '课堂练习2：/dev/nvme0n2 全盘分区、格式化、挂载、fsck、删除',
    sourceRef: 'PPT 练习 · 项目5-1 P46-49 课堂练习2',
    needsCleanDisk: true,
    note: 'PPT 原稿答案第 5 步写作 sudo fdisk /dev/nvme0n2p1（应为 /dev/nvme0n2）；题干要求 xfs 而答案用 mkfs.ext4，两者均可（E-13）。',
    steps: [
      st('对 /dev/nvme0n2 用 fdisk 创建一个主分区，使用全部可用空间（分区为 /dev/nvme0n2p1）。', 'fdisk /dev/nvme0n2\nn → p → 1 → 回车 → 回车（全部空间）→ w'),
      st('用 mkfs 选择文件系统（xfs 或 ext4）格式化 /dev/nvme0n2p1。', 'mkfs.xfs /dev/nvme0n2p1    （或 mkfs.ext4 /dev/nvme0n2p1）'),
      st('创建挂载点 /mnt/newpart，挂载该分区，并复制一些文件进去模拟使用。', 'mkdir -p /mnt/newpart\nmount /dev/nvme0n2p1 /mnt/newpart\ncp /etc/host.conf /mnt/newpart/'),
      st('卸载分区并检查、自动修复文件系统错误。', 'umount /dev/nvme0n2p1\nfsck -a /dev/nvme0n2p1'),
      st('用 fdisk 删除 /dev/nvme0n2 上的分区（d → 1 → w）。', 'fdisk /dev/nvme0n2\nd → 1 → w'),
    ],
    checks: [
      ck('曾格式化 /dev/nvme0n2p1（xfs 或 ext4）', (_s, log) => ranWith(log, 'mkfs.xfs', (argv) => argv.includes('/dev/nvme0n2p1')) || ranWith(log, 'mkfs.ext4', (argv) => argv.includes('/dev/nvme0n2p1')) || ranWith(log, 'mkfs', (argv) => argv.join(' ').includes('/dev/nvme0n2p1'))),
      ck('挂载过 /dev/nvme0n2p1 到 /mnt/newpart 并复制了文件', (_s, log) => ranWith(log, 'mount', (argv) => argv.join(' ').includes('/dev/nvme0n2p1') && argv.join(' ').includes('/mnt/newpart')) && ranWith(log, 'cp', (argv) => argv.join(' ').includes('/mnt/newpart'))),
      ck('先卸载再执行 fsck -a', (_s, log) => ranWith(log, 'umount', (argv) => argv.join(' ').includes('nvme0n2p1')) && ranWith(log, 'fsck', (argv) => argv.join(' ').includes('/dev/nvme0n2p1'))),
      ck('/dev/nvme0n2 的分区已删除', (s) => partitionsOf(s, 'nvme0n2').length === 0),
    ],
  }),
  task({
    id: 'P5-03',
    project: 5,
    title: '课堂练习3：/dev/sdd 18G 数据 + 2G swap + fstab 自动挂载',
    sourceRef: 'PPT 练习 · 项目5-1 P57-59 课堂练习3',
    needsCleanDisk: true,
    steps: [
      st('用 fdisk 对 /dev/sdd 分区：/dev/sdd1 分配 18GB 用于数据存储；/dev/sdd2 分配 2GB 用于交换空间，并把第二分区类型改为 82。', 'fdisk /dev/sdd\nn → p → 1 → 回车 → +18G\nn → p → 2 → 回车 → +2G\nt → 2 → 82\nw'),
      st('用 mkfs 对 /dev/sdd1 格式化为 xfs。', 'mkfs.xfs /dev/sdd1'),
      st('对 /dev/sdd2 使用 mkswap 设置交换空间，swapon 激活，再用 free 查看。', 'mkswap /dev/sdd2\nswapon /dev/sdd2\nfree -h'),
      st('创建挂载点 /mnt/data_store，把 /dev/sdd1 挂载上去，并用 df / du 查看空间占用。', 'mkdir -p /mnt/data_store\nmount /dev/sdd1 /mnt/data_store\ndf -h\ndu -sh /mnt/data_store'),
      st('编辑 /etc/fstab 添加一行，确保重启后自动挂载；重启系统验证。', 'echo "/dev/sdd1 /mnt/data_store xfs defaults 0 0" >> /etc/fstab\nreboot\ndf -h'),
    ],
    checks: [
      ck('/dev/sdd1 约 18GB 且为 xfs', (s) => {
        const p = partitionOf(s, 'sdd', 1);
        return !!p && p.sizeMB >= 18000 && fsType(s, '/dev/sdd1') === 'xfs';
      }),
      ck('/dev/sdd2 约 2GB 且类型为 82（Linux swap）', (s) => {
        const p = partitionOf(s, 'sdd', 2);
        return !!p && p.typeId === '82' && p.sizeMB >= 2000 && p.sizeMB <= 2048;
      }),
      ck('swap 已激活（free -h 能看到交换空间）', (s, log) => swapActive(s, '/dev/sdd2') && ranWith(log, 'free', (argv) => argv.includes('-h'))),
      ck('/dev/sdd1 已挂载到 /mnt/data_store', (s, log) => mounted(s, '/dev/sdd1', '/mnt/data_store') && ran(log, 'df') && ran(log, 'du')),
      ck('/etc/fstab 已写入自动挂载并重启验证', (s, log) => fstabHas(s, '/dev/sdd1', '/mnt/data_store', 'xfs') && log.some((e) => e.argv[0] === 'reboot' || (e.argv[0] === 'shutdown' && e.argv.includes('-r')))),
    ],
  }),
  task({
    id: 'P5-04',
    project: 5,
    title: '课堂练习4：sda~sdd 各 500MB 分区 + 1GB swapfile + fstab',
    sourceRef: 'PPT 练习 · 项目5-1 P61-62 课堂练习4',
    needsCleanDisk: true,
    scenario: '对 /dev/sda、/dev/sdb、/dev/sdc、/dev/sdd 各执行分区，创建 sda1~sdd1（各 500MB，类型 83）。',
    steps: [
      st('用 fdisk 分别对 /dev/sda、/dev/sdb、/dev/sdc、/dev/sdd 创建 500MB 主分区（类型 83），用 lsblk 验证。', 'fdisk /dev/sda → n → p → 1 → 回车 → +500M → w\n（sdb、sdc、sdd 同样操作）\nlsblk'),
      st('用 mkfs.ext4 格式化四个分区；创建挂载点 /mnt/sda1~sdd1 并挂载。', 'mkfs.ext4 /dev/sda1\nmkfs.ext4 /dev/sdb1\nmkfs.ext4 /dev/sdc1\nmkfs.ext4 /dev/sdd1\nmkdir -p /mnt/sda1 /mnt/sdb1 /mnt/sdc1 /mnt/sdd1\nmount /dev/sda1 /mnt/sda1 && mount /dev/sdb1 /mnt/sdb1 && mount /dev/sdc1 /mnt/sdc1 && mount /dev/sdd1 /mnt/sdd1'),
      st('用 df -Th 查看磁盘空间；在挂载的分区上创建文件和目录，用 du -sh 检查占用。', 'df -Th\ntouch /mnt/sda1/test.txt\ndu -sh /mnt/sda1'),
      st('编辑 /etc/fstab，为四个分区添加自动挂载配置。', 'echo "/dev/sda1 /mnt/sda1 ext4 defaults 0 0" >> /etc/fstab\necho "/dev/sdb1 /mnt/sdb1 ext4 defaults 0 0" >> /etc/fstab\necho "/dev/sdc1 /mnt/sdc1 ext4 defaults 0 0" >> /etc/fstab\necho "/dev/sdd1 /mnt/sdd1 ext4 defaults 0 0" >> /etc/fstab'),
      st('卸载一个分区，对其执行 fsck 检查。', 'umount /dev/sdd1\nfsck -a /dev/sdd1'),
      st('用 dd 创建 1GB 的交换文件 /swapfile，用 mkswap 设置为交换空间并 swapon 激活，最后 free -h 查看。', 'dd if=/dev/zero of=/swapfile bs=1M count=1024\nmkswap /swapfile\nswapon /swapfile\nfree -h'),
    ],
    checks: [
      ck('sda1~sdd1 均已创建（各 500MB）并格式化为 ext4', (s) =>
        ['sda', 'sdb', 'sdc', 'sdd'].every((d) => {
          const p = partitionOf(s, d, 1);
          return !!p && Math.abs(p.sizeMB - 500) <= 2 && p.fstype === 'ext4';
        })),
      ck('/etc/fstab 已为四个分区写入自动挂载', (s) =>
        ['sda1', 'sdb1', 'sdc1', 'sdd1'].every((p) => fstabHas(s, `/dev/${p}`, `/mnt/${p}`, 'ext4'))),
      ck('用 df -Th 与 du 检查过空间，且执行过 fsck', (_s, log) => ranWith(log, 'df', (argv) => hasFlag(argv, 'T')) && ran(log, 'du') && ran(log, 'fsck')),
      ck('/swapfile 为 1GB 且已激活为交换空间', (s, log) => sizeOf(s, '/swapfile') === 1024 * 1024 * 1024 && swapActive(s, '/swapfile') && ranWith(log, 'dd', (argv) => argv.join(' ').includes('/swapfile') && argv.join(' ').includes('1024'))),
    ],
  }),
  task({
    id: 'P5-05',
    project: 5,
    title: '课堂练习5：软 RAID5 创建、挂载、故障恢复、停止',
    sourceRef: 'PPT 练习 · 项目5-2 P26-28 课堂练习5',
    needsCleanDisk: true,
    note: 'PPT 原稿步骤②要求分区类型 83（任务5-3 用 fd，见 E-18，本站两者均接受）；参考答案⑥的 umount /mnt/raid 应为 /mnt/raid5（E-20）。',
    steps: [
      st('了解 RAID 概念：RAID 把多块磁盘组合成逻辑单元，提高冗余性、可靠性或性能；常见级别 0/1/3/5。', '概念题：RAID5 至少 3 块盘，允许坏 1 块盘；RAID0 速度快但无冗余；RAID1 镜像。'),
      st('用 fdisk 创建三块容量相同（500MB）、分区类型相同（83，或 fd）的分区，例如 /dev/sda1、/dev/sdb1、/dev/sdc1。', 'fdisk /dev/sda → n → p → 1 → 回车 → +500M → t → 1 → 83 → w\n（sdb、sdc 同样操作）'),
      st('用 mdadm 创建 RAID5 设备 /dev/md0，在该设备上创建 xfs 文件系统，并用 mdadm --detail 查看状态。', 'mdadm --create /dev/md0 --level=5 --raid-devices=3 /dev/sda1 /dev/sdb1 /dev/sdc1\nmkfs.xfs /dev/md0\nmdadm --detail /dev/md0'),
      st('创建挂载点 /mnt/raid5，挂载 /dev/md0 并在其中创建一些测试文件。', 'mkdir -p /mnt/raid5\nmount /dev/md0 /mnt/raid5\ntouch /mnt/raid5/test.txt\nls /mnt/raid5'),
      st('模拟故障恢复：把 /dev/sda1 标记为故障并移除；再创建新分区 /dev/sdd1（500MB）并通过 --add 加入 /dev/md0，最后 --detail 查看。', 'mdadm /dev/md0 --fail /dev/sda1\nmdadm /dev/md0 --remove /dev/sda1\nfdisk /dev/sdd → n → p → 1 → 回车 → +500M → w\nmdadm --manage /dev/md0 --add /dev/sdd1\nmdadm --detail /dev/md0'),
      st('停止 RAID 设备：先卸载 /mnt/raid5，再 mdadm -S /dev/md0。', 'umount /mnt/raid5\nmdadm -S /dev/md0'),
    ],
    checks: [
      ck('创建了 3 个 500MB 分区（类型 83 或 fd）', (s) => ['/dev/sda1', '/dev/sdb1', '/dev/sdc1'].every((d) => {
        const disk = d.slice(5, 8);
        const p = partitionOf(s, disk, 1);
        return !!p && Math.abs(p.sizeMB - 500) <= 2 && (p.typeId === '83' || p.typeId === 'fd');
      })),
      ck('mdadm --create 创建了 RAID5（3 活动盘）', (_s, log) => ranWith(log, 'mdadm', (argv) => argv.includes('--create') && argv.join(' ').includes('--level=5') && argv.join(' ').includes('--raid-devices=3'))),
      ck('在 /dev/md0 上创建 xfs 并挂载到 /mnt/raid5', (_s, log) => ranWith(log, 'mkfs.xfs', (argv) => argv.includes('/dev/md0')) && ranWith(log, 'mount', (argv) => argv.join(' ').includes('/dev/md0') && argv.join(' ').includes('/mnt/raid5'))),
      ck('完成了 fail → remove → add 故障恢复', (s, log) =>
        ranWith(log, 'mdadm', (argv) => argv.includes('--fail')) &&
        ranWith(log, 'mdadm', (argv) => argv.includes('--remove')) &&
        ranWith(log, 'mdadm', (argv) => argv.includes('--add')) &&
        raidMemberState(s, 'md0', '/dev/sda1') === 'removed' &&
        raidMemberState(s, 'md0', '/dev/sdd1') === 'active'),
      ck('已卸载并停止 RAID（mdadm -S）', (s, log) => raidOf(s, 'md0')?.state === 'stopped' && log.some((e) => e.argv[0] === 'mdadm' && (e.argv.includes('-S') || e.argv.includes('--stop')))),
    ],
  }),
  task({
    id: 'P5-06',
    project: 5,
    title: '任务5-4 软RAID企业案例：5 个约 1GB 分区组 RAID5（含 1 备用）',
    sourceRef: 'PPT 练习 · 项目5-2 P24-25 任务5-4',
    needsCleanDisk: true,
    note: 'PPT 未给出详细步骤（“与任务5-3 极为相似，不再赘述”）；参考答案按任务5-3 流程补全。',
    scenario: '利用 5 个大小相同的分区（每个约 1GB）组成 RAID5，其中 1 个分区为备用分区（spare）；挂载到 /mnt/raid 目录。',
    steps: [
      st('在 5 块硬盘上各创建 1 个约 1GB 的主分区（示例：/dev/sda1、/dev/sdb1、/dev/sdc1、/dev/sdd1、/dev/nvme0n2p1，类型 83 或 fd）。', '对每块盘：fdisk /dev/sdX → n → p → 1 → 回车 → +1G → w\n（类型可保持 83，或 t 改为 fd）'),
      st('用 mdadm 创建 RAID5：4 个活动盘 + 1 个备用盘，设备为 /dev/md0。', 'mdadm --create /dev/md0 --level=5 --raid-devices=4 --spare-devices=1 /dev/sda1 /dev/sdb1 /dev/sdc1 /dev/sdd1 /dev/nvme0n2p1'),
      st('为 /dev/md0 创建 xfs 文件系统。', 'mkfs.xfs /dev/md0'),
      st('创建挂载点 /mnt/raid，挂载 /dev/md0，并用 mdadm --detail 确认 4 活动 + 1 备用。', 'mkdir -p /mnt/raid\nmount /dev/md0 /mnt/raid\nmdadm --detail /dev/md0'),
    ],
    checks: [
      ck('创建了 5 个约 1GB 的分区', (s) => {
        const devs = [['sda', 1], ['sdb', 1], ['sdc', 1], ['sdd', 1], ['nvme0n2', 1]] as [string, number][];
        return devs.every(([d, n]) => {
          const p = partitionOf(s, d, n);
          return !!p && p.sizeMB >= 1000 && p.sizeMB <= 1024;
        });
      }),
      ck('/dev/md0 为 RAID5，4 个活动盘 + 1 个备用盘', (s) => {
        const arr = raidOf(s, 'md0');
        if (!arr) return false;
        const active = arr.members.filter((m) => m.state === 'active').length;
        const spare = arr.members.filter((m) => m.state === 'spare').length;
        return arr.level === 5 && arr.raidDevices === 4 && active === 4 && spare === 1;
      }),
      ck('/dev/md0 已格式化为 xfs 并挂载到 /mnt/raid', (s, log) => fsType(s, '/dev/md0') === 'xfs' && mounted(s, '/dev/md0', '/mnt/raid') && ranWith(log, 'mdadm', (argv) => argv.includes('--detail'))),
    ],
  }),
  task({
    id: 'P5-07',
    project: 5,
    title: '项目实录·文件系统管理实训：主分区 + 扩展分区 + 逻辑分区（vfat/ext3）',
    sourceRef: 'PPT 练习 · 项目5-2 P30 项目实录 文件系统管理',
    needsCleanDisk: true,
    steps: [
      st('用 fdisk 对 /dev/sdb 新建 /dev/sdb1 主分区（500MB）和 /dev/sdb2 扩展分区（使用剩余空间），并在扩展分区中新建逻辑分区 /dev/sdb5（500MB）。', 'fdisk /dev/sdb\nn → p → 1 → 回车 → +500M\nn → e → 2 → 回车 → 回车（剩余空间）\nn → l → 回车 → +500M\nw'),
      st('用 mkfs 分别为 /dev/sdb1 创建 vfat、为 /dev/sdb5 创建 ext3 文件系统。', 'mkfs.vfat /dev/sdb1\nmkfs.ext3 /dev/sdb5'),
      st('用 fsck 命令检查这两个文件系统。', 'fsck -a /dev/sdb1\nfsck -a /dev/sdb5'),
      st('创建挂载点并把两个文件系统挂载到系统上（如 /mnt/vfat、/mnt/ext3）。', 'mkdir -p /mnt/vfat /mnt/ext3\nmount /dev/sdb1 /mnt/vfat\nmount /dev/sdb5 /mnt/ext3\ndf -Th'),
    ],
    checks: [
      ck('/dev/sdb1 为主分区（vfat），/dev/sdb2 为扩展分区', (s) => {
        const p1 = partitionOf(s, 'sdb', 1);
        const p2 = partitionOf(s, 'sdb', 2);
        return !!p1 && p1.kind === 'primary' && p1.fstype === 'vfat' && !!p2 && p2.kind === 'extended';
      }),
      ck('/dev/sdb5 为逻辑分区且为 ext3', (s) => {
        const p5 = partitionOf(s, 'sdb', 5);
        return !!p5 && p5.kind === 'logical' && p5.fstype === 'ext3';
      }),
      ck('对 sdb1 与 sdb5 执行过 fsck', (_s, log) => ranWith(log, 'fsck', (argv) => argv.includes('/dev/sdb1')) && ranWith(log, 'fsck', (argv) => argv.includes('/dev/sdb5'))),
      ck('两个文件系统均已挂载', (s) => (mounted(s, '/dev/sdb1', '/mnt/vfat') && mounted(s, '/dev/sdb5', '/mnt/ext3')) || (mounted(s, '/dev/sdb1') && mounted(s, '/dev/sdb5'))),
    ],
  }),
  task({
    id: 'P5-08',
    project: 5,
    title: '任务5-6 硬盘配额企业案例（xfs）',
    sourceRef: 'PPT 练习 · 项目5-3 P17-29 任务5-6（选修）',
    elective: true,
    scenario: '5 个员工账号 myquota1~myquota5，密码均为 password，初始组均为 myquotagrp；每个用户硬盘容量 hard 300MB、soft 250MB，文件数不限；组 myquotagrp 最多 1GB；超过 soft 后有 14 天宽限期。',
    note: 'PPT 原稿：1GB=1048576Bytes 有误（E-21）；myquotal 应为 myquota1（E-22）；fstab 中 uquota 与 mount 输出 usrquota 等价（E-25）。edquota -g 的 blocks 以 1KB 块计：soft 900000、hard 1048576。',
    steps: [
      st('创建组 myquotagrp；创建 5 个用户 myquota1~myquota5，初始组 myquotagrp，密码均为 password（可用 vim 写 addaccount.sh 再 sh 执行，或逐条命令）。', 'vim ~/addaccount.sh   # 写入如下脚本\n#!/bin/bash\ngroupadd myquotagrp\nfor username in myquota1 myquota2 myquota3 myquota4 myquota5\ndo\n    useradd -g myquotagrp $username\n    echo "password" | passwd --stdin $username\ndone\nsh ~/addaccount.sh'),
      st('确认 /home 是独立分区并查看当前是否启用配额。', 'df -h /home\nmount | grep home'),
      st('用 vim 编辑 /etc/fstab，在 /home 行的挂载选项加入 uquota,grpquota（defaults → defaults,uquota,grpquota），保存后 reboot，再用 mount | grep home 确认出现 usrquota,grpquota。', 'vim /etc/fstab\nreboot\nmount | grep home'),
      st('为 /home 增加其他用户写权限，保证用户能正常写入数据。', 'chmod -Rf o+w /home'),
      st('用 xfs_quota 设置 myquota1 的配额：block 软限制 250MB、硬限制 300MB，inode 不限制；再查看报告。', "xfs_quota -x -c 'limit bsoft=250m bhard=300m isoft=0 ihard=0 myquota1' /home\nxfs_quota -x -c report /home"),
      st('用 edquota -p 把 myquota1 的配额复制给 myquota2~myquota5；用 edquota -g myquotagrp 设置组配额（blocks soft=900000、hard=1048576，inode 为 0/0）；用 edquota -t 把宽限期改为 14 天。', 'edquota -p myquota1 -u myquota2\nedquota -p myquota1 -u myquota3\nedquota -p myquota1 -u myquota4\nedquota -p myquota1 -u myquota5\nedquota -g myquotagrp    # 依次输入：900000、1048576、0、0\nedquota -t               # Block grace 输入 14，Inode grace 回车保持 7'),
      st('用 repquota 查看 /dev/nvme0n1p2 的配额报表。', 'repquota /dev/nvme0n1p2'),
      st('测试：su - myquota1，用 dd 写入 200MB 的 file1（成功），再写入 200MB 的 file2（超出硬盘限额，只能部分写入），然后 exit。', 'su - myquota1\ndd if=/dev/zero of=file1 count=1 bs=200M\ndd if=/dev/zero of=file2 count=1 bs=200M\nexit'),
    ],
    checks: [
      ck('myquotagrp 组与 myquota1~5 已创建（初始组 myquotagrp、密码已设）', (s) => {
        const g = group(s, 'myquotagrp');
        if (!g) return false;
        return [1, 2, 3, 4, 5].every((i) => {
          const u = user(s, `myquota${i}`);
          return !!u && u.gid === g.gid && u.passwordSet;
        });
      }),
      ck('/etc/fstab 已给 /home 加 uquota,grpquota，重启后配额生效', (s) => fstabQuotaEnabled(s) && s.quotas.enabled),
      ck('myquota1 配额 bsoft=250MB、bhard=300MB，并已复制给 2~5', (s) => {
        const u1 = s.quotas.userQuotas.myquota1;
        if (!u1 || u1.bsoftKB !== 250 * 1024 || u1.bhardKB !== 300 * 1024) return false;
        return [2, 3, 4, 5].every((i) => {
          const u = s.quotas.userQuotas[`myquota${i}`];
          return !!u && u.bsoftKB === 250 * 1024 && u.bhardKB === 300 * 1024;
        });
      }),
      ck('组 myquotagrp 配额 soft=900000、hard=1048576（1KB 块）', (s) => {
        const g = s.quotas.groupQuotas.myquotagrp;
        return !!g && g.bsoftKB === 900000 && g.bhardKB === 1048576;
      }),
      ck('宽限期已改为 14 天', (s) => s.quotas.graceDays.block === 14),
      ck('myquota1 成功写入 200MB 的 file1', (s) => sizeOf(s, '/home/myquota1/file1') === 200 * 1024 * 1024),
      ck('file2 触发“超出硬盘限额”，只写入了部分', (s, log) => {
        const sz = sizeOf(s, '/home/myquota1/file2');
        const tried = log.some((e) => e.argv[0] === 'dd' && e.argv.join(' ').includes('file2'));
        return tried && (sz === null || sz < 200 * 1024 * 1024);
      }),
      ck('用 repquota 查看过配额报表', (_s, log) => ran(log, 'repquota') || rawIncludes(log, 'repquota')),
    ],
  }),
  task({
    id: 'P5-09',
    project: 5,
    title: '项目实录·LVM 实训：/dev/sdb1~4 → PV/VG/LV → 挂载',
    sourceRef: 'PPT 练习 · 项目5-3 P32 项目实录 LVM（选修）',
    elective: true,
    needsCleanDisk: true,
    steps: [
      st('用 fdisk 在 /dev/sdb 上新建 /dev/sdb1~sdb4 四个 LVM 类型分区（每个 500MB，类型 8e）。', 'fdisk /dev/sdb\nn → p → 1 → 回车 → +500M → n → p → 2 → 回车 → +500M → n → p → 3 → 回车 → +500M → n → p → 4 → 回车 → +500M\nt → 1 → 8e → t → 2 → 8e → t → 3 → 8e → t → 4 → 8e\nw'),
      st('在四个分区上创建物理卷。', 'pvcreate /dev/sdb1 /dev/sdb2 /dev/sdb3 /dev/sdb4'),
      st('创建卷组 vg0（包含 4 个物理卷）；在 vg0 上创建逻辑卷 lv0（100MB）。', 'vgcreate vg0 /dev/sdb1 /dev/sdb2 /dev/sdb3 /dev/sdb4\nlvcreate -L 100M -n lv0 vg0'),
      st('为逻辑卷创建 xfs 文件系统，创建 /mnt/lv0 并挂载，最后用 lsblk 查看。', 'mkfs.xfs /dev/vg0/lv0\nmkdir -p /mnt/lv0\nmount /dev/vg0/lv0 /mnt/lv0\nlsblk'),
    ],
    checks: [
      ck('/dev/sdb1~sdb4 均为 500MB、类型 8e', (s) => [1, 2, 3, 4].every((n) => {
        const p = partitionOf(s, 'sdb', n);
        return !!p && p.typeId === '8e' && Math.abs(p.sizeMB - 500) <= 2;
      })),
      ck('四个分区均已成为 physcial volume 并加入卷组 vg0', (s) => [1, 2, 3, 4].every((n) => pvOf(s, `/dev/sdb${n}`)?.vg === 'vg0') && !!vgOf(s, 'vg0')),
      ck('逻辑卷 lv0（100MB，xfs）存在并挂载到 /mnt/lv0', (s) => {
        const lv = lvOf(s, 'vg0', 'lv0');
        return !!lv && lv.sizeMB === 100 && lv.fstype === 'xfs' && mounted(s, '/dev/vg0/lv0', '/mnt/lv0');
      }),
      ck('用 lsblk 查看了结果', (_s, log) => ran(log, 'lsblk')),
    ],
  }),
  task({
    id: 'P5-10',
    project: 5,
    title: '项目实录·RAID5 实训：4 块 SCSI 硬盘创建 RAID5',
    sourceRef: 'PPT 练习 · 项目5-3 P33-34 项目实录 动态硬盘管理（选修）',
    elective: true,
    needsCleanDisk: true,
    scenario: '使用 4 块 SCSI 硬盘创建 RAID5 卷实现容错（本站模拟环境：/dev/sda、/dev/sdb、/dev/sdc、/dev/sdd）。',
    steps: [
      st('在 4 块 SCSI 硬盘上各创建 1 个 500MB 主分区，类型 fd（Linux raid autodetect）。', '对 sda、sdb、sdc、sdd：fdisk /dev/sdX → n → p → 1 → 回车 → +500M → t → 1 → fd → w'),
      st('用 mdadm 创建 RAID5：3 个活动盘 + 1 个备用盘，设备 /dev/md0，并创建 xfs 文件系统。', 'mdadm --create /dev/md0 --level=5 --raid-devices=3 --spare-devices=1 /dev/sda1 /dev/sdb1 /dev/sdc1 /dev/sdd1\nmkfs.xfs /dev/md0\nmdadm --detail /dev/md0'),
      st('创建挂载点 /media/md0 并挂载 /dev/md0。', 'mkdir -p /media/md0\nmount /dev/md0 /media/md0\ndf -Th /media/md0'),
    ],
    checks: [
      ck('4 个分区的类型均为 fd', (s) => ['sda', 'sdb', 'sdc', 'sdd'].every((d) => partitionOf(s, d, 1)?.typeId === 'fd')),
      ck('/dev/md0 为 RAID5（3 活动 + 1 备用）', (s) => {
        const arr = raidOf(s, 'md0');
        if (!arr) return false;
        return arr.level === 5 && arr.members.filter((m) => m.state === 'active').length === 3 && arr.members.filter((m) => m.state === 'spare').length === 1;
      }),
      ck('/dev/md0 为 xfs 且已挂载到 /media/md0', (s) => fsType(s, '/dev/md0') === 'xfs' && mounted(s, '/dev/md0', '/media/md0')),
    ],
  }),
];

void exists;
void isDir;
void isFile;
void quotaUsageOf;
void group;
