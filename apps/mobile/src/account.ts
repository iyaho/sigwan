// supabase-js는 URL을 쓴다. RN의 URL은 빠진 데가 있어서 먼저 채운다 (순수 JS — 재빌드 필요 없음)
import 'react-native-url-polyfill/auto';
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
import Storage from 'expo-sqlite/kv-store';
import { AppState } from 'react-native';
import { onOutboxWrite } from './db/outboxEvents';
import { getDb, getMeta, retireDemo, setMeta, wipeLocal } from './db/sqlite';
import { enqueueAll, sqliteSyncLocal } from './db/sync';
import { useStore } from './store';

/**
 * 9.1 계정 + 7장 동기화를 앱에 붙인다. 웹(apps/web/src/lib/account.ts)과 같은 흐름이다.
 *
 * 세션은 expo-sqlite의 키-값 저장소에 둔다. 명세 10장 5번은 Keystore(expo-secure-store)였지만
 * SecureStore는 값 하나가 2KB로 제한이고 Supabase 세션은 그보다 길다. 개인용 앱이고 allowBackup이
 * 꺼져 있어 앱 밖으로 나가지 않는다 — 공개 배포로 바뀌면 다시 본다.
 */

export const supabase = createClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL ?? SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? SUPABASE_PUBLISHABLE_KEY,
  { auth: { storage: Storage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false } },
);

let session: Session | null = null;
const server = createSupabaseServer((fn, args) => supabase.rpc(fn, args));

export const sync = createSyncRunner({
  local: sqliteSyncLocal,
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
  if ((await getMeta(ACCOUNT_KEY)) !== s.user.id) {
    // 9.2.1 — 로그인 전에 쓴 것을 계정에 합친다
    await enqueueAll();
    await setMeta(ACCOUNT_KEY, s.user.id);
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
 * 웹(apps/web/src/lib/account.ts)과 같다 — 웹에서 getSession()이 오프라인 재시도로 몇 초씩 멈추는 것을 봤다
 */
async function storedSession(): Promise<Session | null> {
  try {
    const ref = new URL(process.env.EXPO_PUBLIC_SUPABASE_URL ?? SUPABASE_URL).hostname.split('.')[0];
    const raw = await Storage.getItem(`sb-${ref}-auth-token`);
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s?.user?.id ? s : null;
  } catch {
    return null;
  }
}

let initialized = false;

/** 앱을 열 때 한 번. 저장된 세션이 있으면 이어서 동기화한다 */
export async function initAccount() {
  if (initialized) return;
  initialized = true;
  onOutboxWrite(() => {
    if (session) sync.schedule();
  });
  supabase.auth.onAuthStateChange((event, s) => {
    // 오프라인에서 갱신에 실패하면 빈 세션이 올 수 있다 — 진짜 로그아웃일 때만 비운다
    if (s) session = s;
    else if (event === 'SIGNED_OUT') {
      session = null;
      useStore.setState({ account: null });
    }
  });
  // 앱이 앞으로 나올 때 동기화 + 토큰 자동 갱신. 뒤로 가면 갱신을 멈춘다 (Supabase RN 권장)
  AppState.addEventListener('change', (st) => {
    if (st === 'active') {
      supabase.auth.startAutoRefresh();
      void sync.syncNow();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
  const stored = await storedSession();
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
  const db = await getDb();
  const r = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM outbox');
  return r?.n ?? 0;
}

/**
 * 로그아웃 — 세션과 이 기기의 데이터를 지운다(9.2.1). 처음처럼 예시가 다시 보인다.
 * 남은 변경을 올려 보는 것은 부르는 쪽(설정 화면)이 확인 창을 띄우기 전에 한다.
 */
export async function signOut() {
  sync.stop();
  await supabase.auth.signOut();
  session = null;
  await wipeLocal();
  // 로그인 화면으로. 다음 로그인 때 데이터를 새로 읽는다(ready: false)
  useStore.setState({ account: null, ready: false, syncStatus: { state: 'off', lastAt: null, error: null } });
}

/**
 * 9.4 계정 삭제 — 비밀번호로 한 번 더 로그인해 본인임을 확인하고, 서버의 모든 데이터(delete_my_account →
 * CASCADE)와 이 기기의 데이터를 지운다. 되돌릴 수 없다. 웹과 같다.
 */
export async function deleteAccount(password: string) {
  const username = useStore.getState().account?.username;
  if (!username) throw new Error('로그인 상태가 아니에요');
  const check = await supabase.auth.signInWithPassword({ email: authEmail(username), password });
  if (check.error) throw new Error(authErrorMessage(check.error));
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw new Error(`계정을 삭제하지 못했어요: ${error.message}`);
  sync.stop();
  await supabase.auth.signOut({ scope: 'local' });
  session = null;
  await wipeLocal();
  useStore.setState({ account: null, ready: false, syncStatus: { state: 'off', lastAt: null, error: null } });
}
