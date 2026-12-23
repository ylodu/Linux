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
});

void allPass;
