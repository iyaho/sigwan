import type { SyncReport } from '@sigwan/core';
import {
  authEmail,
  authErrorMessage,
  createSupabaseServer,
  createSyncRunner,
  normalizeUsername,
  passwordError,
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_URL,
  usernameError,
} from '@sigwan/core';
import { createClient, type Session } from '@supabase/supabase-js';
import { useStore } from '../store';
import { db, enqueueAll, retireDemo, wipeLocal } from './db';
import { dexieSyncLocal } from './sync';

/**
 * 9.1 계정 + 7장 동기화를 웹에 붙인다. 화면은 signUp / signIn / signOut만 부른다.
 *
 * 세션은 supabase-js가 localStorage에 둔다. 할 일 데이터(IndexedDB)와는 따로다 —
 * 로그아웃하면 둘 다 지운다(9.2.1).
 */

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL ?? SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? SUPABASE_PUBLISHABLE_KEY,
);

let session: Session | null = null;
const server = createSupabaseServer((fn, args) => supabase.rpc(fn, args));

export const sync = createSyncRunner({
  local: dexieSyncLocal,
  server: () => (session ? server : null),
  onPulled: async (r: SyncReport) => {
    if (r.pulled > 0) await useStore.getState().load();
  },
  onStatus: (syncStatus) => useStore.setState({ syncStatus }),
});

/** 이 기기가 마지막으로 합친 계정. 다르면(처음 로그인) 기기 데이터를 전부 올린다 */
const ACCOUNT_KEY = 'account_uid';

async function afterSignIn(s: Session) {
  session = s;
  await retireDemo();
  const prev = await db.meta.get(ACCOUNT_KEY);
  if (prev?.value !== s.user.id) {
    // 9.2.1 — 로그인 전에 쓴 것을 계정에 합친다
    await enqueueAll();
    await db.meta.put({ key: ACCOUNT_KEY, value: s.user.id });
  }
  // 로그인 상태를 먼저 알린다. 화면은 데이터를 다 읽을 때까지(ready) 「불러오는 중」을 보여 준다 —
  // 읽기가 실패해 「다시 시도」를 눌러도 로그인 화면으로 되돌아가지 않게
  useStore.setState({ account: { username: String(s.user.user_metadata?.username ?? '') }, authChecked: true });
  await useStore.getState().load();
  sync.start();
  await sync.syncNow();
}

/**
 * 저장된 로그인을 storage에서 직접 읽는다 — 네트워크 없이. 토큰이 만료됐어도 이 기기는 로그인한 기기이니
 * 일정 화면을 연다(7장 오프라인 우선). 연결되면 supabase-js가 토큰을 갱신하고 onAuthStateChange로 새 세션이 온다.
 * 그 사이 동기화는 실패해 「오프라인」으로 보이고, outbox는 남아 있다가 다음 바퀴에 올라간다.
 */
function storedSession(): Session | null {
  try {
    const ref = new URL(import.meta.env.VITE_SUPABASE_URL ?? SUPABASE_URL).hostname.split('.')[0];
    const raw = localStorage.getItem(`sb-${ref}-auth-token`);
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s?.user?.id ? s : null;
  } catch {
    return null;
  }
}

let initialized = false;

/** 앱을 열 때 한 번. 저장된 세션이 있으면 이어서 동기화한다 */
export async function initAccount() {
  // 개발 모드의 StrictMode가 effect를 두 번 돌린다 — 리스너가 두 벌 붙지 않게
  if (initialized) return;
  initialized = true;
  supabase.auth.onAuthStateChange((event, s) => {
    // 토큰이 갱신될 때마다 온다. 세션만 바꿔 끼운다 — 로그인·로그아웃 처리는 아래 함수들이 한다.
    // 오프라인에서 갱신에 실패하면 빈 세션이 올 수 있다 — 진짜 로그아웃일 때만 비운다
    if (s) session = s;
    else if (event === 'SIGNED_OUT') session = null;
    // 갱신이 끝내 실패하면(다른 기기에서 계정을 지웠다 등) 여기로 온다 — 로그인 화면으로 돌아간다
    if (event === 'SIGNED_OUT') useStore.setState({ account: null });
  });

  // 7장 — 쓰기가 생기면 2초 모았다가, 창으로 돌아오거나 다시 연결되면 바로
  db.outbox.hook('creating', () => {
    if (session) sync.schedule();
  });
  window.addEventListener('focus', () => void sync.syncNow());
  window.addEventListener('online', () => void sync.syncNow());

  // 이 기기에 저장된 로그인이 있으면 기다리지 않고 바로 연다. getSession()은 토큰이 만료됐으면 갱신부터 하는데,
  // 오프라인이면 재시도하느라 몇 초씩 걸린다 — 그동안 「불러오는 중」에 멈춰 있게 된다(실제로 봤다).
  // 갱신은 supabase-js가 뒤에서 하고, 새 세션은 onAuthStateChange로 온다
  const stored = storedSession();
  if (stored) {
    await afterSignIn(stored);
    return;
  }
  const { data } = await supabase.auth.getSession();
  if (data.session) await afterSignIn(data.session);
  else useStore.setState({ authChecked: true }); // 로그인 화면으로
}

function check(username: string, password: string) {
  const e = usernameError(username) ?? passwordError(password);
  if (e) throw new Error(e);
}

export async function signUp(username: string, password: string) {
  check(username, password);
  const u = normalizeUsername(username);
  const { data, error } = await supabase.auth.signUp({
    email: authEmail(u),
    password,
    options: { data: { username: u } },
  });
  if (error) throw new Error(authErrorMessage(error));
  if (!data.session) throw new Error('가입은 됐지만 로그인하지 못했어요 (서버의 이메일 인증 설정이 켜져 있어요)');
  await afterSignIn(data.session);
}

export async function signIn(username: string, password: string) {
  if (!username.trim() || !password) throw new Error('아이디와 비밀번호를 입력해 주세요');
  const { data, error } = await supabase.auth.signInWithPassword({ email: authEmail(username), password });
  if (error) throw new Error(authErrorMessage(error));
  await afterSignIn(data.session);
}

/** 아직 서버에 못 올린 변경 수 — 로그아웃 전에 보여 준다 */
export async function pendingCount() {
  return db.outbox.count();
}

/**
 * 로그아웃 — 남은 변경을 한 번 올려 보고, 세션과 이 기기의 데이터를 지운다(9.2.1).
 * 다시 열면 처음처럼 예시가 보인다.
 */
export async function signOut() {
  await sync.syncNow();
  sync.stop();
  await supabase.auth.signOut();
  session = null;
  await wipeLocal();
  location.reload();
}

/**
 * 9.4 계정 삭제 — 비밀번호로 한 번 더 로그인해 본인임을 확인하고, 서버의 모든 데이터(delete_my_account →
 * CASCADE)와 이 기기의 데이터를 지운다. 되돌릴 수 없다.
 */
export async function deleteAccount(password: string) {
  const username = useStore.getState().account?.username;
  if (!username) throw new Error('로그인 상태가 아니에요');
  const check = await supabase.auth.signInWithPassword({ email: authEmail(username), password });
  if (check.error) throw new Error(authErrorMessage(check.error));
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw new Error(`계정을 삭제하지 못했어요: ${error.message}`);
  sync.stop();
  // 서버 쪽 사용자는 이미 없다 — 이 기기의 세션만 지운다
  await supabase.auth.signOut({ scope: 'local' });
  session = null;
  await wipeLocal();
  location.reload();
}
