import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

type Props = {
  path: string;
  initial: string;
  onSave: (content: string) => void;
  onCancel: () => void;
};

type Mode = 'command' | 'insert' | 'ex';

export default function VimEditor({ path, initial, onSave, onCancel }: Props) {
  const [content, setContent] = useState(initial);
  const [mode, setMode] = useState<Mode>('command');
  const [exInput, setExInput] = useState('');
  const [showNumbers, setShowNumbers] = useState(false);
  const [status, setStatus] = useState('命令模式：按 i 进入输入模式，按 : 进入末行模式');
  const wrapRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const exRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    wrapRef.current?.focus();
  }, []);

  const focusEnd = () => {
    const ta = taRef.current;
    if (!ta) return;
    ta.focus();
    const len = ta.value.length;
    try {
      ta.setSelectionRange(len, len);
    } catch {
      // 忽略
    }
  };

  const enterInsert = (prefixNewline = false) => {
    if (prefixNewline) setContent((c) => (c.endsWith('\n') || c === '' ? c : `${c}\n`));
    setMode('insert');
    setStatus('-- 输入模式 -- 输入内容后按 Esc 返回命令模式');
    window.setTimeout(focusEnd, 0);
  };

  const enterCommand = () => {
    setMode('command');
    setStatus('-- 命令模式 --');
    taRef.current?.blur();
    wrapRef.current?.focus();
  };

  const enterEx = () => {
    setMode('ex');
    setExInput('');
    setStatus('末行模式：输入 w、q、q!、wq 或 set nu 后回车');
    window.setTimeout(() => exRef.current?.focus(), 0);
  };

  const runEx = () => {
    const cmd = exInput.trim();
    if (cmd === 'w' || cmd === 'w!' || cmd === 'write') {
      setStatus(`"${path}" 已写入（${content.split('\n').length} 行）`);
      setMode('command');
      wrapRef.current?.focus();
      return;
    }
    if (cmd === 'wq' || cmd === 'wq!' || cmd === 'x') {
      onSave(content);
      return;
    }
    if (cmd === 'q!' || cmd === 'q' || cmd === 'quit' || cmd === 'quit!') {
      onCancel();
      return;
    }
    if (cmd === 'set nu' || cmd === 'set number') {
      setShowNumbers(true);
      setMode('command');
      setStatus('已显示行号');
      wrapRef.current?.focus();
      return;
    }
    if (cmd === 'set nonu' || cmd === 'set nonumber') {
      setShowNumbers(false);
      setMode('command');
      setStatus('已取消行号');
      wrapRef.current?.focus();
      return;
    }
    setStatus(`E492: 不是编辑器命令：${cmd}`);
    setMode('command');
    wrapRef.current?.focus();
  };

  const handleContainerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (mode !== 'command') return;
    if (e.key === 'i' || e.key === 'I') {
      e.preventDefault();
      enterInsert();
    } else if (e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      enterInsert();
    } else if (e.key === 'o' || e.key === 'O') {
      e.preventDefault();
      enterInsert(true);
    } else if (e.key === ':') {
      e.preventDefault();
      enterEx();
    } else if (e.key === 'Escape') {
      enterCommand();
    }
  };

  const lineCount = content.split('\n').length;
  const gutter = showNumbers ? Array.from({ length: lineCount }, (_, i) => String(i + 1)).join('\n') : '';

  return (
    <div className="vim-editor" tabIndex={0} ref={wrapRef} onKeyDown={handleContainerKeyDown} aria-label="vim 编辑器">
      <div className="vim-title">
        <span>vim — {path}</span>
        <span>{mode === 'insert' ? '输入模式' : mode === 'ex' ? '末行模式' : '命令模式'}{showNumbers ? ' · 显示行号' : ''}</span>
      </div>
      <div className="vim-body">
        {showNumbers && <pre className="vim-gutter">{gutter}</pre>}
        <textarea
          ref={taRef}
          className="vim-textarea"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              enterCommand();
            }
          }}
          readOnly={mode !== 'insert'}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label="vim 文本编辑区"
        />
      </div>
      <div className="vim-status">
        {mode === 'ex' ? (
          <>
            <span className="vim-mode-tag">末行</span>
            <span>:</span>
            <input
              ref={exRef}
              className="vim-ex-input"
              value={exInput}
              onChange={(e) => setExInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  runEx();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  enterCommand();
                }
              }}
              aria-label="末行命令"
              placeholder="w / q! / wq / set nu"
            />
          </>
        ) : mode === 'command' ? (
          <>
            <span className="vim-mode-tag">命令</span>
            <button type="button" className="vim-key-btn" onClick={() => enterInsert()}>
              i 输入模式
            </button>
            <button type="button" className="vim-key-btn" onClick={() => enterEx()}>
              : 末行模式
            </button>
            <span className="vim-insert-hint">按 i 输入，按 : 输入 wq / q! / set nu</span>
          </>
        ) : (
          <>
            <span className="vim-mode-tag">输入</span>
            <button type="button" className="vim-key-btn" onClick={enterCommand}>
              Esc 返回命令模式
            </button>
            <span className="vim-insert-hint">输入完成后按 Esc 回到命令模式，再按 : 进入末行模式保存</span>
          </>
        )}
      </div>
      <div className="vim-status vim-status-msg">{status}</div>
    </div>
  );
}
