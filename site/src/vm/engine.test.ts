import { describe, it, expect } from 'vitest';
import { createInitialState } from './base';
import { VmSession } from './engine';
import { contentOf, exists, hasMode, mounted, raidOf, lvOf, swapActive } from './checks';

function mk() {
  const session = new VmSession(createInitialState());
  const run = (line: string) => session.execute(line);
  const lines = (arr: string[]) => arr.map((l) => run(l).output).join('\n');
  return { session, s: session.state, run, lines };
}

describe('基础命令：文件/查看/重定向/管道', () => {
  it('echo 重定向、cat、管道', () => {
    const { run, lines, s } = mk();
    run('echo "This is file1!" > file1');
    expect(contentOf(s, '/root/file1')).toBe('This is file1!\n');
    expect(run('cat file1').output).toBe('This is file1!');
    const out = run('cat /etc/passwd | grep root').output;
    expect(out).toContain('root:x:0:0:root:/root:/bin/bash');
    run('echo "second" >> file1');
    expect(contentOf(s, '/root/file1')).toBe('This is file1!\nsecond\n');
    expect(run('head -n 5 /etc/profile').output.split('\n').length).toBe(5);
    expect(run('tail -n 3 /etc/passwd').output).toContain('testuser');
    expect(run('grep "^admin:" /etc/passwd').output).toContain('admin:x:1000:1000');
  });

  it('cd/pwd/相对路径 与特殊目录', () => {
    const { run, s } = mk();
    run('cd /etc');
    expect(s.cwd).toBe('/etc');
    expect(run('pwd').output).toBe('/etc');
    run('cd ../var/log');
    expect(s.cwd).toBe('/var/log');
    run('cd -');
    expect(s.cwd).toBe('/etc');
    run('cd');
    expect(s.cwd).toBe('/root');
    expect(run('cd /notexist').ok).toBe(false);
  });

  it('mkdir -p / rmdir / cp / mv / rm', () => {
    const { run, s, lines } = mk();
    run('mkdir dir1');
    run('mkdir dir2/subdir2');
    expect(exists(s, '/root/dir2/subdir2')).toBe(false); // 无 -p 失败
    run('mkdir -p dir2/subdir2');
    expect(exists(s, '/root/dir2/subdir2')).toBe(true);
    expect(run('rmdir dir2').ok).toBe(false);
    run('rmdir -p dir2/subdir2');
    expect(exists(s, '/root/dir2')).toBe(false);
    run('mkdir MyProjects');
    run('mkdir MyProjects/ProjectA');
    run('echo "Welcome to MyProjects" > MyProjects/README.txt');
    run('cp MyProjects/README.txt MyProjects/ProjectA');
    expect(contentOf(s, '/root/MyProjects/ProjectA/README.txt')).toContain('Welcome');
    expect(run('cp /etc MyProjects').ok).toBe(false);
    run('cp -r /etc MyProjects/etc_copy');
    expect(exists(s, '/root/MyProjects/etc_copy/passwd')).toBe(true);
    run('mv MyProjects/ProjectA MyProjects/ProjectB');
    expect(exists(s, '/root/MyProjects/ProjectB/README.txt')).toBe(true);
    expect(run('rm MyProjects').ok).toBe(false);
    run('rm -rf MyProjects');
    expect(exists(s, '/root/MyProjects')).toBe(false);
    lines(['pwd']);
  });

  it('touch -d、mv 改名、rm -f、rpm -qf、whereis', () => {
    const { run, s } = mk();
    run('touch test_file');
    run('touch -d 20260808 test_file');
    const n = (s.fs.children.root as { children: Record<string, { mtimeDays: number; mtimeLabel?: string }> }).children.test_file;
    expect(n.mtimeDays).toBeGreaterThan(0);
    expect(n.mtimeLabel).toContain('2026年 8月 8日');
    run('mv test_file backup_file');
    run('mv backup_file /tmp/');
    expect(exists(s, '/tmp/backup_file')).toBe(true);
    run('rm -f /tmp/backup_file');
    expect(exists(s, '/tmp/backup_file')).toBe(false);
    expect(run('rpm -qf /etc/passwd').output).toContain('setup-2.12.2');
    expect(run('whereis rpm').output).toContain('/usr/bin/rpm');
  });
});

describe('find / grep / tar', () => {
  it('find 与 grep', () => {
    const { run, s } = mk();
    const out = run('find /etc -name "*.conf"').output;
    expect(out).toContain('/etc/man_db.conf');
    expect(out).toContain('/etc/host.conf');
    expect(run('find . -type d').output).toContain('.');
    run('grep -v "^#" /etc/man_db.conf | grep -v "^$" > man_db.bak');
    const bak = contentOf(s, '/root/man_db.bak')!;
    expect(bak).not.toContain('#');
    expect(bak).toContain('MANDATORY_MANPATH');
    const filtered = run('grep -v "^#" /etc/ssh/sshd_config | grep -v "^$"').output;
    expect(filtered).toContain('Port 22');
    expect(filtered).not.toContain('#');
    // find -mtime +5 -exec rm
    run('find /tmp -type f -mtime +5 -exec rm {} \\;');
    expect(exists(s, '/tmp/old_install.log')).toBe(false);
    expect(exists(s, '/tmp/core.dump')).toBe(false);
    expect(exists(s, '/tmp/notes.tmp')).toBe(true);
    expect(run('grep -2 root /etc/passwd').output).toContain('root:x:0:0');
    expect(run('grep "^admin:" /etc/passwd').output).toContain('admin:x:1000');
  });

  it('tar 打包、查看、解压', () => {
    const { run, s } = mk();
    run('mkdir my_config');
    run('touch my_config/sys.conf my_config/net.conf');
    expect(run('tar -czvf config_bak.tar.gz my_config').output).toContain('my_config/sys.conf');
    expect(exists(s, '/root/config_bak.tar.gz')).toBe(true);
    expect(run('tar -tzvf config_bak.tar.gz').output).toContain('my_config/net.conf');
    run('rm -rf my_config');
    expect(exists(s, '/root/my_config')).toBe(false);
    run('tar -xzvf config_bak.tar.gz');
    expect(exists(s, '/root/my_config/sys.conf')).toBe(true);
    run('mkdir -p /tmp/out');
    run('tar -xzvf config_bak.tar.gz -C /tmp/out');
    expect(exists(s, '/tmp/out/my_config/net.conf')).toBe(true);
  });
});

describe('用户与组', () => {
  it('useradd / passwd / chage / usermod / id / su / userdel', () => {
    const { session, run, s } = mk();
    run('groupadd -g 2024 example_group');
    run('useradd -u 2024 -g example_group -d /home/example -s /bin/bash user_example');
    expect(s.users.user_example).toBeTruthy();
    expect(s.users.user_example.uid).toBe(2024);
    expect(s.users.user_example.gid).toBe(2024);
    expect(run('cat /etc/passwd').output).toContain('user_example:x:2024:2024::/home/example:/bin/bash');
    expect(exists(s, '/home/example')).toBe(true);
    expect(run('cat /etc/shadow').output).toContain('user_example:!!');
    const p = run('echo "Start2024!" | passwd --stdin user_example');
    expect(p.output).toContain('成功更新');
    expect(s.users.user_example.passwordSet).toBe(true);
    run('chage -m 10 -M 90 -W 7 user_example');
    expect(s.users.user_example.minDays).toBe(10);
    expect(s.users.user_example.maxDays).toBe(90);
    run('chage -l user_example');
    run('passwd -l user_example');
    expect(s.users.user_example.locked).toBe(true);
    run('passwd -u user_example');
    expect(s.users.user_example.locked).toBe(false);
    run('su - user_example');
    expect(s.currentUser).toBe('user_example');
    expect(run('whoami').output).toBe('user_example');
    expect(session.getPrompt()).toContain('[user_example@Server01 ~]$');
    run('exit');
    expect(s.currentUser).toBe('root');
    run('userdel -r user_example');
    expect(s.users.user_example).toBeUndefined();
    expect(exists(s, '/home/example')).toBe(false);
    run('groupdel example_group');
    expect(s.groups.example_group).toBeUndefined();
  });

  it('usermod -aG / -d -m / -L / -U 与 groupdel 限制', () => {
    const { run, s } = mk();
    run('groupadd project_x');
    run('useradd tom');
    run('passwd --stdin tom');
    expect(s.users.tom.passwordSet).toBe(false);
    run('echo "123456" | passwd --stdin tom');
    run('usermod -c "Senior_Developer" -u 3005 tom');
    expect(s.users.tom.comment).toBe('Senior_Developer');
    expect(s.users.tom.uid).toBe(3005);
    run('usermod -s /sbin/nologin tom');
    expect(s.users.tom.shell).toBe('/sbin/nologin');
    run('echo hi > /home/tom/a.txt');
    run('usermod -d /var/tom -m tom');
    expect(s.users.tom.home).toBe('/var/tom');
    expect(exists(s, '/var/tom/a.txt')).toBe(true);
    expect(exists(s, '/home/tom/a.txt')).toBe(false);
    run('usermod -aG project_x tom');
    expect(s.groups.project_x.members).toContain('tom');
    run('usermod -G root tom');
    expect(s.groups.project_x.members).not.toContain('tom');
    run('usermod -aG project_x tom');
    run('usermod -L tom');
    expect(s.users.tom.locked).toBe(true);
    run('usermod -U tom');
    expect(s.users.tom.locked).toBe(false);
    run('id tom');
    expect(run('id tom').output).toContain('uid=3005(tom)');
    expect(run('groupdel tom').ok).toBe(false);
    run('userdel -r tom');
    run('groupdel project_x');
    expect(s.groups.project_x).toBeUndefined();
  });

  it('综合：gpasswd 与 /etc/group', () => {
    const { run, s } = mk();
    run('groupadd developers');
    run('useradd -u 6001 -G developers -d /home/bob -s /bin/bash bob');
    expect(run('cat /etc/group').output).toContain('developers:x:');
    expect(run('cat /etc/group').output).toContain('bob');
    run('groupadd testers');
    run('usermod -aG testers bob');
    expect(run('id bob').output).toContain('developers');
    expect(run('id bob').output).toContain('testers');
    run('gpasswd -a bobby testers');
    expect(s.groups.testers.members).toContain('bobby');
  });
});

describe('权限与属性', () => {
  it('chmod 数字/符号、umask', () => {
    const { run, s } = mk();
    run('touch /etc/file');
    run('chmod 664 /etc/file');
    expect(hasMode(s, '/etc/file', '664')).toBe(true);
    expect(run('ls -l /etc/file').output).toContain('-rw-rw-r--');
    run('chmod u=rwx,go=rx /root/.bashrc');
    expect(hasMode(s, '/root/.bashrc', '755')).toBe(true);
    run('chmod u+s /etc/file');
    expect(run('ls -l /etc/file').output).toContain('-rwSrw-r--');
    run('umask 002');
    run('touch test3');
    run('mkdir test4');
    expect(hasMode(s, '/root/test3', '664')).toBe(true);
    expect(hasMode(s, '/root/test4', '775')).toBe(true);
    run('umask 027');
    run('touch f5');
    expect(hasMode(s, '/root/f5', '640')).toBe(true);
  });

  it('chattr +i / lsattr / ACL / chown', () => {
    const { run, s } = mk();
    run('touch /tmp/attrtest');
    run('chattr +i /tmp/attrtest');
    const r = run('rm /tmp/attrtest');
    expect(r.ok).toBe(false);
    expect(r.output).toContain('不允许的操作');
    expect(run('lsattr /tmp/attrtest').output).toContain('i');
    run('chattr -i /tmp/attrtest');
    expect(run('rm -f /tmp/attrtest').ok).toBe(true);
    run('mkdir myfolder');
    run('setfacl -m u:testuser:rw /root/myfolder');
    expect(run('ls -ld /root/myfolder').output).toContain('+');
    expect(run('getfacl /root/myfolder').output).toContain('user:testuser:rw-');
    run('touch myfolder/secret.txt');
    run('chown testuser myfolder/secret.txt');
    expect(s.fs.children.root.type === 'dir').toBe(true);
    const dir = s.fs.children.root;
    if (dir.type === 'dir') {
      const mf = dir.children.myfolder;
      if (mf.type === 'dir') {
        const sec = mf.children['secret.txt'];
        expect(sec.owner).toBe('testuser');
      }
    }
  });
});

describe('磁盘：fdisk / mkfs / mount / fstab / swap', () => {
  it('fdisk 交互分区 + mkfs + mount + fstab + reboot', () => {
    const { session, run, s } = mk();
    let r = session.execute('fdisk /dev/sdb');
    expect(r.output).toContain('欢迎使用 fdisk');
    const steps = ['n', 'p', '1', '', '+500M', 't', '1', '83', 'w'];
    let out = '';
    for (const st of steps) {
      const res = session.execute(st);
      out += res.output + '\n';
    }
    expect(out).toContain('创建了一个新分区 1');
    expect(s.disks.sdb.partitions.length).toBe(1);
    expect(s.disks.sdb.partitions[0].sizeMB).toBe(500);
    expect(run('lsblk').output).toContain('sdb1');
    expect(run('fdisk -l').output).toContain('/dev/sdb1');
    run('mkfs.xfs /dev/sdb1');
    expect(s.disks.sdb.partitions[0].fstype).toBe('xfs');
    run('mkdir /newFS');
    run('mount /dev/sdb1 /newFS');
    expect(mounted(s, '/dev/sdb1', '/newFS')).toBe(true);
    expect(run('df -Th').output).toContain('/newFS');
    expect(run('mount | grep newFS').output).toContain('/dev/sdb1 on /newFS type xfs');
    run('echo "/dev/sdb1 /newFS xfs defaults 0 0" >> /etc/fstab');
    run('reboot');
    expect(mounted(s, '/dev/sdb1', '/newFS')).toBe(true);
    run('umount /dev/sdb1');
    expect(mounted(s, '/dev/sdb1')).toBe(false);
    expect(run('fsck -a /dev/sdb1').output).toContain('XFS file system');
    r = run('fsck -a /dev/sdb1');
    expect(r.ok).toBe(true);
  });

  it('扩展分区 + 逻辑分区 + vfat/ext3', () => {
    const { session, run, s } = mk();
    session.execute('fdisk /dev/sdb');
    const steps = ['n', 'p', '1', '', '+500M', 'n', 'e', '2', '', '', 'n', 'l', '', '+500M', 'w'];
    for (const st of steps) session.execute(st);
    const parts = s.disks.sdb.partitions;
    expect(parts.find((p) => p.number === 1)?.kind).toBe('primary');
    expect(parts.find((p) => p.number === 2)?.kind).toBe('extended');
    expect(parts.find((p) => p.number === 5)?.kind).toBe('logical');
    run('mkfs.vfat /dev/sdb1');
    run('mkfs.ext3 /dev/sdb5');
    expect(s.disks.sdb.partitions.find((p) => p.number === 1)?.fstype).toBe('vfat');
    expect(s.disks.sdb.partitions.find((p) => p.number === 5)?.fstype).toBe('ext3');
    run('mkdir /mnt/p1 /mnt/p5');
    run('mount /dev/sdb1 /mnt/p1');
    run('mount /dev/sdb5 /mnt/p5');
    expect(mounted(s, '/dev/sdb1', '/mnt/p1')).toBe(true);
  });

  it('swap 分区 + swapon', () => {
    const { session, run, s } = mk();
    session.execute('fdisk /dev/sdd');
    const steps = ['n', 'p', '1', '', '+18G', 'n', 'p', '2', '', '+2G', 't', '2', '82', 'w'];
    for (const st of steps) session.execute(st);
    const p2 = s.disks.sdd.partitions.find((p) => p.number === 2);
    expect(p2?.typeId).toBe('82');
    expect(p2?.sizeMB).toBeGreaterThanOrEqual(2047);
    expect(p2?.sizeMB).toBeLessThanOrEqual(2048);
    run('mkfs.xfs /dev/sdd1');
    run('mkswap /dev/sdd2');
    run('swapon /dev/sdd2');
    expect(swapActive(s, '/dev/sdd2')).toBe(true);
    expect(run('free -h').output).toContain('交换');
    run('swapoff /dev/sdd2');
    expect(swapActive(s, '/dev/sdd2')).toBe(false);
    run('mkdir -p /mnt/data_store');
    run('mount /dev/sdd1 /mnt/data_store');
    run('echo "/dev/sdd1 /mnt/data_store xfs defaults 0 0" >> /etc/fstab');
    run('reboot');
    expect(mounted(s, '/dev/sdd1', '/mnt/data_store')).toBe(true);
  });
});

describe('软 RAID (mdadm)', () => {
  it('创建 RAID5、故障恢复、停止、清除超级块', () => {
    const { session, run, s } = mk();
    const makePart = (dev: string, size: string) => {
      session.execute(`fdisk ${dev}`);
      for (const st of ['n', 'p', '1', '', size, 't', '1', 'fd', 'w']) session.execute(st);
    };
    makePart('/dev/sdc', '+500M');
    makePart('/dev/sdd', '+500M');
    makePart('/dev/nvme0n2', '+500M');
    makePart('/dev/nvme0n3', '+500M');
    expect(s.disks.sdc.partitions[0].typeId).toBe('fd');
    const r = run('mdadm --create /dev/md0 --level=5 --raid-devices=3 --spare-devices=1 /dev/sd[c-d]1 /dev/nvme0n2p1 /dev/nvme0n3p1');
    expect(r.output).toContain('array /dev/md0 started');
    expect(raidOf(s, 'md0')?.members.length).toBe(4);
    const detail = run('mdadm --detail /dev/md0').output;
    expect(detail).toContain('Active Devices : 3');
    expect(detail).toContain('Spare Devices : 1');
    run('mkfs.xfs /dev/md0');
    expect(raidOf(s, 'md0')?.fstype).toBe('xfs');
    run('mkdir /media/md0');
    run('mount /dev/md0 /media/md0');
    expect(mounted(s, '/dev/md0', '/media/md0')).toBe(true);
    run('cd /media/md0');
    run('dd if=/dev/zero of=50_file count=1 bs=50M');
    expect(exists(s, '/media/md0/50_file')).toBe(true);
    run('mdadm /dev/md0 --fail /dev/sdc1');
    expect(raidOf(s, 'md0')?.members.find((m) => m.device === '/dev/sdc1')?.state).toBe('faulty');
    run('mdadm /dev/md0 --remove /dev/sdc1');
    expect(raidOf(s, 'md0')?.members.find((m) => m.device === '/dev/sdc1')?.state).toBe('removed');
    // 备用盘自动顶上
    expect(raidOf(s, 'md0')?.members.find((m) => m.device === '/dev/nvme0n3p1')?.state).toBe('active');
    const addBusy = run('mdadm /dev/md0 --add /dev/nvme0n3p1');
    expect(addBusy.output).toContain('busy');
    run('cd /root');
    run('umount /dev/md0');
    expect(run('mdadm -S /dev/md0').output).toContain('stopped');
    expect(raidOf(s, 'md0')?.state).toBe('stopped');
    run('mdadm --misc --zero-superblock /dev/sd[c-d]1 /dev/nvme0n[2-3]p1');
    expect(raidOf(s, 'md0')?.superblockCleared).toContain('/dev/sdc1');
  });

  it('课堂练习5 风格：类型 83 + 3 盘 RAID5', () => {
    const { session, run, s } = mk();
    for (const d of ['/dev/sda', '/dev/sdb', '/dev/sdc']) {
      session.execute(`fdisk ${d}`);
      for (const st of ['n', 'p', '1', '', '+500M', 't', '1', '83', 'w']) session.execute(st);
    }
    const r = run('mdadm --create /dev/md0 --level=5 --raid-devices=3 /dev/sda1 /dev/sdb1 /dev/sdc1');
    expect(r.output).toContain('started');
    expect(raidOf(s, 'md0')?.members.length).toBe(3);
    run('umount /dev/md0');
  });
});

describe('LVM', () => {
  it('pvcreate / vgcreate / lvcreate / 扩容 / 删除', () => {
    const { session, run, s } = mk();
    session.execute('fdisk /dev/sdc');
    for (const st of ['n', 'p', '1', '', '+500M', 'n', 'p', '2', '', '+500M', 'n', 'p', '3', '', '+500M', 'n', 'p', '4', '', '+500M', 't', '1', '8e', 't', '2', '8e', 't', '3', '8e', 't', '4', '8e', 'w']) {
      session.execute(st);
    }
    expect(s.disks.sdc.partitions.length).toBe(4);
    expect(s.disks.sdc.partitions.every((p) => p.typeId === '8e')).toBe(true);
    run('pvcreate /dev/sdc1 /dev/sdc2 /dev/sdc3 /dev/sdc4');
    expect(s.lvm.pvs.length).toBe(4);
    run('vgcreate vg0 /dev/sdc1 /dev/sdc2');
    expect(s.lvm.vgs.length).toBe(1);
    run('vgcreate vg1 /dev/sdc3');
    run('lvcreate -L 20M -n lv0 vg0');
    expect(lvOf(s, 'vg0', 'lv0')?.sizeMB).toBe(20);
    run('mkfs.xfs /dev/vg0/lv0');
    expect(lvOf(s, 'vg0', 'lv0')?.fstype).toBe('xfs');
    run('mkdir /mnt/test');
    run('mount /dev/vg0/lv0 /mnt/test');
    expect(mounted(s, '/dev/vg0/lv0', '/mnt/test')).toBe(true);
    run('vgextend vg0 /dev/sdc4');
    run('lvextend -L +10M /dev/vg0/lv0');
    expect(lvOf(s, 'vg0', 'lv0')?.sizeMB).toBe(30);
    run('umount /dev/vg0/lv0');
    run('lvremove -f /dev/vg0/lv0');
    expect(lvOf(s, 'vg0', 'lv0')).toBeUndefined();
    run('vgremove vg0 vg1');
    expect(s.lvm.vgs.length).toBe(0);
    run('pvremove /dev/sdc1 /dev/sdc2 /dev/sdc3 /dev/sdc4');
    expect(s.lvm.pvs.length).toBe(0);
    run('lsblk');
  });
});

describe('磁盘配额', () => {
  it('启用配额、设置限制、超额写入被拒', () => {
    const { session, run, s } = mk();
    // 写脚本批量建用户
    run('vim /root/addaccount.sh');
    const script = `#!/bin/bash
groupadd myquotagrp
for username in myquota1 myquota2 myquota3 myquota4 myquota5
do
    useradd -g myquotagrp $username
    echo "password" | passwd --stdin $username
done
`;
    session.saveVim(script);
    run('sh /root/addaccount.sh');
    expect(s.users.myquota1).toBeTruthy();
    expect(s.users.myquota5.gid).toBe(s.groups.myquotagrp.gid);
    expect(s.users.myquota1.passwordSet).toBe(true);
    // 修改 fstab 启用配额
    session.execute('vim /etc/fstab');
    const fstab = contentOf(s, '/etc/fstab')!.replace(/defaults/g, 'defaults,uquota,grpquota');
    session.saveVim(fstab);
    run('reboot');
    expect(s.quotas.enabled).toBe(true);
    expect(run('mount | grep home').output).toContain('usrquota,grpquota');
    run('chmod -Rf o+w /home');
    const lim = run("xfs_quota -x -c 'limit bsoft=250m bhard=300m isoft=0 ihard=0 myquota1' /home");
    expect(lim.ok).toBe(true);
    expect(s.quotas.userQuotas.myquota1.bhardKB).toBe(300 * 1024);
    run('xfs_quota -x -c report /home');
    session.execute('edquota -p myquota1 -u myquota2');
    expect(s.quotas.userQuotas.myquota2.bhardKB).toBe(300 * 1024);
    // edquota -g 交互
    session.execute('edquota -g myquotagrp');
    session.execute('900000');
    session.execute('1048576');
    session.execute('0');
    session.execute('0');
    expect(s.quotas.groupQuotas.myquotagrp.bhardKB).toBe(1048576);
    // edquota -t 交互
    session.execute('edquota -t');
    session.execute('14');
    session.execute('');
    expect(s.quotas.graceDays.block).toBe(14);
    run('repquota /dev/nvme0n1p2');
    run('su - myquota1');
    expect(s.currentUser).toBe('myquota1');
    const d1 = run('dd if=/dev/zero of=file1 count=1 bs=200M');
    expect(d1.ok).toBe(true);
    const d2 = run('dd if=/dev/zero of=file2 count=1 bs=200M');
    expect(d2.ok).toBe(false);
    expect(d2.output).toContain('超出硬盘限额');
    const f2 = run('ls -l file2').output;
    expect(f2).toContain('file2');
    run('exit');
  });
});

describe('more / less 分页交互', () => {
  function bigFile() {
    const m = mk();
    for (let i = 1; i <= 50; i++) m.run(`echo line${i} >> big.txt`);
    return m;
  }

  it('more：回车下一行、空格下一页、q 退出，b 不能向上', () => {
    const { session, run } = bigFile();
    const first = run('more big.txt');
    expect(first.output.split('\n')).toHaveLength(20);
    expect(first.output).toContain('line1');
    expect(session.interactive?.kind).toBe('pager');
    expect(session.execute('').output).toBe('line21');
    const page = session.execute(' ').output;
    expect(page.split('\n')[0]).toBe('line22');
    expect(session.execute('b').output).toContain('只能向下翻页');
    session.execute('q');
    expect(session.interactive).toBeNull();
  });

  it('less：空格翻页后 b 回到上一页', () => {
    const { session, run } = bigFile();
    run('less big.txt');
    const page2 = session.execute(' ').output;
    expect(page2.split('\n')[0]).toBe('line21');
    const back = session.execute('b').output;
    expect(back.split('\n')[0]).toBe('line1');
    session.execute('q');
    expect(session.interactive).toBeNull();
  });
});

describe('应报错的场景（与真实 Linux 一致）', () => {
  it('权限：非 root 不能读 /etc/shadow、/root，粘滞位目录不能删别人的文件', () => {
    const { run } = mk();
    expect(run('cat /etc/shadow').ok).toBe(true); // root 可读
    run('mkdir /tmp/d');
    run('touch /tmp/d/f');
    run('chmod 777 /tmp/d');
    run('su - admin');
    expect(run('cat /etc/shadow').ok).toBe(false);
    expect(run('grep root /etc/shadow').ok).toBe(false);
    expect(run('head -n 1 /etc/shadow').ok).toBe(false);
    expect(run('cd /root').ok).toBe(false);
    expect(run('ls /root').ok).toBe(false);
    expect(run('cat /root/.bashrc').ok).toBe(false);
    expect(run('rm /tmp/core.dump').ok).toBe(false); // /tmp 粘滞位，root 的文件不能删
    expect(run('rm /tmp/d/f').ok).toBe(true); // 普通 777 目录可以删
  });

  it('选项/参数非法时报错', () => {
    const { run, s } = mk();
    expect(run('useradd -z bob').ok).toBe(false);
    expect(run('useradd -u abc bob').ok).toBe(false);
    expect(run('useradd -u 1000 bob').ok).toBe(false);
    expect(run('useradd -G nogroup bob').ok).toBe(false);
    expect(s.users.bob).toBeUndefined(); // 出错不应留下半成品用户
    expect(run('usermod -u 1000 user1').ok).toBe(false);
    expect(run('usermod -z user1').ok).toBe(false);
    expect(run('groupadd -z g1').ok).toBe(false);
    expect(run('ls -z /etc').ok).toBe(false);
    expect(run('cp -z /etc/passwd /tmp/x').ok).toBe(false);
    expect(run('mkdir -z a').ok).toBe(false);
    expect(run('rm -z a').ok).toBe(false);
    expect(run('touch -z a').ok).toBe(false);
    expect(run('head -n abc /etc/passwd').ok).toBe(false);
    expect(run('chattr +z a').ok).toBe(false);
    expect(run('find /etc -type z').ok).toBe(false);
    expect(run('man ghostcmd').ok).toBe(false);
    run('mkdir d1');
    run('touch f1');
    expect(run('cp -r d1 f1').ok).toBe(false); // 目录不能覆盖文件
  });

  it('磁盘/配额相关：已挂载不能 mkfs，fdisk -l 不存在的设备报错，配额未启用时 repquota 报错', () => {
    const { run } = mk();
    expect(run('fdisk -l /dev/notexist').ok).toBe(false);
    expect(run('mkfs.xfs /dev/nvme0n1p3').ok).toBe(false); // 已挂载的根分区
    run('fdisk /dev/sdb');
    for (const c of ['n', 'p', '', '', '+500M', 'w']) {
      expect(run(c).ok).toBe(true);
    }
    run('mkdir /mnt/t');
    expect(run('mount /dev/sdb1 /mnt/t').ok).toBe(false); // 未格式化
    expect(run('mkfs.xfs /dev/sdb1').ok).toBe(true);
    expect(run('mount /dev/sdb1 /mnt/t').ok).toBe(true);
    expect(run('mkfs.xfs /dev/sdb1').ok).toBe(false); // 已挂载
    expect(run('mount /dev/sdb1 /mnt/t').ok).toBe(false); // 重复挂载
    expect(run('repquota /home').ok).toBe(false); // 配额未启用
  });
});

describe('重启虚拟机：运行态完全刷新', () => {
  it('回到 root@/root，清空作业/会话/别名/历史，磁盘改动保留', () => {
    const { run, s } = mk();
    run('mkdir /root/keepme');
    run('usermod -aG bobby user3');
    run('su - admin');
    run('cd /etc');
    run('umask 0027');
    run('alias foo="ls -l"');
    run('screen -S sess1');
    run('top &');
    const r = run('reboot');
    expect(r.refresh).toBe(true);
    expect(s.currentUser).toBe('root');
    expect(s.cwd).toBe('/root');
    expect(s.umask).toBe('0022');
    expect(s.aliases.foo).toBeUndefined();
    expect(s.aliases.ll).toBe('ls -l');
    expect(s.jobs).toEqual([]);
    expect(s.screenSessions).toEqual([]);
    expect(s.history).toEqual([]);
    expect(s.processes.length).toBe(4);
    // 磁盘上的持久化改动保留
    expect(exists(s, '/root/keepme')).toBe(true);
    expect(s.groups.bobby.members).toContain('user3');
    // 重启前的命令不应再出现在 history 里（只会有刚刚这条 history 本身）
    const h = run('history').output;
    expect(h).not.toContain('reboot');
    expect(h).not.toContain('su - admin');
  });
});

describe('报错文案与真实 Linux 对齐', () => {
  it('cd 到普通文件报“不是目录”，不存在的路径报“没有那个文件或目录”', () => {
    const { run } = mk();
    const r1 = run('cd /etc/passwd');
    expect(r1.ok).toBe(false);
    expect(r1.output).toContain('不是目录');
    const r2 = run('cd /etc/nofile');
    expect(r2.ok).toBe(false);
    expect(r2.output).toContain('没有那个文件或目录');
  });

  it('find -exec 缺少结尾 \; 时报错，不把参数当命令执行', () => {
    const { run } = mk();
    const r1 = run('find /tmp -type f -exec rm {}');
    expect(r1.ok).toBe(false);
    expect(r1.output).toContain('缺少结束符');
    const r2 = run('find /tmp -type f -exec rm {} \\;');
    expect(r2.ok).toBe(true);
  });
});

describe('passwd 密码期限选项', () => {
  it('passwd -x 90 用户 可以设置最长使用天数（不进入改密码交互）', () => {
    const { session, run, s } = mk();
    run('useradd advanceduser');
    run('echo "pw" | passwd --stdin advanceduser');
    const r = run('passwd -x 90 advanceduser');
    expect(r.ok).toBe(true);
    expect(s.users.advanceduser.maxDays).toBe(90);
    expect(session.interactive).toBeNull();
    const r2 = run('passwd -n 2 -w 7 -i 30 advanceduser');
    expect(r2.ok).toBe(true);
    expect(s.users.advanceduser.minDays).toBe(2);
    expect(s.users.advanceduser.warnDays).toBe(7);
    expect(s.users.advanceduser.inactiveDays).toBe(30);
    // 选项写成连在一起的形式也行
    const r3 = run('passwd -x60 advanceduser');
    expect(r3.ok).toBe(true);
    expect(s.users.advanceduser.maxDays).toBe(60);
  });
});

describe('按标准语法校验参数', () => {
  it('chage 缺少用户名时报错；passwd 未知选项报错；find -exec 支持 ; 与 + 结束符', () => {
    const { run } = mk();
    const r1 = run('chage -M 90');
    expect(r1.ok).toBe(false);
    expect(r1.output).toContain('缺少用户名');
    expect(run('chage -M 90 user1').ok).toBe(true);
    expect(run('passwd -z user1').ok).toBe(false);
    expect(run('find /tmp -type f -exec rm {} +').ok).toBe(true);
  });
});

describe('usermod 选项大小写与参数校验', () => {
  it('-l 改名必须带新用户名，-u 改 UID 必须带数字；-L/-U 才是锁定/解锁', () => {
    const { run, s } = mk();
    run('useradd tom');
    expect(run('usermod tom -l').ok).toBe(false); // -l 需要新登录名
    expect(run('usermod tom -u').ok).toBe(false); // -u 需要 UID
    expect(s.users.tom.locked).toBeFalsy();
    expect(run('usermod -L tom').ok).toBe(true);
    expect(s.users.tom.locked).toBe(true);
    expect(run('usermod -U tom').ok).toBe(true);
    expect(s.users.tom.locked).toBe(false);
  });
});
