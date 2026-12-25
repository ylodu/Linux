import type { DirNode, Disk, FileNode, FsNode, VmState } from './types';
import { makeDir, makeFile } from './vfs';
import { daysSinceEpoch } from './util';

function D(owner: string, group: string, children: Record<string, FsNode> = {}, mode = 0o755): DirNode {
  const d = makeDir(owner, group, mode);
  d.children = children;
  return d;
}

function F(content: string, owner = 'root', group = 'root', mode = 0o644, mtimeDays = 0): FileNode {
  return makeFile(content, owner, group, mode, { mtimeDays });
}

/** 开机默认进程表（重启时恢复到这一份） */
export const INITIAL_PROCESSES: VmState['processes'] = [
  { pid: 1, ppid: 0, user: 'root', cpu: 0, cmd: '/usr/lib/systemd/systemd --switched-root --system', state: 'S' },
  { pid: 1218, ppid: 1, user: 'root', cpu: 0, cmd: '/usr/sbin/sshd -D', state: 'S' },
  { pid: 1300, ppid: 1, user: 'root', cpu: 0, cmd: '-bash', state: 'S' },
  { pid: 1400, ppid: 1, user: 'root', cpu: 99, cmd: 'python train_student.py', state: 'R' },
];

const PROFILE = `# /etc/profile

# System wide environment and startup programs, for login setup
# Functions and aliases go in /etc/bashrc

# It's NOT a good idea to change this file unless you know what you
# are doing. It's much better to create a custom.sh shell script in
# /etc/profile.d/ to make custom changes to your environment, as this
# will prevent the need for merging in future updates.

pathmunge () {
    case ":\${PATH}:" in
        *:"$1":*)
            ;;
        *)
            if [ "$2" = "after" ] ; then
                PATH=$PATH:$1
            else
                PATH=$1:$PATH
            fi
    esac
}

if [ -x /usr/bin/id ]; then
    if [ -z "$EUID" ]; then
        EUID=\`/usr/bin/id -u\`
    fi
    USER="\`/usr/bin/id -un\`"
fi

export PATH USER LOGNAME MAIL HOSTNAME HISTSIZE HISTCONTROL
`;

const MAN_DB_CONF = `# man_db.conf
#
# This file is used by mandb to build the manual page index.
#
MANDATORY_MANPATH			/usr/share/man
MANPATH_MAP	/bin			/usr/share/man
MANPATH_MAP	/usr/bin		/usr/share/man
MANPATH_MAP	/sbin			/usr/share/man
MANPATH_MAP	/usr/sbin		/usr/share/man
# Default section mappings
SECTION		1 unix 1p 1ssl
SECTION		8 sysadmin 8p 8ssl
`;

const SSHD_CONFIG = `#	$OpenBSD: sshd_config,v 1.100 2016/08/15 12:32:04 naddy Exp $
# This is the sshd server system-wide configuration file.

#Port 22
#AddressFamily any
#ListenAddress 0.0.0.0
#ListenAddress ::

Port 22
HostKey /etc/ssh/ssh_host_rsa_key
PermitRootLogin yes
PubkeyAuthentication yes
PasswordAuthentication yes
ChallengeResponseAuthentication no
GSSAPIAuthentication yes
X11Forwarding yes
PrintMotd no
Subsystem	sftp	/usr/libexec/openssh/sftp-server
`;

const LOGIN_DEFS = `# Please note that the parameters in this configuration file control the
# behavior of the tools from the shadow-utils component.
MAIL_DIR	/var/spool/mail
PASS_MAX_DAYS	99999
PASS_MIN_DAYS	0
PASS_MIN_LEN	5
PASS_WARN_AGE	7
UID_MIN                  1000
UID_MAX                 60000
GID_MIN                  1000
GID_MAX                 60000
CREATE_HOME     yes
`;

const FSTAB = `UUID=c7f78d0f-6446-4d1a-97a7-30c1342f30c9 /       xfs     defaults        0 0
UUID=0a759e3a-bb79-4b28-9db3-7c413e64ad6c /home   xfs     defaults        0 0
`;

const BASHRC = `# .bashrc
# User specific aliases and functions
alias rm='rm -i'
alias cp='cp -i'
alias mv='mv -i'
alias ll='ls -l'
`;

function normalUser(name: string, uid: number, gid: number, opts: Partial<{ pw: boolean; comment: string }> = {}) {
  return {
    name,
    uid,
    gid,
    comment: opts.comment ?? '',
    home: `/home/${name}`,
    shell: '/bin/bash',
    passwordSet: opts.pw ?? false,
    locked: false,
    lastChangeDays: daysSinceEpoch() - 3,
    minDays: 0,
    maxDays: 99999,
    warnDays: 7,
  };
}

export function createInitialState(): VmState {
  const admin = normalUser('admin', 1000, 1000);
  const user1 = normalUser('user1', 1001, 1001);
  const user2 = normalUser('user2', 1002, 1002);
  const user3 = normalUser('user3', 1003, 1003);
  const bobby = normalUser('bobby', 1005, 1005);
  const yangyun = normalUser('yangyun', 1006, 1006, { pw: true });
  const testuser = normalUser('testuser', 1007, 1007, { pw: true });

  const users: VmState['users'] = {
    root: {
      name: 'root',
      uid: 0,
      gid: 0,
      comment: 'root',
      home: '/root',
      shell: '/bin/bash',
      passwordSet: true,
      locked: false,
      lastChangeDays: daysSinceEpoch() - 30,
      minDays: 0,
      maxDays: 99999,
      warnDays: 7,
    },
    bin: {
      name: 'bin',
      uid: 1,
      gid: 1,
      comment: 'bin',
      home: '/bin',
      shell: '/sbin/nologin',
      passwordSet: false,
      locked: false,
      lastChangeDays: daysSinceEpoch() - 300,
      minDays: 0,
      maxDays: 99999,
      warnDays: 7,
    },
    daemon: {
      name: 'daemon',
      uid: 2,
      gid: 2,
      comment: 'daemon',
      home: '/sbin',
      shell: '/sbin/nologin',
      passwordSet: false,
      locked: false,
      lastChangeDays: daysSinceEpoch() - 300,
      minDays: 0,
      maxDays: 99999,
      warnDays: 7,
    },
    admin,
    user1,
    user2,
    user3,
    bobby,
    yangyun,
    testuser,
  };

  const groups: VmState['groups'] = {
    root: { name: 'root', gid: 0, members: [], admins: [] },
    bin: { name: 'bin', gid: 1, members: [], admins: [] },
    daemon: { name: 'daemon', gid: 2, members: [], admins: [] },
    admin: { name: 'admin', gid: 1000, members: [], admins: [] },
    user1: { name: 'user1', gid: 1001, members: [], admins: [] },
    user2: { name: 'user2', gid: 1002, members: [], admins: [] },
    user3: { name: 'user3', gid: 1003, members: [], admins: [] },
    bobby: { name: 'bobby', gid: 1005, members: ['user1', 'user2'], admins: [] },
    yangyun: { name: 'yangyun', gid: 1006, members: [], admins: [] },
    testuser: { name: 'testuser', gid: 1007, members: [], admins: [] },
  };

  const etc = D('root', 'root', {
    passwd: F(''),
    shadow: F('', 'root', 'root', 0o000),
    group: F(''),
    gshadow: F('', 'root', 'root', 0o000),
    'login.defs': F(LOGIN_DEFS),
    'redhat-release': F('Red Hat Enterprise Linux release 8.2 (Ootpa)\n'),
    fstab: F(FSTAB),
    profile: F(PROFILE),
    'man_db.conf': F(MAN_DB_CONF),
    'host.conf': F('multi on\norder hosts,bind\n'),
    hosts: F('127.0.0.1   localhost localhost.localdomain\n192.168.10.31 Server01\n'),
    ssh: D('root', 'root', { sshd_config: F(SSHD_CONFIG) }),
    selinux: D('root', 'root', { config: F('SELINUX=enforcing\nSELINUXTYPE=targeted\n') }),
  });

  const home = D('root', 'root', {
    admin: D('admin', 'admin', { '.bashrc': F(BASHRC, 'admin', 'admin') }),
    user1: D('user1', 'user1', { '.bashrc': F(BASHRC, 'user1', 'user1') }),
    user2: D('user2', 'user2', { '.bashrc': F(BASHRC, 'user2', 'user2') }),
    user3: D('user3', 'user3', {}),
    bobby: D('bobby', 'bobby', {}),
    yangyun: D('yangyun', 'yangyun', { '.bashrc': F(BASHRC, 'yangyun', 'yangyun') }),
    testuser: D('testuser', 'testuser', {}),
  });

  const rootDir = D('root', 'root', {
    '.bashrc': F(BASHRC),
  }, 0o550);

  const tmp = D('root', 'root', {
    'old_install.log': F('old installation log\n', 'root', 'root', 0o644, 10),
    'core.dump': F('core dump\n', 'root', 'root', 0o644, 20),
    'notes.tmp': F('recent notes\n', 'root', 'root', 0o644, 2),
  });
  tmp.mode = 0o1777;

  const usr = D('root', 'root', {
    bin: D('root', 'root'),
    lib: D('root', 'root'),
    sbin: D('root', 'root'),
    share: D('root', 'root', { doc: D('root', 'root') }),
    local: D('root', 'root', { bin: D('root', 'root'), share: D('root', 'root') }),
  });

  const varDir = D('root', 'root', {
    log: D('root', 'root', { wtmp: F('wtmp placeholder\n', 'root', 'root', 0o664, 1) }),
    spool: D('root', 'root', { mail: D('root', 'root') }),
  });

  const boot = D('root', 'root', {
    grub2: D('root', 'root', { 'grub.cfg': F('# GRUB configuration\n') }),
    efi: D('root', 'root'),
  });

  const fs = D('root', 'root', {
    bin: D('root', 'root'),
    boot,
    dev: D('root', 'root'),
    etc,
    home,
    lib: D('root', 'root'),
    media: D('root', 'root'),
    mnt: D('root', 'root'),
    opt: D('root', 'root'),
    proc: D('root', 'root'),
    root: rootDir,
    sbin: D('root', 'root'),
    srv: D('root', 'root'),
    tmp,
    usr,
    var: varDir,
  });

  const emptyDisk = (name: string, label: 'dos' | 'gpt' = 'dos'): Disk => ({
    name,
    path: `/dev/${name}`,
    sizeMB: 20480,
    label,
    partitions: [],
  });

  const disks: VmState['disks'] = {
    nvme0n1: {
      name: 'nvme0n1',
      path: '/dev/nvme0n1',
      sizeMB: 102400,
      label: 'gpt',
      partitions: [
        { number: 1, startMB: 1, sizeMB: 476, kind: 'primary', typeId: 'ef' },
        { number: 2, startMB: 477, sizeMB: 8192, kind: 'primary', typeId: '83', fstype: 'xfs' },
        { number: 3, startMB: 8669, sizeMB: 37273, kind: 'primary', typeId: '8e', fstype: 'xfs' },
      ],
    },
    nvme0n2: emptyDisk('nvme0n2'),
    nvme0n3: emptyDisk('nvme0n3'),
    sda: emptyDisk('sda'),
    sdb: emptyDisk('sdb'),
    sdc: emptyDisk('sdc'),
    sdd: emptyDisk('sdd'),
  };

  const processes: VmState['processes'] = INITIAL_PROCESSES.map((p) => ({ ...p }));

  const pkgs: VmState['packages'] = [
    { name: 'setup', version: '2.12.2-6.el8', summary: 'A set of system configuration and setup files', files: ['/etc/passwd', '/etc/group', '/etc/profile', '/etc/host.conf', '/etc/login.defs'] },
    { name: 'filesystem', version: '3.8-3.el8', summary: 'The basic directory hierarchy', files: ['/', '/boot', '/dev', '/etc', '/home', '/tmp', '/usr', '/var'] },
    { name: 'openssh-server', version: '8.0p1-5.el8', summary: 'An open source SSH server daemon', files: ['/etc/ssh/sshd_config', '/usr/sbin/sshd'] },
    { name: 'selinux-policy', version: '3.14.3-41.el8', summary: 'SELinux policy configuration', files: ['/etc/selinux/config'] },
    { name: 'rpm', version: '4.14.2-37.el8', summary: 'The RPM package management system', files: ['/usr/bin/rpm'] },
    { name: 'bash', version: '4.4.19-10.el8', summary: 'The GNU Bourne Again shell', files: ['/bin/bash'] },
    { name: 'coreutils', version: '8.30-8.el8', summary: 'A set of basic GNU tools', files: ['/usr/bin/ls', '/usr/bin/cp', '/usr/bin/cat'] },
    { name: 'util-linux', version: '2.32.1-17.el8', summary: 'A collection of basic system utilities', files: ['/usr/bin/mount', '/usr/sbin/fdisk'] },
    { name: 'xfsprogs', version: '5.0.0-2.el8', summary: 'XFS filesystem utilities', files: ['/usr/sbin/mkfs.xfs'] },
    { name: 'e2fsprogs', version: '1.45.4-3.el8', summary: 'Utilities for ext2/ext3/ext4 filesystems', files: ['/usr/sbin/mkfs.ext4', '/usr/sbin/mkfs.ext3'] },
    { name: 'dosfstools', version: '4.1-3.el8', summary: 'Utilities for vfat filesystems', files: ['/usr/sbin/mkfs.vfat'] },
    { name: 'lvm2', version: '2.03.08-3.el8', summary: 'Userland logical volume management tools', files: ['/usr/sbin/pvcreate', '/usr/sbin/vgcreate', '/usr/sbin/lvcreate'] },
    { name: 'mdadm', version: '4.1-2.el8', summary: 'The mdadm program controls Linux md devices', files: ['/usr/sbin/mdadm'] },
    { name: 'quota', version: '4.04-10.el8', summary: 'System administration tools for monitoring users disk usage', files: ['/usr/sbin/xfs_quota', '/usr/sbin/repquota', '/usr/sbin/edquota'] },
  ];

  return {
    version: 2,
    hostname: 'Server01',
    currentUser: 'root',
    userStack: [],
    effectiveGid: undefined,
    cwd: '/root',
    previousCwd: '/root',
    defaultTarget: 'graphical.target',
    umask: '0022',
    users,
    groups,
    fs,
    disks,
    mounts: [
      { device: '/dev/nvme0n1p3', mountPoint: '/', fstype: 'xfs', options: 'rw,relatime,attr2,inode64,noquota' },
      { device: '/dev/nvme0n1p2', mountPoint: '/home', fstype: 'xfs', options: 'rw,relatime,attr2,inode64,noquota' },
    ],
    swaps: [],
    swapMarked: [],
    raids: {},
    lvm: { pvs: [], vgs: [], lvs: [] },
    quotas: { enabled: false, userQuotas: {}, groupQuotas: {}, graceDays: { block: 7, inode: 7 }, usage: {} },
    processes,
    packages: pkgs,
    screenSessions: [],
    aliases: { ll: 'ls -l' },
    firewallEnabled: true,
    sshdRunning: true,
    timezone: 'Asia/Shanghai',
    history: [],
    commandLog: [],
    poweredOn: true,
    jobs: [],
  };
}

export function createBaseSnapshot(): VmState {
  return createInitialState();
}
