import { useEffect, useRef, useState } from 'react';
import { deleteAccount, pendingCount, signIn, signOut, signUp, sync } from '../lib/account';
import { useStore } from '../store';

/**
 * 9.1 계정 — 사이드바 맨 아래. 아이디와 동기화 상태, 로그아웃·계정 삭제.
 */
export function AccountFoot() {
  const account = useStore((s) => s.account);
  const st = useStore((s) => s.syncStatus);
  const [delOpen, setDelOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    try {
      await sync.syncNow(); // 남은 변경을 한 번 올려 본다
      const n = await pendingCount();
      const msg =
        '로그아웃하면 이 기기에 저장된 데이터가 지워져요. 계정(서버)에는 그대로 남아 있어서 다시 로그인하면 돌아와요.' +
        (n ? `\n\n⚠ 아직 서버에 올리지 못한 변경 ${n}개는 사라져요. 인터넷 연결을 확인한 뒤 다시 시도하는 게 좋아요.` : '');
      if (window.confirm(msg)) await signOut();
    } finally {
      setBusy(false);
    }
  }

  if (!account) return null;

  const label =
    st.state === 'syncing'
      ? '동기화 중…'
      : st.state === 'error'
        ? '오프라인 — 연결되면 동기화해요'
        : st.lastAt
          ? `동기화됨 ${new Date(st.lastAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}`
          : '';
  return (
    <div className="acct">
      <span className="acct-name">@{account.username}</span>
      <span className="acct-sub" data-state={st.state} title={st.error ?? undefined}>
        {label}
      </span>
      <button type="button" className="ghost-btn" onClick={() => void logout()} disabled={busy}>
        로그아웃
      </button>
      <button type="button" className="acct-del" onClick={() => setDelOpen(true)}>
        계정 삭제
      </button>
      <DeleteDialog open={delOpen} onClose={() => setDelOpen(false)} username={account.username} />
    </div>
  );
}

/** 9.4 — 비밀번호를 다시 넣어야 지워진다. 되돌릴 수 없다는 것을 버튼 앞에서 말한다 */
function DeleteDialog({ open, onClose, username }: { open: boolean; onClose: () => void; username: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await deleteAccount(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="add-dialog acct-dialog" onClose={onClose} onCancel={onClose}>
      <form onSubmit={submit}>
        <header className="add-head">
          <strong>계정 삭제</strong>
          <button type="button" className="ghost-btn" onClick={onClose}>
            닫기 (Esc)
          </button>
        </header>
        <div className="add-body">
          <p className="hint" style={{ fontSize: 'var(--fs-sm)', color: 'var(--text)' }}>
            <b>@{username}</b> 계정과 서버에 저장된 할 일·일정·시간표·설정이 <b>즉시 모두</b> 삭제돼요. 되돌릴 수 없어요.
            <br />이 기기의 데이터도 지워지고 첫 화면으로 돌아가요. 다른 기기는 1시간 안에 로그아웃되고, 그 기기에 있던 데이터는 게스트 데이터로 남아요.
          </p>
          <label className="fld" style={{ marginTop: 'var(--sp-4)' }}>
            <span className="fld-label">확인을 위해 비밀번호를 입력해 주세요</span>
            <input
              className="txt"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </label>
          {error && (
            <p className="acct-err" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer className="add-foot">
          <button type="submit" className="primary-btn acct-danger" disabled={busy || !password}>
            {busy ? '지우는 중…' : '계정과 데이터 삭제'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

/**
 * 9.1 첫 화면 — 로그인하기 전에는 일정 화면을 보여 주지 않는다 (개인용, 9.2.1).
 * 한 번 로그인한 기기는 다시 묻지 않는다. 인터넷이 없어도 열린다.
 */
export function LoginScreen() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === 'up' && password !== password2) {
      setError('비밀번호가 서로 달라요');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'up') await signUp(username, password);
      else await signIn(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <h1 className="login-title">시관</h1>
        <p className="login-sub">할 일과 시간을 한 화면에</p>

        <div className="chips" style={{ marginBottom: 'var(--sp-4)' }}>
          <button type="button" className="chip" aria-pressed={mode === 'in'} onClick={() => setMode('in')}>
            로그인
          </button>
          <button type="button" className="chip" aria-pressed={mode === 'up'} onClick={() => setMode('up')}>
            회원가입
          </button>
        </div>

        <label className="fld">
          <span className="fld-label">아이디</span>
          <input
            className="txt"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="영문·숫자·_ 4~20자"
          />
        </label>
        <label className="fld">
          <span className="fld-label">비밀번호</span>
          <input
            className="txt"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
            placeholder="8자 이상"
          />
        </label>
        {mode === 'up' && (
          <label className="fld">
            <span className="fld-label">비밀번호 확인</span>
            <input
              className="txt"
              type="password"
              value={password2}
              onChange={(e) => setPassword2(e.target.value)}
              autoComplete="new-password"
            />
          </label>
        )}
        {mode === 'up' && (
          <p className="hint">
            이메일이나 이름은 받지 않아요. 그래서 <b>비밀번호를 잊어버리면 찾을 방법이 없어요.</b>
          </p>
        )}
        {error && (
          <p className="acct-err" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary-btn login-btn" disabled={busy || !username || !password}>
          {busy ? '잠시만요…' : mode === 'up' ? '가입하고 시작하기' : '로그인'}
        </button>
      </form>
    </main>
  );
}
