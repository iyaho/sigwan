import type * as React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AddTask } from './components/AddTask';
import { AutoSchedule } from './components/AutoSchedule';
import { DetailPanel } from './components/DetailPanel';
import { LoginScreen } from './components/Account';
import { initAccount } from './lib/account';
import { Settings } from './components/Settings';
import { Sidebar } from './components/Sidebar';
import { Splitter } from './components/Splitter';
import { TaskList } from './components/TaskList';
import { Timeline } from './components/Timeline';
import { useLayout } from './lib/layout';
import { useStore } from './store';

export default function App() {
  const { ready, account, authChecked, setZoom, setOrigin, search, setSearch, select, notice, setNotice, propose } =
    useStore();
  const searchRef = useRef<HTMLInputElement>(null);
  const {
    sidebarPx,
    listPct,
    detailMode,
    sidebarCollapsed,
    set,
    commit,
    reset,
    toggleDetailMode,
    toggleSidebar,
  } = useLayout();
  const mainRef = useRef<HTMLElement>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [setOpen, setSetOpen] = useState(false);

  useEffect(() => {
    // 저장된 로그인부터 확인한다. 있으면 데이터를 읽고 동기화하고, 없으면 로그인 화면 (9.2.1)
    void initAccount();
  }, []);

  // 알림은 3초 뒤 스스로 사라진다
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(t);
  }, [notice, setNotice]);

  // 12장 단축키: 1–4 줌 / T 오늘
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.tagName === 'INPUT' || el?.isContentEditable) return;
      const z = { '1': 'day', '2': 'week', '3': 'month', '4': 'quarter' } as const;
      if (e.key in z) setZoom(z[e.key as keyof typeof z]);
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setAddOpen(true);
      }
      if (e.key === '[') {
        e.preventDefault();
        toggleSidebar();
      }
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === 'Escape') {
        setAddOpen(false);
        setSetOpen(false);
        select(null);
      }
      if (e.key.toLowerCase() === 't') {
        const n = new Date();
        setOrigin(new Date(n.getFullYear(), n.getMonth(), n.getDate()));
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [setZoom, setOrigin, select, toggleSidebar]);

  // 세로 선: 포인터의 clientX가 곧 사이드바 폭이다 (사이드바가 화면 왼쪽 끝에 붙어 있으므로)
  const moveSidebar = useCallback((clientX: number) => set({ sidebarPx: clientX }), [set]);

  // 가로 선: 가운데 열 안에서의 상대 위치를 %로 바꾼다
  const moveList = useCallback(
    (clientY: number) => {
      const r = mainRef.current?.getBoundingClientRect();
      if (!r || r.height === 0) return;
      set({ listPct: ((r.bottom - clientY) / r.height) * 100 });
    },
    [set],
  );

  if (!authChecked) return <p className="empty">불러오는 중…</p>;
  if (!account) return <LoginScreen />;
  if (!ready) return <p className="empty">불러오는 중…</p>;

  return (
    <div
      className="shell"
      data-detail={detailMode}
      data-sidebar={sidebarCollapsed ? 'collapsed' : 'open'}
      style={{ '--sidebar-w': `${sidebarCollapsed ? 44 : sidebarPx}px` } as React.CSSProperties}
    >
      <Sidebar onOpenSettings={() => setSetOpen(true)} />

      {sidebarCollapsed ? (
        <div className="splitter splitter-x" aria-hidden="true" />
      ) : (
        <Splitter
        axis="x"
        label="사이드바 너비"
        onMove={moveSidebar}
        onCommit={commit}
        onStep={(dir, big) => {
          set({ sidebarPx: sidebarPx + dir * (big ? 40 : 8) });
          commit();
        }}
        onReset={() => reset('sidebarPx')}
      />
      )}

      <main className="col" ref={mainRef}>
        <section className="col pane-grow">
          <Timeline />
        </section>

        <Splitter
          axis="y"
          label="간트와 할 일 목록 비율"
          onMove={moveList}
          onCommit={commit}
          onStep={(dir, big) => {
            set({ listPct: listPct - dir * (big ? 10 : 2) });
            commit();
          }}
          onReset={() => reset('listPct')}
        />

        <section
          className="col list-pane"
          data-drop="trash"
          style={{ flex: `0 0 ${listPct}%`, height: 'auto' }}
        >
          <div className="pane-head">
            <span className="list-title">할 일</span>
            <input
              ref={searchRef}
              className="txt txt-sm search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearch('');
                  (e.target as HTMLInputElement).blur();
                }
              }}
              placeholder="검색  /"
              aria-label="검색"
            />
            <span className="trash-hint">여기로 막대를 끌어 놓으면 블록만 지워져요</span>
            <button
              type="button"
              onClick={() => propose()}
              className="auto-btn"
              style={{ marginLeft: 'auto' }}
              title="아직 시간을 안 잡은 할 일을 수면·고정 일정을 피해 빈 시간에 넣어 봐요"
            >
              ⚡ 자동 배치
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="primary-btn primary-btn-sm"
            >
              + 할 일 (N)
            </button>
            <button
              type="button"
              onClick={toggleDetailMode}
              className="ghost-btn"
              title="상세 정보를 오른쪽 패널에서 볼지, 목록에서 펼쳐 볼지 골라요"
            >
              상세: {detailMode === 'panel' ? '오른쪽 패널' : '목록에서 펼침'}
            </button>
          </div>
          <div className="pane-body">
            <TaskList />
          </div>
        </section>
      </main>

      {detailMode === 'panel' && <DetailPanel />}
      <AddTask open={addOpen} onClose={() => setAddOpen(false)} />
      <Settings open={setOpen} onClose={() => setSetOpen(false)} />
      <AutoSchedule />
      {notice && (
        <output className="toast" aria-live="polite">
          {notice}
        </output>
      )}
    </div>
  );
}
