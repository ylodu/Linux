import type { TaskExercise } from '../../vm/types';
import {
  ck,
  exists,
  group,
  isDir,
  notExists,
  ran,
  ranWith,
  rawIncludes,
  user,
  userInGroup,
} from '../../vm/checks';
import { st, task } from './helpers';

export const ppt3: TaskExercise[] = [
  task({
    id: 'P3-01',
    project: 3,
    title: '课堂小练习1：创建 user_example 与 example_group',
    sourceRef: 'PPT 练习 · 项目3 P23 课堂小练习1',
    steps: [
      st('创建一个新组 example_group，GID 为 2024。', 'groupadd -g 2024 example_group'),
      st('创建新用户 user_example：UID 2024，属于 example_group，主目录 /home/example，默认 shell /bin/bash。', 'useradd -u 2024 -g example_group -d /home/example -s /bin/bash user_example'),
      st('为 user_example 设置初始密码 Start2024!。', 'echo "Start2024!" | passwd --stdin user_example\n（或 passwd user_example 后按提示输入两次）'),
      st('确认在 /etc/passwd 和 /etc/shadow 文件中 user_example 的相关设置正确无误。', 'grep user_example /etc/passwd\ngrep user_example /etc/shadow'),
    ],
    checks: [
      ck('组 example_group 存在且 GID=2024', (s) => group(s, 'example_group')?.gid === 2024),
      ck('用户 user_example 存在：UID 2024、主组 2024、家目录 /home/example、Shell /bin/bash', (s) => {
        const u = user(s, 'user_example');
        return !!u && u.uid === 2024 && u.gid === 2024 && u.home === '/home/example' && u.shell === '/bin/bash';
      }),
      ck('已设置密码（shadow 中不再是 !!）', (s) => user(s, 'user_example')?.passwordSet === true),
      ck('用 grep 查看了 /etc/passwd 与 /etc/shadow', (_s, log) => rawIncludes(log, '/etc/passwd') && rawIncludes(log, '/etc/shadow')),
    ],
  }),
  task({
    id: 'P3-02',
    project: 3,
    title: '课堂小练习2：改密与密码策略',
    sourceRef: 'PPT 练习 · 项目3 P24 课堂小练习2',
    steps: [
      st('假设你是 root，把 user_example 的密码修改为 New2024Start!。', 'echo "New2024Start!" | passwd --stdin user_example'),
      st('作为 user_example 用户，尝试修改自己的密码为 Example2024!，完成后退出。', 'su - user_example\npasswd\n（按提示输入两次新密码）\nexit'),
      st('解释为什么普通用户不能修改其他用户的密码。', 'passwd 命令只允许 root 修改任意用户密码；普通用户只能修改自己的密码（对其他用户执行会提示权限不足）。'),
      st('为 user_example 设置密码最短使用期限 10 天、最长 90 天、到期前 7 天开始提醒。', 'chage -m 10 -M 90 -W 7 user_example'),
      st('检查 user_example 的密码策略，确认设置生效。', 'chage -l user_example'),
    ],
    checks: [
      ck('user_example 密码策略：最短 10、最长 90、警告 7 天', (s) => {
        const u = user(s, 'user_example');
        return !!u && u.minDays === 10 && u.maxDays === 90 && u.warnDays === 7;
      }),
      ck('曾用 su - user_example 切换身份并执行 passwd', (_s, log) => log.some((e) => e.argv[0] === 'su' && e.argv.includes('user_example')) && ran(log, 'passwd')),
      ck('用 chage -l 查看了策略', (_s, log) => ranWith(log, 'chage', (argv) => argv.includes('-l'))),
    ],
  }),
  task({
    id: 'P3-03',
    project: 3,
    title: '课堂小练习3：新建 newuser / testuser / advanceduser',
    sourceRef: 'PPT 练习 · 项目3 P25 课堂小练习3',
    note: 'PPT 原稿要求 advanceduser 的密码过期时间为 90 天；可用 chage -M 90 或 passwd -x 90 实现。',
    steps: [
      st('使用 useradd 创建一个新用户 newuser（不指定任何选项），再用 grep 从 /etc/passwd 验证。', 'useradd newuser\ngrep newuser /etc/passwd'),
      st('创建新组 testgroup（GID 2020）；创建用户 testuser：UID 2020，属于 testgroup，主目录 /home/testuser，shell /bin/bash。', 'groupadd -g 2020 testgroup\nuseradd -u 2020 -g testgroup -d /home/testuser -s /bin/bash testuser'),
      st('为 testuser 设置一个新密码。', 'passwd testuser'),
      st('创建用户 advanceduser：UID 3030，主目录 /home/advanced，shell /usr/bin/fish，并设置密码过期时间为 90 天（别忘了先设置密码）。', 'useradd -u 3030 -d /home/advanced -s /usr/bin/fish advanceduser\npasswd advanceduser\nchage -M 90 advanceduser\n（或 passwd -x 90 advanceduser）'),
    ],
    checks: [
      ck('newuser 已创建（默认 UID 从 1008 起）', (s) => {
        const u = user(s, 'newuser');
        return !!u && u.uid >= 1008;
      }),
      ck('testgroup GID=2020，testuser 属性正确且已设密码', (s) => {
        const g = group(s, 'testgroup');
        const u = user(s, 'testuser');
        return !!g && g.gid === 2020 && !!u && u.uid === 2020 && u.gid === 2020 && u.home === '/home/testuser' && u.shell === '/bin/bash' && u.passwordSet;
      }),
      ck('advanceduser：UID 3030、家目录 /home/advanced、Shell /usr/bin/fish、密码已设、最长 90 天', (s) => {
        const u = user(s, 'advanceduser');
        return !!u && u.uid === 3030 && u.home === '/home/advanced' && u.shell === '/usr/bin/fish' && u.passwordSet && u.maxDays === 90;
      }),
    ],
  }),
  task({
    id: 'P3-04',
    project: 3,
    title: '课堂小练习4：intern01 账号全流程',
    sourceRef: 'PPT 练习 · 项目3 P26 课堂小练习4',
    steps: [
      st('使用 useradd 创建用户 intern01：UID 2024，登录 shell /bin/bash。', 'useradd -u 2024 -s /bin/bash intern01'),
      st('为 intern01 设置初始密码（例如 123456）。', 'passwd intern01'),
      st('用 chage 设置：密码最长 60 天、最短 2 天、过期前 7 天提醒。', 'chage -M 60 -m 2 -W 7 intern01'),
      st('用 chage 列出该账户口令属性的各个数值，检查设置是否生效。', 'chage -l intern01'),
      st('用 passwd 命令锁定账号；确认后使用命令将该账号连同其主目录一起彻底删除。', 'passwd -l intern01\nuserdel -r intern01'),
    ],
    checks: [
      ck('创建 intern01 时指定了 UID 2024 与 shell /bin/bash', (_s, log) => ranWith(log, 'useradd', (argv) => argv.join(' ').includes('2024') && argv.join(' ').includes('/bin/bash') && argv.includes('intern01'))),
      ck('为 intern01 设置过密码', (_s, log) => log.some((e) => (e.argv[0] === 'passwd' || e.raw.includes('passwd')) && e.raw.includes('intern01'))),
      ck('用 chage 设置了 -M 60 -m 2 -W 7 并用 -l 检查', (_s, log) =>
        ranWith(log, 'chage', (argv) => argv.join(' ').includes('-M 60') && argv.join(' ').includes('-m 2') && argv.join(' ').includes('-W 7')) &&
        ranWith(log, 'chage', (argv) => argv.includes('-l'))),
      ck('锁定并连同主目录删除了 intern01', (s, log) =>
        notExists(s, '/home/intern01') && !user(s, 'intern01') &&
        log.some((e) => e.argv[0] === 'passwd' && e.argv.includes('-l')) &&
        log.some((e) => e.argv[0] === 'userdel' && e.argv.includes('-r') && e.argv.includes('intern01'))),
    ],
  }),
  task({
    id: 'P3-05',
    project: 3,
    title: '课堂小练习5：tom 晋升、限制登录、迁移家目录、加组与锁定',
    sourceRef: 'PPT 练习 · 项目3 P35 课堂小练习5',
    steps: [
      st('创建新用户 tom，并设置初始化密码 123456。', 'useradd tom\necho "123456" | passwd --stdin tom'),
      st('用 usermod 添加备注信息 Senior_Developer，并将 UID 修改为 3005。', 'usermod -c "Senior_Developer" -u 3005 tom'),
      st('禁止 tom 通过正常命令行界面登录系统：把默认登录 shell 改为 /sbin/nologin。', 'usermod -s /sbin/nologin tom'),
      st('把 tom 的主目录从 /home/tom 整体搬迁到 /var/tom，并确保旧家目录的数据自动转移。', 'usermod -d /var/tom -m tom'),
      st('将 tom 加入到扩展组 project_x（不存在则先创建）。', 'groupadd project_x\nusermod -aG project_x tom'),
      st('用 usermod 锁定账号，再用命令解锁。', 'usermod -L tom\nusermod -U tom'),
    ],
    checks: [
      ck('tom：UID 3005、注释 Senior_Developer、Shell /sbin/nologin、家目录 /var/tom', (s) => {
        const u = user(s, 'tom');
        return !!u && u.uid === 3005 && u.comment === 'Senior_Developer' && u.shell === '/sbin/nologin' && u.home === '/var/tom' && u.passwordSet;
      }),
      ck('新家目录 /var/tom 已创建并迁移', (s) => isDir(s, '/var/tom') && notExists(s, '/home/tom')),
      ck('tom 已加入附属组 project_x', (s) => userInGroup(s, 'tom', 'project_x')),
      ck('执行过锁定（usermod -L）与解锁（usermod -U）', (s, log) => {
        const locked =
          log.some((e) => e.argv[0] === 'usermod' && e.argv.includes('-L') && e.argv.includes('tom')) ||
          log.some((e) => e.argv[0] === 'passwd' && e.argv.includes('-l') && e.argv.includes('tom'));
        const unlocked =
          log.some((e) => e.argv[0] === 'usermod' && e.argv.includes('-U') && e.argv.includes('tom')) ||
          log.some((e) => e.argv[0] === 'passwd' && e.argv.includes('-u') && e.argv.includes('tom'));
        return s.users.tom?.locked === false && locked && unlocked;
      }),
    ],
  }),
  task({
    id: 'P3-06',
    project: 3,
    title: '课堂小练习6：teamA 与 alice 创建 / 修改 / 删除',
    sourceRef: 'PPT 练习 · 项目3 P51 课堂小练习6',
    steps: [
      st('创建一个名为 teamA 的组（不指定 GID）。', 'groupadd teamA'),
      st('创建用户 alice：UID 5001，加入 teamA 组，主目录 /home/alice，默认 shell /bin/bash。', 'useradd -u 5001 -G teamA -d /home/alice -s /bin/bash alice'),
      st('用 usermod 将 alice 的 UID 修改为 5010。', 'usermod -u 5010 alice'),
      st('将 alice 的主目录改为 /home/newalice，并确保更改后能正常登录到新主目录（迁移数据）。', 'usermod -d /home/newalice -m alice'),
      st('为 alice 添加附属组 teamB（不存在则先创建）。', 'groupadd teamB\nusermod -aG teamB alice'),
      st('使用 userdel 删除 alice 用户，并确保同时删除其主目录；再删除 teamA 和 teamB 组。', 'userdel -r alice\ngroupdel teamA\ngroupdel teamB'),
    ],
    checks: [
      ck('创建过 teamA 并把 alice 加入 teamA（-G）', (_s, log) => ranWith(log, 'groupadd', (argv) => argv.includes('teamA')) && ranWith(log, 'useradd', (argv) => argv.includes('-G') && argv.join(' ').includes('teamA'))),
      ck('修改过 UID 为 5010、迁移家目录到 /home/newalice、加入 teamB', (_s, log) =>
        ranWith(log, 'usermod', (argv) => argv.join(' ').includes('5010')) &&
        ranWith(log, 'usermod', (argv) => argv.join(' ').includes('/home/newalice') && argv.includes('-m')) &&
        ranWith(log, 'usermod', (argv) => argv.join(' ').includes('teamB'))),
      ck('alice 已连同主目录删除，teamA / teamB 组已删除', (s, log) =>
        !user(s, 'alice') && notExists(s, '/home/alice') && notExists(s, '/home/newalice') &&
        !group(s, 'teamA') && !group(s, 'teamB') &&
        log.some((e) => e.argv[0] === 'userdel' && e.argv.includes('-r'))),
    ],
  }),
  task({
    id: 'P3-07',
    project: 3,
    title: '课堂小练习7：developers 与 bob 组管理',
    sourceRef: 'PPT 练习 · 项目3 P52 课堂小练习7',
    steps: [
      st('使用 groupadd 创建 developers 组，并用命令查询 /etc/group 确认创建成功。', 'groupadd developers\ngrep developers /etc/group'),
      st('创建用户 bob：UID 6001，加入 developers 组，主目录 /home/bob，默认 shell /bin/bash。', 'useradd -u 6001 -G developers -d /home/bob -s /bin/bash bob'),
      st('查询 /etc/passwd 确认 bob 已创建并检查属性。', 'grep bob /etc/passwd'),
      st('创建 testers 组；用 usermod 将 bob 加入 testers 作为附属组；用 id bob 验证。', 'groupadd testers\nusermod -aG testers bob\nid bob'),
      st('用 userdel 删除 bob 用户（不加 -r），查看家目录 /home/bob 是否保留。', 'userdel bob\nls -ld /home/bob'),
      st('删除 developers 和 testers 组，并用 grep 确认 bob 与两个组已从 /etc/passwd、/etc/group 中删除。', 'groupdel developers\ngroupdel testers\ngrep bob /etc/passwd\ngrep -E "developers|testers" /etc/group'),
    ],
    checks: [
      ck('创建过 developers、testers，并把 bob 加入 developers 与 testers', (_s, log) =>
        ranWith(log, 'groupadd', (argv) => argv.includes('developers')) &&
        ranWith(log, 'groupadd', (argv) => argv.includes('testers')) &&
        ranWith(log, 'useradd', (argv) => argv.join(' ').includes('6001') && argv.join(' ').includes('developers')) &&
        ranWith(log, 'usermod', (argv) => argv.join(' ').includes('testers'))),
      ck('用 id bob 验证过所属组', (_s, log) => ranWith(log, 'id', (argv) => argv.includes('bob'))),
      ck('用 userdel（不带 -r）删除 bob，家目录 /home/bob 保留', (s, log) =>
        !user(s, 'bob') && isDir(s, '/home/bob') &&
        log.some((e) => e.argv[0] === 'userdel' && e.argv.includes('bob') && !e.argv.includes('-r'))),
      ck('developers 与 testers 组已删除', (s) => !group(s, 'developers') && !group(s, 'testers')),
    ],
  }),
  task({
    id: 'P3-08',
    project: 3,
    title: '综合实战任务一：dev_team / qa_team / coder01 完整流程',
    sourceRef: 'PPT 练习 · 项目3 P53 综合实战任务一',
    steps: [
      st('创建开发组 dev_team（GID 3000）和测试组 qa_team。', 'groupadd -g 3000 dev_team\ngroupadd qa_team'),
      st('创建用户 coder01：UID 3000，主组 dev_team，默认 shell /bin/bash（主目录用系统默认）。', 'useradd -u 3000 -g dev_team -s /bin/bash coder01'),
      st('为 coder01 设置初始密码（如 123456），并用 chage 配置：最长 60 天、最短 2 天、提前 7 天提醒。', 'echo "123456" | passwd --stdin coder01\nchage -M 60 -m 2 -W 7 coder01'),
      st('用 usermod 为 coder01 添加备注 Core_Dev，并加入 qa_team 附属组；用 id 验证所属组。', 'usermod -c "Core_Dev" -aG qa_team coder01\nid coder01'),
      st('将 coder01 的主目录从 /home/coder01 更改并迁移至 /var/coder01。', 'usermod -d /var/coder01 -m coder01'),
      st('锁定 coder01 账号，确认后用一条命令将其连同主目录彻底删除；最后删除 dev_team 和 qa_team。', 'usermod -L coder01\nuserdel -r coder01\ngroupdel dev_team\ngroupdel qa_team'),
    ],
    checks: [
      ck('创建了 dev_team(GID 3000)、qa_team 与 coder01(UID 3000, 主组 dev_team)', (_s, log) =>
        ranWith(log, 'groupadd', (argv) => argv.join(' ').includes('3000') && argv.includes('dev_team')) &&
        ranWith(log, 'groupadd', (argv) => argv.includes('qa_team')) &&
        ranWith(log, 'useradd', (argv) => argv.join(' ').includes('3000') && argv.join(' ').includes('dev_team') && argv.includes('coder01'))),
      ck('设置过密码与密码策略（60/2/7）', (_s, log) =>
        log.some((e) => e.raw.includes('coder01') && (e.argv[0] === 'passwd' || e.argv[0] === 'echo')) &&
        ranWith(log, 'chage', (argv) => argv.join(' ').includes('60') && argv.join(' ').includes('2') && argv.join(' ').includes('7'))),
      ck('添加备注 Core_Dev、加入 qa_team 并用 id 验证', (_s, log) =>
        ranWith(log, 'usermod', (argv) => argv.join(' ').includes('Core_Dev') && argv.join(' ').includes('qa_team')) && ranWith(log, 'id', (argv) => argv.includes('coder01'))),
      ck('迁移家目录到 /var/coder01 并锁定过账号', (_s, log) =>
        ranWith(log, 'usermod', (argv) => argv.join(' ').includes('/var/coder01') && argv.includes('-m')) &&
        log.some((e) => e.argv[0] === 'usermod' && e.argv.includes('-L'))),
      ck('coder01 连同主目录已删除，两个组已删除', (s, log) =>
        !user(s, 'coder01') && notExists(s, '/var/coder01') && !group(s, 'dev_team') && !group(s, 'qa_team') &&
        log.some((e) => e.argv[0] === 'userdel' && e.argv.includes('-r'))),
    ],
  }),
  task({
    id: 'P3-09',
    project: 3,
    title: '综合实战任务二：表格账号创建 myuser1~3',
    sourceRef: 'PPT 练习 · 项目3 P54 综合实战任务二',
    scenario: '账号要求：myuser1（全名/注释 1st user，附属组 mygroup1，可登录，密码 Password）；myuser2（2nd user，附属组 mygroup1，可登录，密码 Password）；myuser3（3rd user，无额外组，不可登录，密码 password）。',
    steps: [
      st('创建 mygroup1 组。', 'groupadd mygroup1'),
      st('创建 myuser1：注释 1st user，附属组 mygroup1。', 'useradd -c "1st user" -G mygroup1 myuser1'),
      st('创建 myuser2：注释 2nd user，附属组 mygroup1。', 'useradd -c "2nd user" -G mygroup1 myuser2'),
      st('创建 myuser3：注释 3rd user，禁止登录（shell 为 /sbin/nologin），不加入 mygroup1。', 'useradd -c "3rd user" -s /sbin/nologin myuser3'),
      st('分别为三个用户设置密码（myuser1/myuser2 为 Password，myuser3 为 password）。', 'echo "Password" | passwd --stdin myuser1\necho "Password" | passwd --stdin myuser2\necho "password" | passwd --stdin myuser3'),
    ],
    checks: [
      ck('mygroup1 组存在，myuser1 / myuser2 已加入', (s) => !!group(s, 'mygroup1') && userInGroup(s, 'myuser1', 'mygroup1') && userInGroup(s, 'myuser2', 'mygroup1')),
      ck('myuser1 注释为 1st user 且可登录', (s) => {
        const u = user(s, 'myuser1');
        return !!u && u.comment === '1st user' && u.shell === '/bin/bash' && u.passwordSet;
      }),
      ck('myuser2 注释为 2nd user 且可登录', (s) => {
        const u = user(s, 'myuser2');
        return !!u && u.comment === '2nd user' && u.shell === '/bin/bash' && u.passwordSet;
      }),
      ck('myuser3 注释为 3rd user、Shell 为 /sbin/nologin、未加入 mygroup1 且已设密码', (s) => {
        const u = user(s, 'myuser3');
        return !!u && u.comment === '3rd user' && u.shell === '/sbin/nologin' && !userInGroup(s, 'myuser3', 'mygroup1') && u.passwordSet;
      }),
    ],
  }),
];

void exists;
