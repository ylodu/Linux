import type { VmState } from './types';
import { INITIAL_PROCESSES } from './base';
import { applyFstab, syncQuotaEnabled } from './commands/disk';

/**
 * 重启虚拟机：运行态全部恢复到“刚开机”的状态，
 * 磁盘上的持久化改动（文件、用户/组、分区、fstab 等）保留，并按 /etc/fstab 重新挂载。
 */
export function rebootSystem(s: VmState): string {
  s.poweredOn = true;
  // 登录会话 / Shell 运行态
  s.currentUser = 'root';
  s.userStack = [];
  s.effectiveGid = undefined;
  s.cwd = '/root';
  s.previousCwd = '/root';
  s.umask = '0022';
  s.aliases = { ll: 'ls -l' };
  s.jobs = [];
  s.screenSessions = [];
  s.history = [];
  // 进程与服务恢复到开机默认
  s.processes = INITIAL_PROCESSES.map((p) => ({ ...p }));
  s.firewallEnabled = true;
  s.sshdRunning = true;
  // 按 /etc/fstab 重新挂载（/home 的配额选项等随之生效）
  const msgs = applyFstab(s);
  syncQuotaEnabled(s);
  return ['正在重启系统...', '重启完成（已按 /etc/fstab 重新挂载）', ...msgs].join('\n');
}
