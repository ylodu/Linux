import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { VmSession, commandNames } from '../vm/engine';
import { createInitialState } from '../vm/base';
import type { VmState } from '../vm/types';
import { getDir, resolvePath } from '../vm/vfs';
import VimEditor from '../components/VimEditor';
import ExercisePanel from '../components/ExercisePanel';
import type { ChoiceAnswer, GradeRecord } from '../components/ExercisePanel';
import type { TaskExercise } from '../vm/types';
import { exercises } from '../data/exercises';
import { loadRecords, newRecordId, saveRecords } from '../lib/records';
import type { ExerciseRecord } from '../lib/records';

const VM_KEY = 'linux-review.vm.v2';
const ANSWERS_KEY = 'linux-review.answers.v1';
const GRADES_KEY = 'linux-review.grades.v1';
const SNAPSHOT_KEY = 'linux-review.snapshot.v1';

type LineKind = 'cmd' | 'out' | 'err' | 'sys';

type TermLine = {
  id: number;
  kind: LineKind;
  text: string;
  prompt?: string;
};

type VimState = { path: string; content: string };

function loadVmState(): VmState {
  try {
    const raw = localStorage.getItem(VM_KEY);
    if (raw) {
      const st = JSON.parse(raw) as VmState;
      if (st && st.version === 2 && st.fs && st.disks && st.users && st.lvm && st.quotas) return st;
    }
  } catch {
    // 存档损坏则回到初始快照
  }
  return createInitialState();
}

type SavedSnapshot = { time: number; state: VmState };

function loadSnapshot(): SavedSnapshot | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw) as SavedSnapshot;
    const st = obj?.state;
    if (obj && typeof obj.time === 'number' && st && st.version === 2 && st.fs && st.disks && st.users && st.lvm && st.quotas) return obj;
  } catch {
    // 快照损坏视为没有快照
  }
  return null;
}

function fmtClock(t: number): string {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function loadAnswers(): Record<string, ChoiceAnswer> {
  try {
    const raw = localStorage.getItem(ANSWERS_KEY);
    if (raw) {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      const out: Record<string, ChoiceAnswer> = {};
      for (const [k, v] of Object.entries(obj || {})) {
        if (typeof v === 'string') out[k] = { key: v, submitted: true };
        else if (v && typeof v === 'object' && typeof (v as ChoiceAnswer).key === 'string') {
          out[k] = { key: (v as ChoiceAnswer).key, submitted: !!(v as ChoiceAnswer).submitted };
        }
      }
      return out;
    }
  } catch {
    // 忽略
  }
  return {};
}

function loadGrades(): Record<string, GradeRecord> {
  try {
    const raw = localStorage.getItem(GRADES_KEY);
    if (raw) {
      const obj = JSON.parse(raw) as Record<string, GradeRecord>;
      const out: Record<string, GradeRecord> = {};
      for (const [k, v] of Object.entries(obj || {})) {
        if (v && typeof v === 'object' && Array.isArray(v.results) && typeof v.total === 'number') {
          out[k] = {
            total: v.total,
            passed: typeof v.passed === 'number' ? v.passed : v.results.filter(Boolean).length,
            results: v.results.map(Boolean),
            failedLabels: Array.isArray(v.failedLabels) ? v.failedLabels : [],
            time: typeof v.time === 'number' ? v.time : 0,
          };
        }
      }
      return out;
    }
  } catch {
    // 忽略
  }
  return {};
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略存储失败（如隐私模式）
  }
}

const WELCOME = '模拟虚拟机已启动（Server01，RHEL 8）。在终端输入命令；右侧可选择 PPT 练习或原创题。';

export default function VmPage({ active = true }: { active?: boolean }) {
  const sessionRef = useRef<VmSession | null>(null);
  if (!sessionRef.current) sessionRef.current = new VmSession(loadVmState());
  const session = sessionRef.current;

  const [snapshotTime, setSnapshotTime] = useState<number | null>(() => loadSnapshot()?.time ?? null);

  const [tick, setTick] = useState(0);
  const [lines, setLines] = useState<TermLine[]>([{ id: 0, kind: 'sys', text: WELCOME }]);
  const lineId = useRef(1);
  const [input, setInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const histIdx = useRef(-1);
  const [vim, setVim] = useState<VimState | null>(null);
  const [answers, setAnswers] = useState<Record<string, ChoiceAnswer>>(loadAnswers);
  const [grades, setGrades] = useState<Record<string, GradeRecord>>(loadGrades);
  const [records, setRecords] = useState<ExerciseRecord[]>(loadRecords);
  const termRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 持久化虚拟机状态（仅在浏览器本地存储，不写入任何真实磁盘）
  useEffect(() => {
    try {
      localStorage.setItem(VM_KEY, JSON.stringify(session.state));
    } catch {
      // 忽略存储失败（如隐私模式）
    }
  }, [tick, session]);

  useEffect(() => {
    const el = termRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, tick, vim]);

  useEffect(() => {
    if (!vim) inputRef.current?.focus();
  }, [vim]);

  // 从其它页面切回虚拟机时，重新聚焦终端输入框（页面本身一直保持挂载，输入内容不丢）
  useEffect(() => {
    if (active && !vim) window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [active, vim]);

  const pushLines = (items: { kind: LineKind; text: string }[]) => {
    if (items.length === 0) return;
    setLines((prev) => [...prev, ...items.map((it) => ({ id: lineId.current++, kind: it.kind, text: it.text }))]);
  };

  const submit = (raw: string) => {
    if (vim) return;
    if (!session.state.poweredOn) {
      pushLines([{ kind: 'sys', text: '系统已关机。请点击下方“重新开机”。' }]);
      return;
    }
    const wasInteractive = !!session.interactive;
    const prompt = session.getPrompt();
    const res = session.execute(raw);
    if (res.refresh) {
      // 重启 / 开机：完全刷新终端显示，只保留本次重启的输出
      const outLines = res.output ? res.output.split('\n') : ['虚拟机已重启。'];
      setLines(outLines.map((t) => ({ id: lineId.current++, kind: 'sys' as const, text: t })));
      setInput('');
      histIdx.current = -1;
      setTick((t) => t + 1);
      window.setTimeout(() => inputRef.current?.focus(), 0);
      return;
    }
    const added: TermLine[] = [{ id: lineId.current++, kind: 'cmd', text: raw, prompt }];
    if (res.output) {
      for (const t of res.output.split('\n')) {
        added.push({ id: lineId.current++, kind: res.ok ? 'out' : 'err', text: t });
      }
    }
    if (res.clear) {
      // 清屏：与真实终端一致，连 clear 命令本身也不保留，只留输入提示符
      setLines([]);
    } else {
      setLines((prev) => [...prev, ...added]);
    }
    if (raw.trim() && !wasInteractive) {
      setCmdHistory((prev) => [...prev, raw.trim()]);
    }
    histIdx.current = -1;
    setInput('');
    if (res.vim) setVim(res.vim);
    setTick((t) => t + 1);
    if (!res.vim) window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (session.vim) return;
    submit(input);
  };

  const completeInput = (cur: string): string => {
    const parts = cur.split(' ');
    const last = parts[parts.length - 1] ?? '';
    const state = session.state;
    let candidates: string[] = [];
    if (parts.length === 1 && !last.includes('/')) {
      candidates = commandNames().filter((c) => c.startsWith(last));
    } else {
      const slash = last.lastIndexOf('/');
      const dirPart = slash >= 0 ? last.slice(0, slash + 1) : '';
      const base = slash >= 0 ? last.slice(slash + 1) : last;
      const dirAbs = dirPart ? resolvePath(state, dirPart) : state.cwd;
      const d = getDir(state, dirAbs);
      if (d) {
        candidates = Object.keys(d.children)
          .filter((n) => n.startsWith(base) && (base.startsWith('.') || !n.startsWith('.')))
          .sort()
          .map((n) => `${dirPart}${n}${d.children[n].type === 'dir' ? '/' : ''}`);
      }
    }
    if (candidates.length === 0) return cur;
    let pick: string;
    if (candidates.length === 1) {
      pick = candidates[0];
      if (!pick.endsWith('/')) pick += ' ';
    } else {
      pick = candidates[0];
      for (const c of candidates) {
        while (!c.startsWith(pick)) pick = pick.slice(0, -1);
      }
    }
    parts[parts.length - 1] = pick;
    return parts.join(' ');
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdHistory.length === 0) return;
      const idx = histIdx.current === -1 ? cmdHistory.length - 1 : Math.max(0, histIdx.current - 1);
      histIdx.current = idx;
      setInput(cmdHistory[idx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx.current === -1) return;
      if (histIdx.current >= cmdHistory.length - 1) {
        histIdx.current = -1;
        setInput('');
      } else {
        histIdx.current += 1;
        setInput(cmdHistory[histIdx.current]);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      setInput(completeInput(input));
    }
  };

  const runExternal = (cmd: string) => {
    session.cancelInteractive();
    const prompt = session.getPrompt();
    const res = session.execute(cmd);
    const added: TermLine[] = [{ id: lineId.current++, kind: 'cmd', text: cmd, prompt }];
    if (res.output) {
      for (const t of res.output.split('\n')) added.push({ id: lineId.current++, kind: res.ok ? 'out' : 'err', text: t });
    }
    setLines((prev) => [...prev, ...added]);
    setTick((t) => t + 1);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSaveSnapshot = () => {
    try {
      const time = Date.now();
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ time, state: session.state }));
      setSnapshotTime(time);
      pushLines([{ kind: 'sys', text: `已保存快照（${fmtClock(time)}）：之后点“恢复快照”可回到当前状态。` }]);
    } catch {
      pushLines([{ kind: 'sys', text: '保存快照失败：浏览器本地存储不可用。' }]);
    }
  };

  const handleResetSnapshot = () => {
    const snap = loadSnapshot();
    const tip = snap
      ? `确定恢复到 ${fmtClock(snap.time)} 保存的快照吗？当前虚拟机里未保存的修改会丢失（答题记录保留）。`
      : '还没有保存过快照，将恢复到初始状态。确定继续吗？当前虚拟机里的所有修改将丢失（答题记录保留）。';
    if (!window.confirm(tip)) return;
    session.reset(snap ? snap.state : createInitialState());
    session.discardVim();
    setVim(null);
    setInput('');
    histIdx.current = -1;
    setLines([
      {
        id: lineId.current++,
        kind: 'sys',
        text: snap ? `已恢复快照：虚拟机回到 ${fmtClock(snap.time)} 保存的状态。` : '已恢复初始状态：虚拟机回到初始状态。',
      },
    ]);
    setTick((t) => t + 1);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  // 还原虚拟机：丢弃所有磁盘/用户/分区改动，回到刚创建的初始状态（答题记录与已保存的快照保留）
  const handleFactoryReset = () => {
    if (
      !window.confirm(
        '确定还原虚拟机吗？将恢复到刚创建的初始状态，虚拟机里的所有文件、用户、分区等修改都会丢失（答题记录和已保存的快照保留）。',
      )
    )
      return;
    session.reset(createInitialState());
    session.discardVim();
    setVim(null);
    setInput('');
    histIdx.current = -1;
    setLines([{ id: lineId.current++, kind: 'sys', text: '已还原虚拟机：已恢复到初始状态（文件、用户、磁盘分区均为初始状态）。' }]);
    setTick((t) => t + 1);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleRebootButton = () => {
    if (vim) {
      session.discardVim();
      setVim(null);
    }
    session.cancelInteractive();
    const res = session.state.poweredOn ? session.execute('reboot') : session.boot();
    const outLines = res.output ? res.output.split('\n') : ['虚拟机已重启。'];
    setInput('');
    histIdx.current = -1;
    setLines(outLines.map((t) => ({ id: lineId.current++, kind: 'sys' as const, text: t })));
    setTick((t) => t + 1);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleVimSave = (content: string) => {
    const pathLabel = vim?.path ?? '';
    const msg = session.saveVim(content);
    setVim(null);
    const isErr = msg.startsWith('E212');
    pushLines([{ kind: isErr ? 'err' : 'sys', text: msg || `"${pathLabel}" 已写入` }]);
    setTick((t) => t + 1);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleVimCancel = () => {
    const pathLabel = vim?.path ?? '';
    session.discardVim();
    setVim(null);
    pushLines([{ kind: 'sys', text: `已退出 vim（${pathLabel} 未保存修改）` }]);
    setTick((t) => t + 1);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const pushRecord = (rec: ExerciseRecord) => {
    setRecords((prev) => {
      const next = [rec, ...prev].slice(0, 300);
      saveRecords(next);
      return next;
    });
  };

  const handleSelect = (id: string, key: string) => {
    if (!answers[id]?.submitted) {
      const ex = exercises.find((e) => e.id === id);
      if (ex && ex.kind === 'choice') {
        pushRecord({
          id: newRecordId(),
          kind: 'choice',
          exerciseId: ex.id,
          title: ex.title,
          sourceRef: ex.sourceRef,
          source: ex.source,
          project: ex.project,
          time: Date.now(),
          chosen: key,
          answer: ex.answer,
          correct: key === ex.answer,
        });
      }
    }
    setAnswers((prev) => {
      if (prev[id]?.submitted) return prev;
      const next = { ...prev, [id]: { key, submitted: true } };
      saveJson(ANSWERS_KEY, next);
      return next;
    });
  };

  const handleRetryChoice = (id: string) => {
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[id];
      saveJson(ANSWERS_KEY, next);
      return next;
    });
  };

  const handleGrade = (ex: TaskExercise, results: boolean[]) => {
    const passed = results.filter(Boolean).length;
    const failedLabels = ex.checks.filter((_, i) => !results[i]).map((c) => c.label);
    const time = Date.now();
    pushRecord({
      id: newRecordId(),
      kind: 'task',
      exerciseId: ex.id,
      title: ex.title,
      sourceRef: ex.sourceRef,
      source: ex.source,
      project: ex.project,
      time,
      passed,
      total: ex.checks.length,
      failedLabels,
    });
    const record: GradeRecord = {
      total: ex.checks.length,
      passed,
      results: results.slice(),
      failedLabels,
      time,
    };
    setGrades((prev) => {
      const next = { ...prev, [ex.id]: record };
      saveJson(GRADES_KEY, next);
      return next;
    });
  };

  const handleClearRecords = () => {
    setAnswers({});
    setGrades({});
    setRecords([]);
    saveJson(ANSWERS_KEY, {});
    saveJson(GRADES_KEY, {});
    saveRecords([]);
  };

  const state = session.state;
  const prompt = session.getPrompt();

  return (
    <div className="vm-page">
      <div className="vm-left">
        {vim ? (
          <VimEditor path={vim.path} initial={vim.content} onSave={handleVimSave} onCancel={handleVimCancel} />
        ) : (
          <div
            className="terminal"
            ref={termRef}
            onClick={() => {
              if (session.state.poweredOn) inputRef.current?.focus();
            }}
            role="log"
            aria-label="终端输出"
          >
            {lines.map((l) =>
              l.kind === 'cmd' ? (
                <div key={l.id} className="term-line cmd">
                  <span className="term-prompt">{l.prompt}</span>
                  {l.text}
                </div>
              ) : (
                <div key={l.id} className={`term-line ${l.kind}`}>
                  {l.text || ' '}
                </div>
              ),
            )}
            <form className="term-input-line" onSubmit={handleSubmit}>
              <span className="term-prompt">{prompt}</span>
              <input
                ref={inputRef}
                className="term-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleInputKeyDown}
                disabled={!state.poweredOn}
                placeholder={
                  !state.poweredOn
                    ? '系统已关机，请点击下方“重新开机”'
                    : session.interactive
                      ? '按提示输入后回车…'
                      : '输入命令后回车（↑↓ 历史，Tab 补全）'
                }
                autoFocus
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="命令输入"
              />
            </form>
          </div>
        )}
        <div className="vm-toolbar">
          <button type="button" className="btn" onClick={handleSaveSnapshot} title="把当前虚拟机状态存为快照">
            保存快照
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={handleResetSnapshot}
            title={snapshotTime ? `恢复到 ${fmtClock(snapshotTime)} 保存的快照` : '还没有保存过快照，将恢复到初始状态'}
          >
            恢复快照
          </button>
          <button
            type="button"
            className="btn"
            onClick={handleFactoryReset}
            title="恢复到刚创建的初始状态（清空所有文件/用户/分区改动，答题记录和已保存的快照保留）"
          >
            还原虚拟机
          </button>
          <button type="button" className="btn" onClick={handleRebootButton}>
            {state.poweredOn ? '重启虚拟机' : '重新开机'}
          </button>
          <span className="vm-status">
            {state.currentUser}@{state.hostname} · {state.poweredOn ? '运行中' : '已关机'}
          </span>
        </div>
      </div>
      <ExercisePanel
        state={state}
        tick={tick}
        answers={answers}
        grades={grades}
        records={records}
        onSelect={handleSelect}
        onRetryChoice={handleRetryChoice}
        onGrade={handleGrade}
        onClearRecords={handleClearRecords}
      />
    </div>
  );
}
