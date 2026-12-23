import type { GroupRecord, UserRecord, VmState } from './types';
import { daysSinceEpoch } from './util';

const FAKE_HASH = '$6$simulated$' + 'x'.repeat(43);

function sortedUsers(s: VmState): UserRecord[] {
  return Object.values(s.users).sort((a, b) => a.uid - b.uid);
}

function sortedGroups(s: VmState): GroupRecord[] {
  return Object.values(s.groups).sort((a, b) => a.gid - b.gid);
}

export function renderPasswd(s: VmState): string {
  return (
    sortedUsers(s)
      .map((u) => `${u.name}:x:${u.uid}:${u.gid}:${u.comment}:${u.home}:${u.shell}`)
      .join('\n') + '\n'
  );
}

export function renderGroup(s: VmState): string {
  return (
    sortedGroups(s)
      .map((g) => `${g.name}:x:${g.gid}:${g.members.join(',')}`)
      .join('\n') + '\n'
  );
}

export function renderShadow(s: VmState): string {
  return (
    sortedUsers(s)
      .map((u) => {
        let pw = '!!';
        if (u.passwordSet) pw = (u.locked ? '!' : '') + FAKE_HASH;
        else if (u.locked) pw = '!!'; // 未设密码 + 锁定（passwd -l 对未设密码用户加 ! 后形成 !!，与 PPT 一致）
        return `${u.name}:${pw}:${u.lastChangeDays}:${u.minDays}:${u.maxDays}:${u.warnDays}:${u.inactiveDays ?? ''}:${u.expireDate ?? ''}:::`;
      })
      .join('\n') + '\n'
  );
}

export function renderGshadow(s: VmState): string {
  return (
    sortedGroups(s)
      .map((g) => `${g.name}:!:${g.admins.join(',')}:${g.members.join(',')}`)
      .join('\n') + '\n'
  );
}

export function isSpecialFile(abs: string): boolean {
  return abs === '/etc/passwd' || abs === '/etc/shadow' || abs === '/etc/group' || abs === '/etc/gshadow';
}

export function renderSpecial(s: VmState, abs: string): string | null {
  if (abs === '/etc/passwd') return renderPasswd(s);
  if (abs === '/etc/shadow') return renderShadow(s);
  if (abs === '/etc/group') return renderGroup(s);
  if (abs === '/etc/gshadow') return renderGshadow(s);
  return null;
}

export function nextUid(s: VmState): number {
  const normal = Object.values(s.users).filter((u) => u.uid >= 1000).map((u) => u.uid);
  return (normal.length ? Math.max(...normal) : 999) + 1;
}

export function nextGid(s: VmState): number {
  const normal = Object.values(s.groups).filter((g) => g.gid >= 1000).map((g) => g.gid);
  return (normal.length ? Math.max(...normal) : 999) + 1;
}

export function getUser(s: VmState, name: string): UserRecord | undefined {
  return s.users[name];
}

export function getGroup(s: VmState, name: string): GroupRecord | undefined {
  return s.groups[name];
}

export function findGroupByGid(s: VmState, gid: number): GroupRecord | undefined {
  return Object.values(s.groups).find((g) => g.gid === gid);
}

export function groupOfUserPrimary(s: VmState, u: UserRecord): string {
  return findGroupByGid(s, u.gid)?.name ?? '';
}

export function validUserName(name: string): boolean {
  return /^[a-zA-Z_][a-zA-Z0-9_.-]{0,31}$/.test(name);
}

export function removeUserFromAllGroups(s: VmState, name: string): void {
  for (const g of Object.values(s.groups)) {
    g.members = g.members.filter((m) => m !== name);
    g.admins = g.admins.filter((m) => m !== name);
  }
}

export function newUserRecord(
  name: string,
  uid: number,
  gid: number,
  home: string,
  shell: string,
  comment = '',
): UserRecord {
  return {
    name,
    uid,
    gid,
    comment,
    home,
    shell,
    passwordSet: false,
    locked: false,
    lastChangeDays: daysSinceEpoch(),
    minDays: 0,
    maxDays: 99999,
    warnDays: 7,
  };
}

/** 用户所属所有组（主组 + 附属组）的名字 */
export function userGroupNames(s: VmState, username: string): string[] {
  const u = s.users[username];
  if (!u) return [];
  const names: string[] = [];
  const primary = findGroupByGid(s, u.gid);
  if (primary) names.push(primary.name);
  for (const g of Object.values(s.groups)) {
    if (g.members.includes(username) && !names.includes(g.name)) names.push(g.name);
  }
  return names;
}
