export type TraceReturnState = { scrollTop: number };

const KEY = 'linux-review.traceReturn.v1';

export function saveTraceReturn(state: TraceReturnState): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 忽略存储失败（如隐私模式）
  }
}

export function readTraceReturn(): TraceReturnState | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw) as { scrollTop?: unknown };
    return typeof obj?.scrollTop === 'number' ? { scrollTop: obj.scrollTop } : null;
  } catch {
    return null;
  }
}

export function clearTraceReturn(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // 忽略
  }
}
