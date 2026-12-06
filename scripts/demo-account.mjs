// 점검용 데모 계정 — 만들고(이미 있으면 로그인), 비어 있으면 「대학생의 한 주」 데이터를 넣는다.
//
//   DEMO_PASSWORD='…' TZ=Asia/Seoul NODE_USE_ENV_PROXY=1 node scripts/demo-account.mjs [--reset]
//
// 날짜는 돌리는 날 기준이다. --reset을 주면 계정을 지우고(delete_my_account) 같은 아이디·비밀번호로 다시 만든다 —
// 점검 직전에 돌리면 「이번 주」 데이터가 된다.
// 신규 가입이 닫혀 있으면 만들기는 실패한다(로그인은 된다). 그때는 잠깐 열고 돌린다.
// 주소와 publishable 키는 공개 값이다 (packages/core/src/auth.ts). 비밀번호는 이 파일에 두지 않는다.

import { randomUUID } from 'node:crypto';

const URL = 'https://dqhoxkdzhmqyfquohxao.supabase.co';
const KEY = 'sb_publishable_8w3LPQUars5szedfCa_JAA_-VdWv2e_';
const USERNAME = process.env.DEMO_USERNAME ?? 'demo_sigwan';
const PASSWORD = process.env.DEMO_PASSWORD;
if (!PASSWORD) throw new Error('DEMO_PASSWORD를 준다');
const email = `${USERNAME}@users.sigwan.invalid`;

async function call(path, body, token) {
  const res = await fetch(URL + path, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

// ── 계정 ──────────────────────────────────────────────────────────────
let r = await call('/auth/v1/token?grant_type=password', { email, password: PASSWORD });
if (r.status === 200 && process.argv.includes('--reset')) {
  const del = await call('/rest/v1/rpc/delete_my_account', {}, r.data.access_token);
  if (del.status >= 300) throw new Error(`지우기 실패: ${JSON.stringify(del.data)}`);
  console.log(`지웠다: ${USERNAME}`);
  r = { status: 0 };
}
if (r.status !== 200) {
  r = await call('/auth/v1/signup', { email, password: PASSWORD, data: { username: USERNAME } });
  if (!r.data?.access_token) throw new Error(`가입 실패: ${JSON.stringify(r.data)}`);
  console.log(`계정을 만들었다: ${USERNAME}`);
} else console.log(`이미 있는 계정: ${USERNAME}`);
const token = r.data.access_token;

const existing = await call('/rest/v1/rpc/sync_pull', { since: 0 }, token);
if (existing.data?.changes?.length) {
  console.log(`이미 데이터가 ${existing.data.changes.length}줄 있다 — 넣지 않는다`);
  process.exit(0);
}

// ── 날짜 (돌리는 날 기준, 로컬 시각) ─────────────────────────────────────
const now = new Date();
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
const day = (n) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (n, hh, mm = 0) => {
  const d = day(n);
  d.setHours(hh, mm, 0, 0);
  return d.toISOString();
};
const iso = now.toISOString();

// ── 행 ───────────────────────────────────────────────────────────────
const tags = Object.fromEntries(
  [
    ['학교', '#3e63dd'],
    ['동아리', '#8e4ec6'],
    ['알바', '#f76b15'],
    ['운동', '#30a46c'],
    ['개인', '#8b8d98'],
  ].map(([name, color], i) => [name, { id: randomUUID(), name, color, sort_order: i, deleted_at: null, updated_at: iso }]),
);

const task = (title, o = {}) => ({
  id: randomUUID(),
  title,
  notes: o.notes ?? null,
  kind: o.due ? 'deadline' : o.dayOf ? 'day' : 'someday',
  status: o.done ? 'done' : 'todo',
  day_of: o.dayOf ?? null,
  start_at: null,
  due_at: o.due ?? null,
  estimate_min: o.est ?? 60,
  spent_min: 0,
  importance: o.imp ?? 3,
  progress: o.done ? 1 : 0,
  pinned: false,
  parent_id: null,
  rrule: null,
  sort_order: 0,
  score: null,
  source: 'manual',
  estimate_is_ai: false,
  is_locked: false,
  created_at: iso,
  updated_at: iso,
  completed_at: o.done ? at(-1, 22) : null,
  deleted_at: null,
  _tags: o.tags ?? [],
});

const T = {
  os: task('운영체제 과제 4', { due: at(3, 23, 59), est: 240, imp: 4, tags: ['학교'], notes: '스케줄러 구현 + 보고서 2쪽' }),
  ds: task('자료구조 기말 준비', { due: at(10, 10), est: 600, imp: 5, tags: ['학교'] }),
  net: task('네트워크 퀴즈 복습', { due: at(4, 15), est: 90, imp: 3, tags: ['학교'] }),
  club: task('동아리 발표 자료', { due: at(6, 19), est: 180, imp: 4, tags: ['동아리'] }),
  resume: task('이력서 업데이트', { due: at(7, 18), est: 120, imp: 4, tags: ['개인'] }),
  pf: task('포트폴리오 정리', { due: at(15, 23, 59), est: 300, imp: 3, tags: ['개인'] }),
  mail: task('교수님 메일 답장', { due: at(0, 21), est: 15, imp: 3, tags: ['학교'] }),
  shop: task('장보기', { dayOf: ymd(day(0)), est: 30, imp: 2 }),
  laundry: task('빨래', { dayOf: ymd(day(0)), est: 20, imp: 2 }),
  gym: task('헬스 등록 연장', { dayOf: ymd(day(1)), est: 15, imp: 2, tags: ['운동'] }),
  book: task('읽을 책 고르기', { est: 30, imp: 2, tags: ['개인'] }),
  trip: task('방학 여행 계획', { est: 120, imp: 2, tags: ['개인'] }),
  algo: task('알고리즘 과제 3', { due: at(-1, 23, 59), est: 180, imp: 4, tags: ['학교'], done: true }),
  minutes: task('동아리 회의록 정리', { dayOf: ymd(day(-1)), est: 30, imp: 2, tags: ['동아리'], done: true }),
};

const block = (taskId, start, end, title = null) => ({
  id: randomUUID(),
  task_id: taskId,
  title,
  start_at: start,
  end_at: end,
  is_all_day: false,
  source: taskId ? 'drag' : 'manual',
  deleted_at: null,
  updated_at: iso,
});
const blocks = [
  block(T.os.id, at(1, 14), at(1, 17)),
  block(T.net.id, at(3, 16, 40), at(3, 18)),
  block(T.club.id, at(4, 20), at(4, 21, 30)),
  block(T.ds.id, at(5, 9), at(5, 12)),
  block(null, at(2, 19), at(2, 20), '팀 프로젝트 회의'),
];

const timetable = { id: randomUUID(), name: '2학기', active_from: null, active_to: null, deleted_at: null, updated_at: iso };
const routine = (name, weekdays, start, end, color) => ({
  id: randomUUID(),
  timetable_id: timetable.id,
  name,
  weekdays, // 0=월 … 6=일
  start_min: start,
  end_min: end,
  color,
  deleted_at: null,
  updated_at: iso,
});
const routines = [
  routine('자료구조', [0, 2], 630, 720, '#3e63dd'),
  routine('운영체제', [1, 3], 780, 870, '#3e63dd'),
  routine('네트워크', [0, 2], 900, 990, '#3e63dd'),
  routine('알바', [4], 1080, 1320, '#f76b15'),
  routine('알바', [5], 780, 1080, '#f76b15'),
  routine('헬스', [1, 3], 1140, 1200, '#30a46c'),
];

const settings = {
  sleep: { weekdayStart: 60, weekdayEnd: 480, weekendStart: 120, weekendEnd: 600 },
  weight_urgent: 0.6,
  half_life_hours: 48,
  gap_min: 10,
  updated_at: iso,
};

// ── 올리기 (서버의 sync_push — 앱이 쓰는 그 경로) ────────────────────────
let seq = 0;
const changes = [];
const add = (table, row) => changes.push({ seq: ++seq, table, row });
for (const t of Object.values(tags)) add('tags', t);
for (const t of Object.values(T)) {
  const { _tags, ...row } = t;
  add('tasks', row);
  if (_tags.length) add('task_tags', { task_id: t.id, tag_ids: _tags.map((n) => tags[n].id), updated_at: iso });
}
for (const b of blocks) add('blocks', b);
add('timetables', timetable);
for (const ro of routines) add('routines', ro);
add('settings', settings);

const res = await call('/rest/v1/rpc/sync_push', { changes }, token);
if (res.status !== 200) throw new Error(`sync_push 실패: ${JSON.stringify(res.data)}`);
console.log(`넣었다: ${res.data.applied.length}줄, 거절 ${res.data.rejected.length}줄`, res.data.rejected);
