import { notes } from './notes';
import { correctionMap } from './corrections';
import type { NoteItem } from '../vm/types';

/** 考点条目的可搜索文本（标题、概要、小节、公式、关键词、对比表、勘误） */
export function noteHaystack(item: NoteItem): string {
  const parts: string[] = [item.title, item.summary ?? '', item.section, ...(item.formulas ?? []), ...(item.keywords ?? [])];
  for (const c of item.compare ?? []) parts.push(c.left, c.right, c.note);
  if (item.correctionId) {
    const cr = correctionMap[item.correctionId];
    if (cr) parts.push(cr.pptOriginal, cr.correct, cr.location);
  }
  return parts.join(' ').toLowerCase();
}

/** 提取 ASCII 词（命令名、路径片段、选项等），用于匹配 */
function asciiTokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z][a-z0-9_.-]{1,}/g) ?? [];
}

/** 纯 ASCII 关键词按“整词”匹配，避免单字母关键词（如 vim 的 i / a / o）误命中 find 之类的词 */
function includesKeyword(lowerText: string, keyword: string): boolean {
  if (!/^[a-z0-9_.\-]+$/.test(keyword)) return lowerText.includes(keyword);
  const esc = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9_])${esc}($|[^a-z0-9_])`).test(lowerText);
}

/**
 * 人工整理的「关键词 → 考点」规则表，越靠前优先级越高。
 * 同一段文字命中多条时，优先选与错题所属项目相同的考点。
 */
const RULES: { re: RegExp; note: string }[] = [
  // ---------- 项目 2：命令类 ----------
  { re: /:wq!?|:q!|:set nu|:w\b|末行/, note: 'p2-vim-cmds' },
  { re: /\bvim\b/, note: 'p2-vim-modes' },
  { re: /\bscreen\b/, note: 'p2-screen' },
  { re: /\balias\b|\bunalias\b|\bhistory\b|\bclear\b|\bwget\b|\bwho\b|别名/, note: 'p2-misc' },
  { re: /\bps\s+-/, note: 'p2-ps' },
  { re: /\b(kill|killall|pidof|top)\b/, note: 'p2-kill' },
  { re: /\b(jobs|bg|fg)\b|作业控制/, note: 'p2-jobs' },
  { re: /\buname\b/, note: 'p2-uname' },
  { re: /\b(date|cal)\b|timedatectl|时区/, note: 'p2-time' },
  { re: /\bfree\b|交换空间/, note: 'p2-free' },
  { re: /\bdd\b|生成了\s*\d+(\.\d+)?\s*(MB|GB|KB)/, note: 'p2-dd' },
  { re: /\bwhereis\b/, note: 'p2-whereis' },
  { re: /\brpm\b/, note: 'p2-rpm' },
  { re: /\btar\b|\.tar(\.gz)?\b|压缩包|归档|解压|打包/, note: 'p2-tar' },
  { re: /\bgrep\b|过滤|注释行|空行|有效配置行|反向匹配|正则/, note: 'p2-grep' },
  { re: /\bfind\b|查找结果/, note: 'p2-find' },
  { re: /\bhead\b|\btail\b|前\s*\d+\s*行|最后\s*\d+\s*行/, note: 'p2-head-tail' },
  { re: /\bmore\b|\bless\b/, note: 'p2-more-less' },
  { re: /\bcat\b/, note: 'p2-cat' },
  { re: /\bls\b|\bll\b/, note: 'p2-ls' },
  { re: /\bpwd\b|\bcd\b|子目录|父目录|退回.*上级|当前位于/, note: 'p2-pwd-cd' },
  { re: /\bmkdir\b|\brmdir\b|创建.*目录|目录.*已创建/, note: 'p2-mkdir-rmdir' },
  { re: /\btouch\b|创建.*文件|新建.*文件|空文件.*已创建|写出了/, note: 'p2-touch' },
  { re: /\bcp\b|复制|备份/, note: 'p2-cp' },
  { re: /\bmv\b|\brm\b|重命名|移动|删除/, note: 'p2-mv-rm' },
  { re: /管道|\||分号/, note: 'p2-pipe' },
  { re: /路径/, note: 'p2-path' },
  { re: /命令格式|后台运行|命令行/, note: 'p2-basic' },

  // ---------- 项目 3：用户与组 ----------
  { re: /\bchage\b|密码策略/, note: 'p3-chage' },
  { re: /\buserdel\b|删除用户|连同主目录|主目录.*删除/, note: 'p3-userdel' },
  { re: /usermod\s+-[LU]\b|锁定|解锁|禁用.*账户|恢复.*账户/, note: 'p3-lock' },
  { re: /\busermod\b|附属组|-aG\b|家目录.*迁移|加入/, note: 'p3-usermod' },
  { re: /\buseradd\b|默认 UID|创建.*(用户|账号)|用户.*已创建|Shell\b|注释|nologin|可登录/, note: 'p3-useradd' },
  { re: /执行\s*passwd|\bpasswd\s+-|\bpasswd\s*$|设置过?密码|密码已设|已设密码|密码已设置|密码均已设/, note: 'p3-passwd-cmd' },
  { re: /\bgpasswd\b|加入.*组/, note: 'p3-gpasswd' },
  { re: /\bgroup(add|mod|del)\b|组已删除|组存在|组.*已创建|GID=/, note: 'p3-groupmgr' },
  { re: /\/etc\/passwd/, note: 'p3-passwd' },
  { re: /\/etc\/shadow|\bshadow\b/, note: 'p3-shadow' },
  { re: /\/etc\/group|gshadow/, note: 'p3-group' },
  { re: /login\.defs/, note: 'p3-logindefs' },
  { re: /\bUID\b|\bGID\b/, note: 'p3-uid' },
  { re: /\bsu\s+-?/, note: 'p3-su' },
  { re: /\b(whoami|newgrp)\b|用\s*id\b|\bid\s+[a-z]/, note: 'p3-other' },

  // ---------- 项目 4：文件系统与权限 ----------
  { re: /2770|\/srv\/ahome|共享目录/, note: 'p4-sgid-case' },
  { re: /\bchown\b|所有者已改为/, note: 'p4-chown' },
  { re: /\b(setfacl|getfacl)\b|\bACL\b/, note: 'p4-acl' },
  { re: /\b(chattr|lsattr)\b|隐藏属性|不可修改属性|带\s*\+?[ia]\s*属性|不可修改/, note: 'p4-chattr' },
  { re: /\bumask\b/, note: 'p4-umask' },
  { re: /SUID|SGID|Sticky/, note: 'p4-special' },
  { re: /chmod\s+[ugo]+[+\-=]|go-[rxw]+|[ugo]+=[rwx]+/, note: 'p4-chmod-sym' },
  { re: /\bchmod\b|权限为\s*[0-7]{3}/, note: 'p4-chmod-num' },
  { re: /权限位|权限末尾|rwx|rw-|r--/, note: 'p4-perm-bits' },
  { re: /\bls\s+-l\b|\bll\b/, note: 'p4-lsl' },
  { re: /\bExt4\b|\bXFS\b/i, note: 'p4-fstypes' },

  // ---------- 项目 5：硬盘管理 ----------
  { re: /uquota|grpquota|批量建号|addaccount|myquotagrp\s*组\s*与|myquota\d\s*~\s*5/, note: 'p5-quota-fstab' },
  { re: /\b(xfs_quota|edquota|repquota)\b|配额报表/, note: 'p5-quota-flow' },
  { re: /配额|quota|bsoft|bhard|超出硬盘限额/, note: 'p5-quota-concept' },
  { re: /fstab|自动挂载|永久挂载/, note: 'p5-fstab' },
  { re: /\b(pvcreate|vgcreate|lvcreate|pvremove|vgremove|lvremove|vgextend|lvextend|vgreduce|lvreduce|pvs|vgs|lvs|pvscan|vgscan|lvscan)\b|扩容|缩容/, note: 'p5-lvm-flow' },
  { re: /\bLVM\b|物理卷|卷组|逻辑卷|\blv0\b|\bvg0\b|\bPV\b|\bVG\b|\bLV\b/, note: 'p5-lvm-concept' },
  { re: /--fail|--remove|--add|故障恢复|mdadm\s+-S|停止\s*RAID|fail\s*→/, note: 'p5-raid-recover' },
  { re: /\bmdadm\b|RAID\s*5/, note: 'p5-mdadm' },
  { re: /RAID\s*[013]\b/, note: 'p5-raid-levels' },
  { re: /奇偶校验|条带/, note: 'p5-raid-parity' },
  { re: /\bmkswap\b|\bswapon\b|\bswapoff\b|\bswap\b|交换空间|swapfile/, note: 'p5-swap' },
  { re: /\bfsck\b/, note: 'p5-fsck' },
  { re: /\bdf\s+-|\bdu\s+-/, note: 'p5-df-du' },
  { re: /\bmkfs\b|格式化|创建\s*xfs|为\s*(xfs|ext4|ext3|vfat)\b/, note: 'p5-mkfs' },
  { re: /\bmount\b|\bumount\b|挂载|卸载/, note: 'p5-mount' },
  { re: /\blsblk\b|fdisk\s+-l/, note: 'p5-lsblk' },
  { re: /\bfdisk\b|主分区|扩展分区|逻辑分区|分区类型|分区已删除|删除.*分区|创建了?\s*\d+\s*个.*分区|类型.*(82|83|8e|fd)|(82|83|8e|fd)/, note: 'p5-fdisk-keys' },
  { re: /MBR|GPT|分区表/, note: 'p5-mbr-gpt' },
  { re: /命名规则|设备命名/, note: 'p5-naming' },
  { re: /接口|SATA|SCSI|IDE|SSD|HDD/, note: 'p5-interfaces' },

  // ---------- 项目 1：基础 ----------
  { re: /重置.*root|rd\.break/, note: 'p1-rootpw' },
  { re: /systemctl|systemd|运行目标|multi-user|graphical|初始化进程/, note: 'p1-systemd' },
  { re: /\bshutdown\b|\breboot\b|\bpoweroff\b|\bhalt\b|关机|重启/, note: 'p1-shutdown' },
  { re: /主机名|hostnamectl/, note: 'p1-hostname' },
  { re: /\b(dnf|yum)\b|软件源|仓库/, note: 'p1-dnf' },
  { re: /sshd|远程连接/, note: 'p1-remote' },
  { re: /内核版本|发行版|redhat-release/, note: 'p1-version' },
];

const noteMap = new Map(notes.map((n) => [n.id, n]));

function ruleMatches(text: string, project?: number): { item: NoteItem; score: number }[] {
  const best = new Map<string, number>();
  RULES.forEach((rule, idx) => {
    if (!rule.re.test(text)) return;
    const item = noteMap.get(rule.note);
    if (!item) return;
    // 规则越靠前分越高；与错题同项目的考点再加 2000 分
    const score = 5000 - idx + (project && item.project === project ? 2000 : 0);
    if (!best.has(item.id) || best.get(item.id)! < score) best.set(item.id, score);
  });
  return [...best.entries()]
    .map(([id, score]) => ({ item: noteMap.get(id)!, score }))
    .sort((a, b) => b.score - a.score);
}

function heuristicMatches(text: string, project?: number): { item: NoteItem; score: number }[] {
  const lower = text.toLowerCase();
  const words = new Set(asciiTokens(text));
  return notes
    .map((item, idx) => {
      let score = 0;
      for (const kw of item.keywords ?? []) {
        const k = kw.toLowerCase().trim();
        if (k && includesKeyword(lower, k)) score += 8;
      }
      for (const token of asciiTokens(item.title)) {
        if (words.has(token)) score += 4;
      }
      const cmds = new Set<string>();
      for (const f of item.formulas ?? []) {
        const first = asciiTokens(f)[0];
        if (first) cmds.add(first);
      }
      for (const c of cmds) {
        if (words.has(c)) score += 5;
      }
      if (project && item.project === project && score > 0) score += 3;
      return { item, score, idx };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((x) => ({ item: x.item, score: x.score }));
}

/**
 * 根据一段文字（如错题的知识点 / 题干）找回对应的考点条目。
 * text 是主要依据（得分点文字 / 题干），context（题目标题等）只在主依据没命中规则时才参考，
 * 避免标题里出现多个命令时把每条得分点都带偏。
 */
export function matchNotes(
  text: string,
  opts: { limit?: number; project?: number; context?: string } = {},
): NoteItem[] {
  const limit = opts.limit ?? 1;
  const combined = opts.context ? `${text} ${opts.context}` : text;
  let ruled = ruleMatches(text, opts.project);
  if (ruled.length === 0 && opts.context) ruled = ruleMatches(combined, opts.project);
  if (ruled.length > 0) return ruled.slice(0, limit).map((x) => x.item);
  return heuristicMatches(combined, opts.project)
    .slice(0, limit)
    .map((x) => x.item);
}
