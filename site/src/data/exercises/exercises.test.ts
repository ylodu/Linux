import { describe, it, expect } from 'vitest';
import { exercises } from './index';
import type { TaskExercise, ChoiceExercise } from '../../vm/types';
import { createInitialState } from '../../vm/base';
import { VmSession } from '../../vm/engine';

const tasks = exercises.filter((e): e is TaskExercise => e.kind === 'task');
const choices = exercises.filter((e): e is ChoiceExercise => e.kind === 'choice');

function runAll(lines: string[]): VmSession {
  const session = new VmSession(createInitialState());
  for (const l of lines) session.execute(l);
  return session;
}

function allPass(session: VmSession, id: string): boolean {
  const ex = tasks.find((t) => t.id === id);
  if (!ex) return false;
  return ex.checks.every((c) => c.evaluate(session.state, session.state.commandLog));
}

function failedChecks(session: VmSession, id: string): string[] {
  const ex = tasks.find((t) => t.id === id);
  if (!ex) return ['not found'];
  return ex.checks.filter((c) => !c.evaluate(session.state, session.state.commandLog)).map((c) => c.label);
}

describe('题库完整性', () => {
  it('数量与来源统计正确', () => {
    expect(tasks.length).toBe(57);
    expect(choices.length).toBe(38);
    expect(exercises.length).toBe(95);
    expect(tasks.filter((t) => t.source === 'ppt').length).toBe(45);
    expect(tasks.filter((t) => t.source === 'original').length).toBe(12);
    expect(choices.filter((c) => c.source === 'ppt').length).toBe(25);
    expect(choices.filter((c) => c.source === 'original').length).toBe(13);
    expect(exercises.filter((e) => e.elective).map((e) => e.id).sort()).toEqual(['P5-08', 'P5-09', 'P5-10']);
  });

  it('ID 唯一，结构完整', () => {
    const ids = exercises.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of tasks) {
      expect(t.checks.length).toBeGreaterThanOrEqual(2);
      expect(t.steps.length).toBeGreaterThanOrEqual(1);
      for (const c of t.checks) expect(c.label.length).toBeGreaterThan(0);
    }
    for (const c of choices) {
      expect(c.options.length).toBeGreaterThanOrEqual(2);
      expect(c.options.some((o) => o.key === c.answer)).toBe(true);
      expect(c.prompt.length).toBeGreaterThan(0);
      expect(c.explanation.length).toBeGreaterThan(0);
    }
  });
});

describe('参考答案可达成判定', () => {
  it('O3-T01 deploy 账号全生命周期', () => {
    const session = runAll([
      'groupadd -g 3100 ops',
      'useradd -u 3100 -g ops -d /home/deploy -s /sbin/nologin -c "Deployment_User" deploy',
      'echo "123456" | passwd --stdin deploy',
      'chage -m 2 -M 30 -W 5 deploy',
      'groupadd audit',
      'usermod -aG audit deploy',
      'id deploy',
      'usermod -L deploy',
      'userdel -r deploy',
      'groupdel ops',
      'groupdel audit',
    ]);
    expect(failedChecks(session, 'O3-T01')).toEqual([]);
  });

  it('O2-T01 report.txt', () => {
    const session = runAll([
      'head -n 5 /etc/passwd > ~/report.txt',
      'tail -n 3 /etc/passwd >> ~/report.txt',
      'cat ~/report.txt',
    ]);
    expect(failedChecks(session, 'O2-T01')).toEqual([]);
  });

  it('O2-T03 vim 写配置文件', () => {
    const session = new VmSession(createInitialState());
    session.execute('vim server_env.conf');
    session.saveVim('HOST=Server01\nPORT=22\n');
    expect(failedChecks(session, 'O2-T03')).toEqual([]);
  });

  it('O4-T02 umask 027', () => {
    const session = runAll(['umask 027', 'touch ~/newf.txt', 'mkdir ~/newd', 'ls -ld ~/newf.txt ~/newd']);
    expect(failedChecks(session, 'O4-T02')).toEqual([]);
  });

  it('P4-14 企业实战一 SGID', () => {
    const session = runAll([
      'groupadd project',
      'useradd -G project alex',
      'useradd -G project arod',
      'mkdir -p /srv/ahome',
      'chown root:project /srv/ahome',
      'chmod 2770 /srv/ahome',
    ]);
    expect(failedChecks(session, 'P4-14')).toEqual([]);
  });

  it('O5-T03 软 RAID5', () => {
    const s = new VmSession(createInitialState());
    for (const dev of ['/dev/sdc', '/dev/sdd', '/dev/nvme0n2', '/dev/nvme0n3']) {
      s.execute(`fdisk ${dev}`);
      for (const line of ['n', 'p', '1', '', '+500M', 't', '1', 'fd', 'w']) s.execute(line);
    }
    for (const l of [
      'mdadm --create /dev/md0 --level=5 --raid-devices=3 --spare-devices=1 /dev/sdc1 /dev/sdd1 /dev/nvme0n2p1 /dev/nvme0n3p1',
      'mkfs.xfs /dev/md0',
      'mkdir -p /media/md0',
      'mount /dev/md0 /media/md0',
      'mdadm --detail /dev/md0',
    ]) {
      s.execute(l);
    }
    expect(failedChecks(s, 'O5-T03')).toEqual([]);
  });

  it('P3-09 综合实战任务二', () => {
    const session = runAll([
      'groupadd mygroup1',
      'useradd -c "1st user" -G mygroup1 myuser1',
      'useradd -c "2nd user" -G mygroup1 myuser2',
      'useradd -c "3rd user" -s /sbin/nologin myuser3',
      'echo "Password" | passwd --stdin myuser1',
      'echo "Password" | passwd --stdin myuser2',
      'echo "password" | passwd --stdin myuser3',
    ]);
    expect(failedChecks(session, 'P3-09')).toEqual([]);
  });

  it('O-C02 数据盘上线与备份', () => {
    const s = new VmSession(createInitialState());
    s.execute('fdisk /dev/sdd');
    for (const line of ['n', 'p', '1', '', '+10G', 'n', 'p', '2', '', '+2G', 't', '2', '82', 'w']) s.execute(line);
    for (const l of [
      'mkfs.xfs /dev/sdd1',
      'mkswap /dev/sdd2',
      'swapon /dev/sdd2',
      'mkdir -p /mnt/data',
      'mount /dev/sdd1 /mnt/data',
      'echo "/dev/sdd1 /mnt/data xfs defaults 0 0" >> /etc/fstab',
      'echo "/dev/sdd2 swap swap defaults 0 0" >> /etc/fstab',
      'reboot',
      'mkdir -p /mnt/data/backup',
      'chmod 750 /mnt/data/backup',
      'touch /mnt/data/backup/log.txt',
      'chattr +a /mnt/data/backup/log.txt',
      'echo "ok" >> /mnt/data/backup/log.txt',
      'tar -czvf /tmp/backup.tar.gz /mnt/data/backup',
      'tar -tzvf /tmp/backup.tar.gz',
      'reboot',
      'df -Th',
      'free -h',
    ]) {
      s.execute(l);
    }
    expect(failedChecks(s, 'O-C02')).toEqual([]);
  });

  it('P2-17 接受等价的命令写法（tar -cvzf、tar -tvzf、rm -Rf）', () => {
    const s = runAll([
      'mkdir -p ~/SysReport/State ~/SysReport/Logs',
      'free -h > ~/SysReport/State/mem_info.txt',
      'grep root /etc/passwd >> ~/SysReport/State/core_user.txt',
      'dd if=/dev/zero of=~/SysReport/Logs/disk_test.log bs=1M count=50',
      'tar -cvzf SysReport_bak.tar.gz SysReport',
      'mv SysReport_bak.tar.gz /tmp',
      'cd /tmp',
      'tar -tvzf SysReport_bak.tar.gz',
      'rm -Rf ~/SysReport',
    ]);
    expect(failedChecks(s, 'P2-17')).toEqual([]);
  });

  it('P2-13 接受等价的命令写法（tar -cvzf、rm -fr、tar -xvzf）', () => {
    const s = runAll([
      'mkdir ~/my_config',
      'touch ~/my_config/sys.conf ~/my_config/net.conf',
      'tar -cvzf config_bak.tar.gz my_config',
      'rm -fr my_config',
      'tar -xvzf config_bak.tar.gz',
    ]);
    expect(failedChecks(s, 'P2-13')).toEqual([]);
  });

  it('P2-01 接受 cd /etc/ssh 绝对路径写法', () => {
    const s = runAll(['cd /etc', 'pwd', 'cd /etc/ssh', 'cd ..', 'ls -a', 'cd /boot/grub2']);
    expect(failedChecks(s, 'P2-01')).toEqual([]);
  });

  it('P2-05 接受 cd ../etc 等相对路径写法', () => {
    const s = runAll([
      'head -n 5 /etc/passwd',
      'tail -n 5 /etc/passwd',
      'pwd',
      'cd ~',
      'cd ../etc',
      'cd',
      'ls -laR',
      'cd /usr/local/bin',
      'cd ../share',
      'more /etc/fstab',
      'cat -n /etc/profile',
      'tail -n 12 /etc/passwd',
      'tail -n +16 /etc/passwd',
    ]);
    expect(failedChecks(s, 'P2-05')).toEqual([]);
  });

  it('P2-02 接受 cd ~ 回家与绝对路径 /var/log，拒绝用绝对路径回家', () => {
    const ok = runAll(['cd ~', 'pwd', 'cd /var/log', 'cd ..', 'ls -l']);
    expect(failedChecks(ok, 'P2-02')).toEqual([]);
    const bad = runAll(['cd /root', 'pwd', 'cd /var/log', 'cd ..', 'ls -l']);
    expect(failedChecks(bad, 'P2-02')).toContain('曾无参数 cd 回家目录');
  });

  it('P2-04 按题目要求区分绝对路径与相对路径', () => {
    const ok = runAll(['cd /usr/share', 'cd ../bin', 'pwd', 'cd /home', 'cd ..']);
    expect(failedChecks(ok, 'P2-04')).toEqual([]);
    // 用绝对路径进入 /usr/bin 不符合“使用相对路径”的要求
    const bad = runAll(['cd /usr/share', 'cd /usr/bin', 'pwd', 'cd /home', 'cd ..']);
    expect(failedChecks(bad, 'P2-04')).toContain('用相对路径进入 ../bin');
  });

  it('P2-06 接受 cd 后在当前目录用相对路径操作，且 rmdir 非空失败也算尝试过', () => {
    const s = runAll([
      'mkdir -p ~/MyProjects/ProjectA ~/MyProjects/ProjectB',
      'cd ~/MyProjects',
      'echo "Welcome to MyProjects" > README.txt',
      'cp README.txt ProjectA/',
      'cp README.txt ProjectB/',
      'cat ProjectA/README.txt',
      'cat ProjectB/README.txt',
      'rmdir ~/MyProjects',
      'rm README.txt ProjectA/README.txt ProjectB/README.txt',
      'rmdir ProjectA ProjectB',
      'cd ~',
      'rmdir ~/MyProjects',
    ]);
    expect(failedChecks(s, 'P2-06')).toEqual([]);
  });

  it('P2-10 接受 cd /etc 后的相对路径 find / grep', () => {
    const s = runAll([
      'cd ~',
      'find . -name "*if*"',
      'cd /etc',
      'find . -name "*.conf"',
      'find . -type d',
      'find . -type f -mtime +5',
      'grep root passwd',
      'grep -v "^#" sshd_config | grep -v "^$"',
    ]);
    // 注意 /etc 下没有 sshd_config，最后一个管道只是验证路径写法；这里只检查前 5 个得分点相关的命令
    expect(failedChecks(s, 'P2-10').some((l) => l.includes('find') || l.includes('grep 在'))).toBe(false);
  });

  it('P4-08 接受等价的 chmod 符号写法（g-x,o-x）', () => {
    const s = runAll([
      'touch ~/document.txt',
      'chmod 640 ~/document.txt',
      'touch ~/script.sh',
      'chmod 755 ~/script.sh',
      'chmod g-x,o-x ~/script.sh',
      'touch ~/data.txt',
      'chmod u=rwx,g=rx,o= ~/data.txt',
    ]);
    expect(failedChecks(s, 'P4-08')).toEqual([]);
  });

  it('P5-05 接受 mdadm 短选项与 mkfs -t xfs 写法', () => {
    const lines: string[] = [];
    for (const disk of ['sda', 'sdb', 'sdc']) {
      lines.push(`fdisk /dev/${disk}`, 'n', 'p', '', '', '+500M', 'w');
    }
    lines.push(
      'mdadm -C /dev/md0 -l 5 -n 3 /dev/sda1 /dev/sdb1 /dev/sdc1',
      'mkfs -t xfs /dev/md0',
      'mdadm -D /dev/md0',
      'mkdir -p /mnt/raid5',
      'mount /dev/md0 /mnt/raid5',
      'touch /mnt/raid5/test.txt',
      'mdadm /dev/md0 -f /dev/sda1',
      'mdadm /dev/md0 -r /dev/sda1',
      'fdisk /dev/sdd',
      'n',
      'p',
      '',
      '',
      '+500M',
      'w',
      'mdadm --manage /dev/md0 -a /dev/sdd1',
      'mdadm --detail /dev/md0',
      'umount /mnt/raid5',
      'mdadm --stop /dev/md0',
    );
    const s = runAll(lines);
    expect(failedChecks(s, 'P5-05')).toEqual([]);
  });
});

void allPass;
