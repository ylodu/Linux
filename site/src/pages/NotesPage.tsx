import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { notes, projectElectiveNote, projectTitles } from '../data/notes';
import { correctionMap } from '../data/corrections';
import { noteHaystack } from '../data/noteSearch';
import { clearTraceReturn } from '../lib/traceReturn';
import type { NoteItem, ProjectId } from '../vm/types';

const PROJECTS: ProjectId[] = [1, 2, 3, 4, 5];

interface SectionGroup {
  section: string;
  id: string;
  items: NoteItem[];
}

interface ProjectGroup {
  project: ProjectId;
  sections: SectionGroup[];
}

interface TocGroup {
  project: ProjectId;
  projectId: string;
  sections: { id: string; section: string }[];
}

function NoteView({ item, focused }: { item: NoteItem; focused?: boolean }) {
  const cr = item.correctionId ? correctionMap[item.correctionId] : undefined;
  return (
    <article
      id={`note-${item.id}`}
      className={`note-item${item.isKey ? ' is-key' : ''}${focused ? ' is-focus' : ''}`}
    >
      <div className="note-title">
        {item.isKey && <span className="badge badge-key">重点</span>}
        {item.elective && <span className="badge badge-elective">选修</span>}
        <span>{item.title}</span>
      </div>
      {item.summary && <div className="note-summary">{item.summary}</div>}
      {item.formulas && item.formulas.length > 0 && <pre className="note-formulas">{item.formulas.join('\n')}</pre>}
      {item.compare && item.compare.length > 0 && (
        <div className="note-table-wrap">
          <table className="note-compare">
            <thead>
              <tr>
                <th>对比项</th>
                <th>含义 / 写法</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              {item.compare.map((row, i) => (
                <tr key={i}>
                  <td>{row.left}</td>
                  <td>{row.right}</td>
                  <td>{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cr && (
        <div className="note-correction">
          <b>勘误 {cr.id}</b>：{cr.correct}
          <br />
          PPT 原稿：{cr.pptOriginal}（{cr.location}）
        </div>
      )}
      {item.source && <div className="note-source">来源：{item.source}</div>}
    </article>
  );
}

export default function NotesPage({ focusNoteId }: { focusNoteId?: string }) {
  const [query, setQuery] = useState('');
  const [includeElective, setIncludeElective] = useState(true);
  const [activeId, setActiveId] = useState('');
  const [showTop, setShowTop] = useState(false);
  const [focusedNote, setFocusedNote] = useState('');
  const mainRef = useRef<HTMLDivElement>(null);
  const tocRef = useRef<HTMLElement>(null);
  const mobileTocRef = useRef<HTMLDetailsElement>(null);
  const animRef = useRef<(() => void) | null>(null);

  // 从错题本“溯源知识点”跳转过来：清空搜索、滚动到对应考点并短暂高亮
  useEffect(() => {
    if (!focusNoteId) return;
    setQuery('');
    setIncludeElective(true);
    setFocusedNote(focusNoteId);
    const scrollTimer = window.setTimeout(() => {
      const el = document.getElementById(`note-${focusNoteId}`);
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 120);
    const clearTimer = window.setTimeout(() => setFocusedNote(''), 3600);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [focusNoteId]);

  // 如果用户是从错题本跳来后又点了普通“考点”入口，丢弃返回状态
  useEffect(() => {
    if (!focusNoteId) clearTraceReturn();
  }, [focusNoteId]);

  useEffect(() => {
    return () => {
      if (animRef.current) animRef.current();
    };
  }, []);

  // 快速平滑滚动（固定约 280ms，避免长页面原生 smooth 滚动过慢）
  const animateScroll = (apply: (value: number) => void, from: number, to: number) => {
    if (animRef.current) animRef.current();
    if (Math.abs(to - from) < 2) {
      apply(to);
      return;
    }
    const duration = 280;
    const start = performance.now();
    const delta = to - from;
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      apply(from + delta * eased);
      if (t < 1) raf = requestAnimationFrame(step);
      else animRef.current = null;
    };
    raf = requestAnimationFrame(step);
    animRef.current = () => cancelAnimationFrame(raf);
  };

  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);

  const { groups, toc, count } = useMemo(() => {
    const filtered = notes.filter((item) => {
      if (!includeElective && item.elective) return false;
      if (words.length === 0) return true;
      const hay = noteHaystack(item);
      return words.every((w) => hay.includes(w));
    });
    const out: ProjectGroup[] = [];
    for (const p of PROJECTS) {
      const items = filtered.filter((it) => it.project === p);
      if (items.length === 0) continue;
      const sections: SectionGroup[] = [];
      for (const it of items) {
        let sec = sections.find((x) => x.section === it.section);
        if (!sec) {
          const idx = sections.length;
          sec = { section: it.section, id: `sec-p${p}-${idx}`, items: [] };
          sections.push(sec);
        }
        sec.items.push(it);
      }
      out.push({ project: p, sections });
    }
    const tocData: TocGroup[] = out.map((g) => ({
      project: g.project,
      projectId: `project-p${g.project}`,
      sections: g.sections.map((s) => ({ id: s.id, section: s.section })),
    }));
    return { groups: out, toc: tocData, count: filtered.length };
  }, [words.join(' '), includeElective]);

  // 滚动联动：高亮当前章节 + 显示/隐藏“回到顶部”
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = mainRef.current;
      if (!el) return;
      const useMain = el.scrollHeight > el.clientHeight + 20;
      const refTop = useMain ? el.getBoundingClientRect().top : 0;
      const threshold = useMain ? 96 : 110;
      const headings = Array.from(document.querySelectorAll<HTMLElement>('.notes-main [data-heading]'));
      let current = headings[0]?.id ?? '';
      for (const h of headings) {
        const top = h.getBoundingClientRect().top - refTop;
        if (top <= threshold) current = h.id;
        else break;
      }
      setActiveId((prev) => (prev === current ? prev : current));
      const scrolled = (useMain && el.scrollTop > 500) || window.scrollY > 500;
      setShowTop((prev) => (prev === scrolled ? prev : scrolled));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    main.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      main.removeEventListener('scroll', onScroll);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [groups, includeElective, query]);

  // 让目录中的当前章节始终可见（只滚动目录自身）
  useEffect(() => {
    const tocEl = tocRef.current;
    if (!tocEl || !activeId) return;
    const el = tocEl.querySelector<HTMLElement>(`[data-toc="${activeId}"]`);
    if (!el) return;
    const tr = tocEl.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (er.top < tr.top + 6) tocEl.scrollTop -= tr.top + 10 - er.top;
    else if (er.bottom > tr.bottom - 6) tocEl.scrollTop += er.bottom - tr.bottom + 10;
  }, [activeId]);

  const jump = (id: string) => {
    setActiveId(id);
    if (mobileTocRef.current) mobileTocRef.current.open = false;
    const el = document.getElementById(id);
    if (!el) return;
    const main = mainRef.current;
    const useMain = !!main && main.scrollHeight > main.clientHeight + 20;
    if (main && useMain) {
      const stickyOffset = 62;
      const top = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop - stickyOffset;
      const target = Math.max(0, top);
      animateScroll((v) => {
        main.scrollTop = v;
      }, main.scrollTop, target);
    } else {
      const top = el.getBoundingClientRect().top + window.scrollY - 100;
      const target = Math.max(0, top);
      animateScroll((v) => {
        window.scrollTo(0, v);
      }, window.scrollY, target);
    }
  };

  const scrollTop = () => {
    const main = mainRef.current;
    if (main && main.scrollHeight > main.clientHeight + 20) {
      animateScroll((v) => {
        main.scrollTop = v;
      }, main.scrollTop, 0);
    } else {
      animateScroll((v) => {
        window.scrollTo(0, v);
      }, window.scrollY, 0);
    }
  };

  const handleQueryChange = (value: string) => {
    setQuery(value);
    mainRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  };

  const handleElectiveChange = (checked: boolean) => {
    setIncludeElective(checked);
    mainRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  };

  let content: ReactNode;
  if (groups.length === 0) {
    content = <div className="empty-hint">未找到相关考点，换个关键词试试（如：前几行、打包、chmod、挂载）。</div>;
  } else {
    content = groups.map((g) => (
      <div key={g.project} className="project-block">
        <h2 className="project-heading" id={`project-p${g.project}`} data-heading style={{ scrollMarginTop: 64 }}>
          {projectTitles[g.project]}
          {projectElectiveNote[g.project] && <small>{projectElectiveNote[g.project]}</small>}
        </h2>
        {g.sections.map((sec) => (
          <section key={sec.id}>
            <h3 className="section-heading" id={sec.id} data-heading style={{ scrollMarginTop: 64 }}>
              {sec.section}
            </h3>
            {sec.items.map((item) => (
              <NoteView key={item.id} item={item} focused={focusedNote === item.id} />
            ))}
          </section>
        ))}
      </div>
    ));
  }

  return (
    <div className="notes-page">
      <aside className="notes-toc" aria-label="考点目录" ref={tocRef}>
        {toc.map((t) => (
          <div key={t.projectId}>
            <div className="toc-project">
              <button
                type="button"
                data-toc={t.projectId}
                className={activeId === t.projectId ? 'active' : ''}
                onClick={() => jump(t.projectId)}
              >
                {projectTitles[t.project]}
              </button>
            </div>
            {t.sections.map((s) => (
              <button
                key={s.id}
                type="button"
                data-toc={s.id}
                className={activeId === s.id ? 'active' : ''}
                onClick={() => jump(s.id)}
              >
                {s.section}
              </button>
            ))}
          </div>
        ))}
      </aside>

      <details className="notes-toc-mobile" ref={mobileTocRef}>
        <summary>目录 · 点击跳转章节</summary>
        <div className="notes-toc-mobile-list">
          {toc.map((t) => (
            <div key={t.projectId} className="m-toc-group">
              <button type="button" onClick={() => jump(t.projectId)}>
                {projectTitles[t.project]}
              </button>
              <div className="m-toc-sections">
                {t.sections.map((s) => (
                  <button type="button" key={s.id} onClick={() => jump(s.id)}>
                    {s.section}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </details>

      <div className="notes-main" ref={mainRef}>
        <div className="search-row">
          <input
            className="search-input"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            placeholder="搜索考点：如 最后几行 / 打包 / chmod / 挂载 / 配额"
            aria-label="搜索考点"
          />
          <label className="elective-toggle">
            <input
              type="checkbox"
              checked={includeElective}
              onChange={(e) => handleElectiveChange(e.target.checked)}
            />
            显示选修内容（项目5-3）
          </label>
          <span className="search-count">共 {count} 条</span>
        </div>
        {content}
      </div>

      {showTop && (
        <button type="button" className="back-top" onClick={scrollTop} aria-label="回到顶部">
          ↑ 顶部
        </button>
      )}
      {focusNoteId && (
        <button
          type="button"
          className="trace-back-fab"
          onClick={() => {
            window.location.hash = '#/vm';
          }}
        >
          ← 返回错题本
        </button>
      )}
    </div>
  );
}
