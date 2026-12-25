import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChoiceExercise, Exercise, TaskExercise, VmState } from '../vm/types';
import { exercises, sortedExercises } from '../data/exercises';
import { matchNotes } from '../data/noteSearch';
import { clearTraceReturn, readTraceReturn, saveTraceReturn } from '../lib/traceReturn';
import type { ExerciseRecord } from '../lib/records';

const PROJECT_NAMES: Record<number, string> = {
  1: '项目1 认识与安装 Linux',
  2: '项目2 常用命令',
  3: '项目3 用户和组',
  4: '项目4 文件系统与权限',
  5: '项目5 硬盘管理',
};

function formatTime(t: number): string {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export type ChoiceAnswer = { key: string; submitted: boolean };

export type GradeRecord = {
  total: number;
  passed: number;
  results: boolean[];
  failedLabels: string[];
  time: number;
};

type Props = {
  state: VmState;
  tick: number;
  answers: Record<string, ChoiceAnswer>;
  grades: Record<string, GradeRecord>;
  records: ExerciseRecord[];
  onSelect: (id: string, key: string) => void;
  onRetryChoice: (id: string) => void;
  onGrade: (ex: TaskExercise, results: boolean[]) => void;
  onClearRecords: () => void;
};

type Status = 'todo' | 'weak' | 'done';

type TaskCardProps = {
  ex: TaskExercise;
  state: VmState;
  grade?: GradeRecord;
  focused?: boolean;
  onGrade: (ex: TaskExercise, results: boolean[]) => void;
};

function TaskCard({ ex, state, grade, focused, onGrade }: TaskCardProps) {
  const liveResults = ex.checks.map((c) => {
    try {
      return c.evaluate(state, state.commandLog);
    } catch {
      return false;
    }
  });
  const results = grade ? grade.results : null;
  const allPass = !!grade && grade.total > 0 && grade.passed === grade.total;
  const showClean = !!ex.needsCleanDisk && !allPass;

  return (
    <article
      id={`ex-card-${ex.id}`}
      className={`ex-card${allPass ? ' done' : ''}${showClean ? ' clean-hint' : ''}${focused ? ' focus' : ''}`}
    >
      <div className="ex-head">
        <span className={`badge ${ex.source === 'ppt' ? 'badge-ppt' : 'badge-original'}`}>{ex.sourceRef}</span>
        {ex.elective && <span className="badge badge-elective">选修</span>}
        {grade && <span className={`badge ${allPass ? 'badge-done' : 'badge-weak'}`}>{allPass ? '已掌握' : '需巩固'}</span>}
      </div>
      <div className="ex-title">{ex.title}</div>
      {showClean && <div className="clean-warn">涉及磁盘分区：如果磁盘已被其他练习占用，请先点左下角“恢复快照”。</div>}
      {ex.note && <div className="ex-note">说明：{ex.note}</div>}
      {ex.scenario && <div className="ex-scenario">{ex.scenario}</div>}
      <ol className="ex-steps">
        {ex.steps.map((step, i) => (
          <li key={i}>
            <span>{step.text}</span>
            {!grade && (
              <details>
                <summary>提示 / 参考答案</summary>
                {step.hint && <div className="ex-hint">提示：{step.hint}</div>}
                <pre>{step.answer}</pre>
              </details>
            )}
          </li>
        ))}
      </ol>
      <div className="ex-checks-title">判定项（共 {ex.checks.length} 个得分点）</div>
      {results ? (
        <ul className="checks">
          {ex.checks.map((c, i) => (
            <li key={i}>
              <span className={`check-icon ${results[i] ? 'pass' : 'fail'}`}>{results[i] ? '✓' : '✗'}</span>
              <span>{c.label}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="ex-checks-hidden">判定项里含有答案，提交批改后再逐项显示。</div>
      )}
      <div className="grade-actions">
        <button type="button" className="btn btn-primary" onClick={() => onGrade(ex, liveResults)}>
          {grade ? '重新批改' : '提交批改'}
        </button>
        {!grade && <span className="ex-hint">先在终端完成操作，再点“提交批改”</span>}
        {grade && !allPass && <span className="ex-hint">还有得分点未通过，对照下方参考答案再练一遍后可重新批改</span>}
      </div>
      {grade && (
        <div className={`grade-box${allPass ? ' pass' : ''}`}>
          <div className="grade-head">
            <span>
              批改结果：{grade.passed}/{grade.total} 得分点通过
            </span>
            <span className={`choice-status ${allPass ? 'ok' : 'bad'}`}>{allPass ? '✓ 已掌握' : '需巩固'}</span>
          </div>
          {grade.failedLabels.length > 0 && (
            <div className="grade-failed">
              <div>未通过得分点（要重点记忆）：</div>
              <ul>
                {grade.failedLabels.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="grade-answers">
            <h4>参考答案对照（读完再练一遍记得更牢）</h4>
            {ex.steps.map((step, i) => (
              <div key={i} className="grade-answer-item">
                <div className="grade-step-text">
                  {i + 1}. {step.text}
                </div>
                <pre className="ex-answer">{step.answer}</pre>
              </div>
            ))}
          </div>
        </div>
      )}
      {!grade && (
        <div className="ex-progress">尚未批改：在终端完成操作后点击“提交批改”，系统会逐项判定并给出参考答案对照。</div>
      )}
    </article>
  );
}

type ChoiceCardProps = {
  ex: ChoiceExercise;
  answer?: ChoiceAnswer;
  focused?: boolean;
  onSelect: (id: string, key: string) => void;
  onRetry: (id: string) => void;
};

function ChoiceCard({ ex, answer, focused, onSelect, onRetry }: ChoiceCardProps) {
  const submitted = !!answer?.submitted;
  const chosen = answer?.key;
  const correct = submitted && chosen === ex.answer;

  return (
    <article
      id={`ex-card-${ex.id}`}
      className={`ex-card${submitted && correct ? ' done' : ''}${focused ? ' focus' : ''}`}
    >
      <div className="ex-head">
        <span className={`badge ${ex.source === 'ppt' ? 'badge-ppt' : 'badge-original'}`}>{ex.sourceRef}</span>
        {ex.elective && <span className="badge badge-elective">选修</span>}
        {submitted && <span className={`badge ${correct ? 'badge-done' : 'badge-weak'}`}>{correct ? '已掌握' : '需巩固'}</span>}
      </div>
      <div className="ex-title">{ex.title}</div>
      <div className="ex-scenario">{ex.prompt}</div>
      <div className="choice-options" role="group" aria-label="选项">
        {ex.options.map((o) => {
          let cls = 'choice-option';
          if (submitted) {
            if (o.key === ex.answer) cls += ' correct';
            else if (o.key === chosen) cls += ' wrong';
          }
          return (
            <button key={o.key} type="button" className={cls} disabled={submitted} onClick={() => onSelect(ex.id, o.key)}>
              {o.key}. {o.text}
            </button>
          );
        })}
      </div>
      {!submitted ? (
        <div className="ex-progress">点击选项即可直接批改。</div>
      ) : (
        <>
          <div className={`choice-status ${correct ? 'ok' : 'bad'}`}>
            {correct ? '✓ 回答正确' : `✗ 回答错误，正确答案：${ex.answer}`}
          </div>
          <div className="choice-explain">{ex.explanation}</div>
          <div className="grade-actions">
            <button type="button" className="btn" onClick={() => onRetry(ex.id)}>
              重做此题
            </button>
            <span className="ex-hint">重做可帮助巩固记忆</span>
          </div>
        </>
      )}
      {ex.note && <div className="ex-note">说明：{ex.note}</div>}
    </article>
  );
}

function statusOf(ex: Exercise, answers: Record<string, ChoiceAnswer>, grades: Record<string, GradeRecord>): Status {
  if (ex.kind === 'task') {
    const g = grades[ex.id];
    if (!g) return 'todo';
    return g.passed === g.total ? 'done' : 'weak';
  }
  const a = answers[ex.id];
  if (!a || !a.submitted) return 'todo';
  return a.key === ex.answer ? 'done' : 'weak';
}

type WrongEntry = {
  key: string;
  ex: Exercise;
  point: string; // 单个知识点（实操题：未通过的得分点；选择题：题目）
};

export default function ExercisePanel({
  state,
  tick,
  answers,
  grades,
  records,
  onSelect,
  onRetryChoice,
  onGrade,
  onClearRecords,
}: Props) {
  void tick;
  const listRef = useRef<HTMLDivElement>(null);
  // 从考点页“溯源知识点”返回时恢复错题本与滚动位置（只读一次，挂载后清除）
  const restoreRef = useRef<ReturnType<typeof readTraceReturn> | undefined>(undefined);
  if (restoreRef.current === undefined) restoreRef.current = readTraceReturn();
  const restore = restoreRef.current;

  const [sourceFilter, setSourceFilter] = useState<'all' | 'ppt' | 'original'>('all');
  const [projectFilter, setProjectFilter] = useState<'all' | '1' | '2' | '3' | '4' | '5'>('all');
  const [includeElective, setIncludeElective] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | Status>('all');
  const [view, setView] = useState<'list' | 'wrong' | 'records'>(restore ? 'wrong' : 'list');
  const [focusId, setFocusId] = useState<string | null>(null);
  const [pendingScroll, setPendingScroll] = useState<number | null>(restore ? restore.scrollTop : null);
  const [returnTo, setReturnTo] = useState<{ view: 'wrong' | 'records'; scrollTop: number } | null>(null);

  useEffect(() => {
    if (restoreRef.current) clearTraceReturn();
  }, []);

  // 恢复视图后，把列表滚回原来的滚动位置
  useEffect(() => {
    if (view === 'list' || pendingScroll === null) return;
    const top = pendingScroll;
    const t = window.setTimeout(() => {
      if (listRef.current) listRef.current.scrollTop = top;
      setPendingScroll(null);
    }, 0);
    return () => window.clearTimeout(t);
  }, [view, pendingScroll]);

  const baseList: Exercise[] = useMemo(() => {
    const filtered = exercises.filter((ex) => {
      if (!includeElective && ex.elective) return false;
      if (sourceFilter !== 'all' && ex.source !== sourceFilter) return false;
      if (projectFilter !== 'all' && ex.project !== Number(projectFilter)) return false;
      return true;
    });
    return sortedExercises(filtered);
  }, [sourceFilter, projectFilter, includeElective]);

  const stats = useMemo(() => {
    let done = 0;
    let weak = 0;
    let todo = 0;
    for (const ex of baseList) {
      const st = statusOf(ex, answers, grades);
      if (st === 'done') done++;
      else if (st === 'weak') weak++;
      else todo++;
    }
    return { done, weak, todo };
  }, [baseList, answers, grades]);

  const list = useMemo(
    () => (statusFilter === 'all' ? baseList : baseList.filter((ex) => statusOf(ex, answers, grades) === statusFilter)),
    [baseList, statusFilter, answers, grades],
  );

  // 错题本：大题拆成未通过的单个得分点；选择题错一道记一条
  const wrongEntries = useMemo<WrongEntry[]>(() => {
    const out: WrongEntry[] = [];
    for (const ex of sortedExercises(exercises)) {
      if (ex.kind === 'task') {
        const g = grades[ex.id];
        if (!g) continue;
        ex.checks.forEach((c, i) => {
          if (g.results[i] === false) {
            out.push({ key: `${ex.id}#${i}`, ex, point: c.label });
          }
        });
      } else {
        const a = answers[ex.id];
        if (a && a.submitted && a.key !== ex.answer) {
          out.push({ key: ex.id, ex, point: ex.title });
        }
      }
    }
    return out;
  }, [answers, grades]);

  // 溯源：跳到题目列表，滚动到原题并短暂高亮
  useEffect(() => {
    if (view !== 'list' || !focusId) return;
    const scrollTimer = window.setTimeout(() => {
      const el = document.getElementById(`ex-card-${focusId}`);
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 80);
    const clearTimer = window.setTimeout(() => setFocusId(null), 3200);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [view, focusId, list]);

  const traceTo = (id: string) => {
    setReturnTo({ view: view === 'records' ? 'records' : 'wrong', scrollTop: listRef.current?.scrollTop ?? 0 });
    setSourceFilter('all');
    setProjectFilter('all');
    setIncludeElective(true);
    setStatusFilter('all');
    setView('list');
    setFocusId(id);
  };

  // 切换到错题本 / 做题记录；如果是从这里溯源出去的，顺手恢复滚动位置
  const openPanelView = (target: 'wrong' | 'records') => {
    setView(target);
    setFocusId(null);
    if (returnTo && returnTo.view === target) {
      setPendingScroll(returnTo.scrollTop);
    }
    setReturnTo(null);
  };

  const openList = () => {
    setView('list');
    setFocusId(null);
    setReturnTo(null);
  };

  // 溯源知识点：按错题文字匹配考点页条目，跳转并高亮；记住当前位置，便于返回
  const traceToNote = (w: WrongEntry) => {
    saveTraceReturn({ scrollTop: listRef.current?.scrollTop ?? 0 });
    const ex = w.ex;
    const text = ex.kind === 'choice' ? `${ex.title} ${ex.prompt}` : w.point;
    const context = ex.kind === 'choice' ? '' : ex.title;
    const [best] = matchNotes(text, { project: ex.project, context });
    window.location.hash = best ? `#/?note=${encodeURIComponent(best.id)}` : '#/';
  };

  const jumpToGroup = (project: number) => {
    const box = listRef.current;
    const el = document.getElementById(`ex-group-${project}`);
    if (!box || !el) return;
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    // 题目列表很长，直接跳转比平滑滚动更快到位
    box.scrollTop = Math.max(0, top - 4);
  };

  // 题目按“项目”分板块，板块内再分 PPT 练习 / 原创题
  const groupedList = useMemo(() => {
    const groups: { project: number; label: string; ppt: Exercise[]; original: Exercise[] }[] = [];
    for (const ex of list) {
      let g = groups.find((x) => x.project === ex.project);
      if (!g) {
        g = { project: ex.project, label: PROJECT_NAMES[ex.project] ?? `项目${ex.project}`, ppt: [], original: [] };
        groups.push(g);
      }
      if (ex.source === 'ppt') g.ppt.push(ex);
      else g.original.push(ex);
    }
    return groups;
  }, [list]);

  // 错题本同样按项目分板块
  const wrongGroups = useMemo(() => {
    const groups: { project: number; label: string; items: WrongEntry[] }[] = [];
    for (const w of wrongEntries) {
      let g = groups.find((x) => x.project === w.ex.project);
      if (!g) {
        g = { project: w.ex.project, label: PROJECT_NAMES[w.ex.project] ?? `项目${w.ex.project}`, items: [] };
        groups.push(g);
      }
      g.items.push(w);
    }
    return groups;
  }, [wrongEntries]);

  // 做题记录按日期分板块（新的在上面）
  const recordGroups = useMemo(() => {
    const groups: { key: string; label: string; items: ExerciseRecord[] }[] = [];
    for (const r of records) {
      const d = new Date(r.time);
      const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      let g = groups.find((x) => x.key === key);
      if (!g) {
        g = { key, label: `${d.getMonth() + 1}月${d.getDate()}日`, items: [] };
        groups.push(g);
      }
      g.items.push(r);
    }
    return groups;
  }, [records]);

  const pptCount = list.filter((e) => e.source === 'ppt').length;
  const origCount = list.filter((e) => e.source === 'original').length;

  const handleClear = () => {
    if (!window.confirm('确定清空所有作答与批改记录吗？虚拟机里的内容不会改变。')) return;
    onClearRecords();
  };

  const renderExercise = (ex: Exercise) =>
    ex.kind === 'task' ? (
      <TaskCard
        key={ex.id}
        ex={ex}
        state={state}
        grade={grades[ex.id]}
        focused={focusId === ex.id}
        onGrade={onGrade}
      />
    ) : (
      <ChoiceCard
        key={ex.id}
        ex={ex}
        answer={answers[ex.id]}
        focused={focusId === ex.id}
        onSelect={onSelect}
        onRetry={onRetryChoice}
      />
    );

  const renderBlockNav = (items: { project: number; label: string; count: number }[]) => {
    if (items.length === 0) return null;
    return (
      <nav className="block-nav" aria-label="板块快捷跳转">
        <span className="block-nav-label">板块</span>
        {items.map((it) => (
          <button key={it.project} type="button" className="block-chip" title={it.label} onClick={() => jumpToGroup(it.project)}>
            项目{it.project} <b>{it.count}</b>
          </button>
        ))}
      </nav>
    );
  };

  return (
    <section className="panel" aria-label="练习题面板">
      <div className="panel-view-tabs" role="tablist" aria-label="面板视图">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'list'}
          className={view === 'list' ? 'active' : ''}
          onClick={openList}
        >
          练习题
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'wrong'}
          className={view === 'wrong' ? 'active' : ''}
          onClick={() => openPanelView('wrong')}
        >
          错题本{wrongEntries.length > 0 ? `（${wrongEntries.length}）` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'records'}
          className={view === 'records' ? 'active' : ''}
          onClick={() => openPanelView('records')}
        >
          记录{records.length > 0 ? `（${records.length}）` : ''}
        </button>
      </div>
      {view === 'wrong' ? (
        <>
          {renderBlockNav(wrongGroups.map((g) => ({ project: g.project, label: g.label, count: g.items.length })))}
          <div className="panel-list" ref={listRef}>
          {wrongEntries.length === 0 && (
            <div className="empty-hint">暂无错题：大题里未通过的得分点、做错的选择题都会按知识点单独留在这里。</div>
          )}
          {wrongGroups.map((g) => (
            <section key={g.project} id={`ex-group-${g.project}`} className="ex-group" aria-label={g.label}>
              <h3 className="ex-group-title">{g.label}</h3>
              {g.items.map((w) => {
                const ex = w.ex;
                const correctText = ex.kind === 'choice' ? ex.options.find((o) => o.key === ex.answer)?.text : undefined;
                return (
                  <article key={w.key} className="ex-card wrong-card">
                    <div className="ex-head">
                      <span className={`badge ${ex.source === 'ppt' ? 'badge-ppt' : 'badge-original'}`}>{ex.sourceRef}</span>
                      {ex.elective && <span className="badge badge-elective">选修</span>}
                      <span className="badge badge-weak">{ex.kind === 'task' ? '知识点' : '选择题'}</span>
                    </div>
                    <div className="wrong-point">{w.point}</div>
                    {ex.kind === 'choice' && (
                      <div className="wrong-detail">
                        你的答案：{answers[ex.id]?.key ?? '—'} ｜ 正确答案：{ex.answer}
                        {correctText ? `. ${correctText}` : ''}
                      </div>
                    )}
                    <div className="wrong-from">所属整题：{ex.title}</div>
                    <div className="grade-actions">
                      <button type="button" className="btn" onClick={() => traceTo(ex.id)}>
                        溯源整道题
                      </button>
                      <button type="button" className="btn" onClick={() => traceToNote(w)}>
                        溯源知识点
                      </button>
                    </div>
                  </article>
                );
              })}
            </section>
          ))}
          </div>
        </>
      ) : view === 'records' ? (
        <div className="panel-list" ref={listRef}>
          {records.length === 0 && (
            <div className="empty-hint">暂无做题记录：批改实操题或答完选择题后，每次记录都会保留在这里。</div>
          )}
          {recordGroups.map((g) => (
            <section key={g.key} className="ex-group">
              <h3 className="ex-group-title">{g.label}</h3>
              {g.items.map((r) => (
                <article key={r.id} className="ex-card record-card">
                  <div className="ex-head">
                    <span className={`badge ${r.source === 'ppt' ? 'badge-ppt' : 'badge-original'}`}>{r.sourceRef}</span>
                    <span className="badge badge-muted">{r.kind === 'task' ? '实操' : '选择'}</span>
                    {r.kind === 'task' ? (
                      <span className={`badge ${r.passed === r.total ? 'badge-done' : 'badge-weak'}`}>
                        {r.passed}/{r.total} {r.passed === r.total ? '通过' : '未通过'}
                      </span>
                    ) : (
                      <span className={`badge ${r.correct ? 'badge-done' : 'badge-weak'}`}>{r.correct ? '正确' : '错误'}</span>
                    )}
                    <span className="record-time">{formatTime(r.time)}</span>
                  </div>
                  <div className="ex-title">{r.title}</div>
                  {r.kind === 'task' && r.failedLabels && r.failedLabels.length > 0 && (
                    <div className="record-detail bad">未通过：{r.failedLabels.join('；')}</div>
                  )}
                  {r.kind === 'choice' && (
                    <div className={`record-detail${r.correct ? '' : ' bad'}`}>
                      你选 {r.chosen}，正确答案 {r.answer}
                    </div>
                  )}
                  <div className="grade-actions">
                    <button type="button" className="btn" onClick={() => traceTo(r.exerciseId)}>
                      溯源整道题
                    </button>
                  </div>
                </article>
              ))}
            </section>
          ))}
        </div>
      ) : (
        <>
          {returnTo && (
            <div className="trace-return">
              <button type="button" className="trace-back-btn" onClick={() => openPanelView(returnTo.view)}>
                ← 返回{returnTo.view === 'wrong' ? '错题本' : '做题记录'}
              </button>
            </div>
          )}
          <div className="panel-filters">
            <div className="filter-row">
              <span>来源</span>
              <div className="seg" role="group" aria-label="题目来源筛选">
                {(
                  [
                    ['all', '全部'],
                    ['ppt', 'PPT 练习'],
                    ['original', '原创题'],
                  ] as const
                ).map(([val, label]) => (
                  <button key={val} type="button" className={sourceFilter === val ? 'active' : ''} onClick={() => setSourceFilter(val)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="filter-row">
              <span>状态</span>
              <div className="seg" role="group" aria-label="批改状态筛选">
                {(
                  [
                    ['all', '全部'],
                    ['todo', '未完成'],
                    ['weak', '需巩固'],
                    ['done', '已掌握'],
                  ] as const
                ).map(([val, label]) => (
                  <button key={val} type="button" className={statusFilter === val ? 'active' : ''} onClick={() => setStatusFilter(val)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="filter-row">
              <span>项目</span>
              <select
                className="panel-select"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value as typeof projectFilter)}
                aria-label="项目筛选"
              >
                <option value="all">全部项目</option>
                <option value="1">项目1 认识与安装 Linux</option>
                <option value="2">项目2 常用命令</option>
                <option value="3">项目3 用户和组</option>
                <option value="4">项目4 文件系统与权限</option>
                <option value="5">项目5 硬盘管理</option>
              </select>
              <label className="elective-toggle">
                <input type="checkbox" checked={includeElective} onChange={(e) => setIncludeElective(e.target.checked)} />
                包含选修（5-3）
              </label>
            </div>
            <div className="stat-bar">
              <span>
                已掌握 <b className="ok">{stats.done}</b>
              </span>
              <span>
                需巩固 <b className="weak">{stats.weak}</b>
              </span>
              <span>
                未完成 <b>{stats.todo}</b>
              </span>
              <button type="button" className="link-btn" onClick={handleClear}>
                清空作答与批改记录
              </button>
            </div>
            <div className="panel-count">
              显示 {list.length} 题（PPT 练习 {pptCount} / 原创题 {origCount}）
            </div>
            <details className="storage-note">
              <summary>数据存在哪里？怎么清理？</summary>
              <div className="storage-note-body">
                <p>所有做题记录、虚拟机状态只保存在当前浏览器的本地存储里，不会上传到服务器：</p>
                <ul>
                  <li>
                    <b>localStorage</b>（按 F12 → Application → Local Storage 可查看/删除）：
                    <code>linux-review.vm.v2</code> 虚拟机状态、
                    <code>linux-review.answers.v1</code> 选择题作答、
                    <code>linux-review.grades.v1</code> 实操题批改、
                    <code>linux-review.records.v1</code> 做题记录、
                    <code>linux-review.snapshot.v1</code> 保存的快照、
                    <code>linux-review.theme</code> 深浅色主题
                  </li>
                  <li>
                    <b>sessionStorage</b>：<code>linux-review.traceReturn.v1</code>（溯源返回位置，返回后自动清除）
                  </li>
                </ul>
                <p>
                  清理方法：浏览器设置 → 网站数据 → 删除本站点数据，即可全部清除（含快照与虚拟机状态）；
                  「清空作答与批改记录」只清除作答、批改、记录，不清除虚拟机状态与快照。
                </p>
              </div>
            </details>
          </div>
          {renderBlockNav(groupedList.map((g) => ({ project: g.project, label: g.label, count: g.ppt.length + g.original.length })))}
          <div className="panel-list" ref={listRef}>
            {list.length === 0 && <div className="empty-hint">当前筛选条件下没有题目。</div>}
            {groupedList.map((g) => (
              <section key={g.project} id={`ex-group-${g.project}`} className="ex-group" aria-label={g.label}>
                <h3 className="ex-group-title">{g.label}</h3>
                {g.ppt.length > 0 && (
                  <div className="ex-subgroup">
                    <div className="ex-subgroup-title">PPT 练习 · {g.ppt.length} 题</div>
                    {g.ppt.map(renderExercise)}
                  </div>
                )}
                {g.original.length > 0 && (
                  <div className="ex-subgroup">
                    <div className="ex-subgroup-title">原创题 · {g.original.length} 题</div>
                    {g.original.map(renderExercise)}
                  </div>
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
