import { useEffect, useState } from 'react';
import NotesPage from './pages/NotesPage';
import VmPage from './pages/VmPage';

type Theme = 'light' | 'dark';

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem('linux-review.theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // 忽略本地存储不可用
  }
  if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [route, setRoute] = useState<string>(() => window.location.hash || '#/');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('linux-review.theme', theme);
    } catch {
      // 忽略
    }
  }, [theme]);

  useEffect(() => {
    const onHash = () => setRoute(window.location.hash || '#/');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const isVm = route.startsWith('#/vm');
  const focusNoteMatch = /[?&]note=([^&]+)/.exec(route);
  const focusNoteId = focusNoteMatch ? decodeURIComponent(focusNoteMatch[1]) : undefined;
  const go = (hash: string) => {
    if (window.location.hash !== hash) window.location.hash = hash;
    else setRoute(hash);
  };

  return (
    <>
      <header className="topbar">
        <div className="brand">Linux 期末复习</div>
        <nav className="nav" aria-label="主导航">
          <button className={!isVm ? 'active' : ''} onClick={() => go('#/')}>
            考点
          </button>
          <button className={isVm ? 'active' : ''} onClick={() => go('#/vm')}>
            模拟虚拟机
          </button>
        </nav>
        <button
          className="theme-toggle"
          onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          aria-label="切换深色或浅色模式"
        >
          {theme === 'dark' ? '切换到浅色' : '切换到深色'}
        </button>
      </header>
      <main>
        {/* 两个页面都保持挂载、只切换显示，这样在考点与虚拟机之间来回切换时，
            虚拟机里的终端输出、未提交的输入、命令历史、vim 编辑内容都不会丢 */}
        <div style={{ display: isVm ? 'contents' : 'none' }}>
          <VmPage active={isVm} />
        </div>
        <div style={{ display: isVm ? 'none' : 'contents' }}>
          <NotesPage focusNoteId={focusNoteId} />
        </div>
      </main>
    </>
  );
}
