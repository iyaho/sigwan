import type { Block, DemoIds, Tag, Task, TaskTag } from '@sigwan/core';
import {
  DEMO_IDS_KEY,
  DEMO_STATE_KEY,
  demoIdsOf,
  demoRowsToDelete,
  detectLegacyDemo,
  makeMockData,
} from '@sigwan/core';
import * as SQLite from 'expo-sqlite';

/**
 * 로컬 SQLite — 명세 5장 스키마 그대로 + outbox.
 *
 * 7장 동기화 계약을 서버 없이도 지킨다:
 *  - id는 클라이언트 UUIDv7 (core/newId)
 *  - rev 단조 증가, deleted_at 툼스톤
 *  - 모든 쓰기는 outbox에 한 줄 남긴다 → M2에서 온라인 시 순서대로 flush
 *  - user_id는 레포지토리가 주입한다. 화면 코드는 모른다
 *
 * 지금은 SQL 문자열이다. Drizzle(11.3)은 스키마가 굳은 뒤 마이그레이션 생성기와 함께 얹는다 —
 * 지금 넣으면 babel inline-import·drizzle-kit 설정이 첫 실행을 막는다.
 */

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * 쓰기 직렬 큐.
 *
 * expo-sqlite는 연결 하나를 공유한다. 트랜잭션이 겹치면
 *   withTransactionAsync          → "cannot rollback - no transaction is active"
 *   withExclusiveTransactionAsync → "database is locked"
 * 둘 다 같은 병 — 동시 접근이다. 트랜잭션 종류를 바꾸는 대신 쓰기를 한 줄로 세운다.
 * 읽기는 WAL이라 서로 막지 않으므로 큐에 넣지 않는다.
 */
let chain: Promise<unknown> = Promise.resolve();

export function serial<T>(fn: () => Promise<T>): Promise<T> {
  // 앞 작업이 실패해도 줄은 계속 간다
  const next = chain.then(fn, fn);
  chain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/** 모든 쓰기는 이걸로. 큐에 서고, 그 안에서만 트랜잭션을 연다. */
export async function withWrite<T>(fn: (db: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
  const db = await getDb();
  return serial(async () => {
    let out!: T;
    await db.withTransactionAsync(async () => {
      out = await fn(db);
    });
    return out;
  });
}

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) dbPromise = open();
  return dbPromise;
}

async function open() {
  const db = await SQLite.openDatabaseAsync('sigwan.db');
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      notes TEXT,
      kind TEXT NOT NULL CHECK (kind IN ('day','deadline','someday')),
      status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done')),
      day_of TEXT,
      start_at TEXT,
      due_at TEXT,
      estimate_min INTEGER NOT NULL DEFAULT 60,
      spent_min INTEGER NOT NULL DEFAULT 0,
      importance INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
      progress REAL NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      parent_id TEXT,
      rrule TEXT,
      sort_order REAL NOT NULL DEFAULT 0,
      score REAL,
      source TEXT NOT NULL DEFAULT 'manual',
      estimate_is_ai INTEGER NOT NULL DEFAULT 0,
      is_locked INTEGER NOT NULL DEFAULT 0,
      enc_blob BLOB,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT,
      deleted_at TEXT,
      rev INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_active ON tasks (user_id, status) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_tasks_rev ON tasks (user_id, rev);

    CREATE TABLE IF NOT EXISTS blocks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      task_id TEXT,
      title TEXT,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL CHECK (end_at > start_at),
      is_all_day INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'manual',
      deleted_at TEXT,
      updated_at TEXT NOT NULL DEFAULT '',     -- 7장 LWW 기준. 레포가 쓸 때마다 찍는다
      rev INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_blocks_range ON blocks (user_id, start_at, end_at) WHERE deleted_at IS NULL;

    CREATE TABLE IF NOT EXISTS tags (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      sort_order REAL NOT NULL DEFAULT 0,
      deleted_at TEXT,
      updated_at TEXT NOT NULL DEFAULT '',     -- 7장 LWW 기준. 레포가 쓸 때마다 찍는다
      rev INTEGER NOT NULL DEFAULT 0,
      UNIQUE (user_id, name)
    );
    CREATE TABLE IF NOT EXISTS task_tags (
      task_id TEXT NOT NULL,
      tag_id TEXT NOT NULL,
      PRIMARY KEY (task_id, tag_id)
    );

    -- 시간표 한 벌 (3.8.1). 기간을 여기가 갖는다 — 학기일 수도, 알바 스케줄이 바뀐 시기일 수도
    CREATE TABLE IF NOT EXISTS timetables (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      active_from TEXT,
      active_to TEXT,
      deleted_at TEXT,
      updated_at TEXT NOT NULL DEFAULT '',     -- 7장 LWW 기준. 레포가 쓸 때마다 찍는다
      rev INTEGER NOT NULL DEFAULT 0
    );

    -- 명세 3.8 / 5.1 — 고정 일정·설정·체크
    -- 기존 설치에도 IF NOT EXISTS로 그냥 생긴다. 마이그레이션이 따로 필요 없다.
    CREATE TABLE IF NOT EXISTS routines (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      timetable_id TEXT NOT NULL DEFAULT '',     -- 어느 시간표인가
      name TEXT NOT NULL,
      weekdays TEXT NOT NULL,                    -- '0,2' — 0=월 … 6=일
      start_min INTEGER NOT NULL,
      end_min INTEGER NOT NULL CHECK (end_min > start_min),  -- 자정 넘김 미지원 (3.8.1)
      color TEXT NOT NULL,
      active_from TEXT,
      active_to TEXT,
      deleted_at TEXT,
      updated_at TEXT NOT NULL DEFAULT '',     -- 7장 LWW 기준. 레포가 쓸 때마다 찍는다
      rev INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_routines_live ON routines (user_id) WHERE deleted_at IS NULL;

    CREATE TABLE IF NOT EXISTS settings (
      user_id TEXT PRIMARY KEY,
      sleep TEXT NOT NULL,                       -- JSON {weekdayStart,weekdayEnd,weekendStart,weekendEnd}
      weight_urgent REAL NOT NULL DEFAULT 0.6,
      half_life_hours REAL NOT NULL DEFAULT 48,
      gap_min INTEGER NOT NULL DEFAULT 10,
      updated_at TEXT NOT NULL,
      rev INTEGER NOT NULL DEFAULT 0
    );

    -- id가 routine_id + ':' + day 로 계산된 값이다 (명세 5.1). 7장 UUIDv7 원칙의 유일한 예외 —
    -- 이 행은 '새로 만드는 것'이 아니라 (일정, 날짜) 한 쌍에 대한 사실이라, 웹과 앱이
    -- 각각 체크해도 같은 행을 두 번 쓰게 되어 병합이 필요 없다.
    CREATE TABLE IF NOT EXISTS routine_checks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      routine_id TEXT NOT NULL,
      day TEXT NOT NULL,                         -- 로컬 날짜 YYYY-MM-DD (7장)
      checked_at TEXT NOT NULL,
      deleted_at TEXT,
      updated_at TEXT NOT NULL DEFAULT '',     -- 7장 LWW 기준. 레포가 쓸 때마다 찍는다
      rev INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_routine_checks_day ON routine_checks (user_id, day) WHERE deleted_at IS NULL;

    -- 7장 아웃박스: 로컬 쓰기 로그. M2에서 온라인이 되면 seq 순으로 서버에 flush
    CREATE TABLE IF NOT EXISTS outbox (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT NOT NULL,
      row_id TEXT NOT NULL,
      op TEXT NOT NULL CHECK (op IN ('upsert','delete')),
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      base_rev INTEGER                           -- 기록할 때의 동기화 커서 (core/sync.ts)
    );

    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  // CREATE TABLE IF NOT EXISTS는 이미 있는 테이블에 컬럼을 더해주지 않는다. 그건 ALTER다.
  await ensureColumn(db, 'routines', 'timetable_id', "timetable_id TEXT NOT NULL DEFAULT ''");
  for (const t of ['blocks', 'tags', 'timetables', 'routines', 'routine_checks']) {
    await ensureColumn(db, t, 'updated_at', "updated_at TEXT NOT NULL DEFAULT ''");
    // 컬럼이 막 생긴 기기의 옛 행은 빈 값이다. 서버는 빈 시각을 못 받으므로 지금으로 채운다
    await db.runAsync(`UPDATE ${t} SET updated_at = ? WHERE updated_at = ''`, new Date().toISOString());
  }
  await ensureColumn(db, 'outbox', 'base_rev', 'base_rev INTEGER');
  await migrateTimetables(db);
  await seedIfEmpty(db);
  return db;
}

/**
 * 없으면 컬럼을 더한다.
 *
 * 스키마를 `CREATE TABLE IF NOT EXISTS` 한 덩어리로 두면 새로 까는 기기는 맞지만
 * **이미 깔린 기기는 영영 옛 모양으로 남는다.** 컬럼이 늘 때마다 여기 한 줄씩 는다.
 * (Drizzle을 얹으면 이 일을 마이그레이션 파일이 대신한다 — 11.3)
 *
 * NOT NULL 컬럼을 더하려면 기본값이 있어야 한다. 빈 문자열이 "주인 없음"이고,
 * 바로 아래 migrateTimetables가 그걸 「기본」 시간표로 채운다.
 */
async function ensureColumn(db: SQLite.SQLiteDatabase, table: string, column: string, ddl: string) {
  const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  if (cols.some((c) => c.name === column)) return;
  await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

/**
 * 기간이 고정 일정에서 시간표로 올라갔다 (3.8.1).
 * 이미 만든 일정은 「기본」 한 벌에 넣어준다 — 안 그러면 주인이 없어 화면에서 통째로 사라진다.
 *
 * 옛 컬럼(active_from/active_to)은 그냥 둔다. SQLite에서 컬럼을 지우려면 테이블을 다시 만들어야 하고,
 * 안 읽으면 그만인 값 때문에 마이그레이션을 위험하게 만들 이유가 없다.
 */
async function migrateTimetables(db: SQLite.SQLiteDatabase) {
  const orphan = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM routines WHERE timetable_id = '' OR timetable_id IS NULL",
  );
  if ((orphan?.n ?? 0) === 0) return;
  await serial(() =>
    db.withTransactionAsync(async () => {
      await db.runAsync(
        "INSERT OR REPLACE INTO timetables (id,user_id,name,active_from,active_to,deleted_at,updated_at,rev) VALUES ('tt-legacy','local-user','기본',NULL,NULL,NULL,?,0)",
        new Date().toISOString(),
      );
      await db.runAsync("UPDATE routines SET timetable_id = 'tt-legacy' WHERE timetable_id = '' OR timetable_id IS NULL");
    }),
  );
}

/** 첫 실행에 목 데이터 (16.8-4). 트랜잭션 안에서 count를 봐서 두 번 들어가지 않는다 */
async function seedIfEmpty(db: SQLite.SQLiteDatabase) {
  /**
   * 할 일만 보면 안 된다. 할 일이 지워지고 태그만 남은 상태에서 다시 심으면
   * 같은 이름의 태그를 또 넣게 되고 UNIQUE(user_id, name)에 걸린다.
   * 게다가 아래 INSERT가 맨 INSERT였어서 그대로 예외가 됐다 — 지금은 OR REPLACE다.
   */
  // 예시를 이미 넣었거나 지웠다 — 다시 넣지 않는다 (core/demo.ts)
  const state = await db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', DEMO_STATE_KEY);
  if (state) return;

  const row = await db.getFirstAsync<{ n: number }>(
    'SELECT (SELECT COUNT(*) FROM tasks) + (SELECT COUNT(*) FROM tags) AS n',
  );
  if ((row?.n ?? 0) > 0) {
    // 예시 id를 적어 두기 전에 깔린 기기. 판별에 쓰는 열만 읽는다
    const ids = detectLegacyDemo({
      tasks: await db.getAllAsync<Task>('SELECT id, created_at, parent_id FROM tasks'),
      blocks: await db.getAllAsync<Block>('SELECT id, task_id, title FROM blocks'),
      tags: await db.getAllAsync<Tag>('SELECT id, name FROM tags'),
      taskTags: await db.getAllAsync<TaskTag>('SELECT task_id, tag_id FROM task_tags'),
    });
    await serial(() => markDemo(db, ids, ids.tasks.length ? 'shown' : 'cleared'));
    return;
  }
  const m = makeMockData(new Date());
  // open() 안에서 불리므로 withWrite(→getDb)를 쓰면 자기 자신을 기다려 교착된다
  await serial(() =>
    db.withTransactionAsync(async () => {
    for (const t of m.tags) {
      await db.runAsync(
        'INSERT OR REPLACE INTO tags (id,user_id,name,color,sort_order,deleted_at,updated_at,rev) VALUES (?,?,?,?,?,?,?,?)',
        t.id, t.user_id, t.name, t.color, t.sort_order, t.deleted_at, t.updated_at, t.rev,
      );
    }
    for (const t of m.tasks) {
      await db.runAsync(
        `INSERT OR REPLACE INTO tasks (id,user_id,title,notes,kind,status,day_of,start_at,due_at,estimate_min,spent_min,
          importance,progress,pinned,parent_id,rrule,sort_order,score,source,estimate_is_ai,is_locked,enc_blob,
          created_at,updated_at,completed_at,deleted_at,rev)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        t.id, t.user_id, t.title, t.notes, t.kind, t.status, t.day_of, t.start_at, t.due_at, t.estimate_min,
        t.spent_min, t.importance, t.progress, t.pinned ? 1 : 0, t.parent_id, t.rrule, t.sort_order, t.score,
        t.source, t.estimate_is_ai ? 1 : 0, t.is_locked ? 1 : 0, null, t.created_at, t.updated_at,
        t.completed_at, t.deleted_at, t.rev,
      );
    }
    for (const b of m.blocks) {
      await db.runAsync(
        'INSERT OR REPLACE INTO blocks (id,user_id,task_id,title,start_at,end_at,is_all_day,source,deleted_at,updated_at,rev) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        b.id, b.user_id, b.task_id, b.title, b.start_at, b.end_at, b.is_all_day ? 1 : 0, b.source, b.deleted_at, b.updated_at, b.rev,
      );
    }
    for (const tt of m.taskTags) {
      await db.runAsync('INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?,?)', tt.task_id, tt.tag_id);
    }
      await db.runAsync("INSERT OR REPLACE INTO meta (key,value) VALUES ('seeded_at', ?)", new Date().toISOString());
      await markDemo(db, demoIdsOf(m), 'shown');
    }),
  );
}

async function markDemo(db: SQLite.SQLiteDatabase, ids: DemoIds, state: 'shown' | 'cleared') {
  await db.runAsync('INSERT OR REPLACE INTO meta (key,value) VALUES (?,?)', DEMO_IDS_KEY, JSON.stringify(ids));
  await db.runAsync('INSERT OR REPLACE INTO meta (key,value) VALUES (?,?)', DEMO_STATE_KEY, state);
}

const qs = (n: number) => Array(n).fill('?').join(',');

/**
 * 예시 데이터를 치운다 — 직접 뭔가를 처음 등록할 때, 그리고 로그인할 때.
 * 예시를 고친 outbox 기록도 같이 지운다 — 예시는 서버로 가면 안 된다.
 * 지운 id를 돌려준다(화면 상태에서도 빼야 한다). 이미 치웠으면 null.
 */
export async function clearDemo(): Promise<DemoIds | null> {
  return withWrite(async (db) => {
    const st = await db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', DEMO_STATE_KEY);
    if (st?.value !== 'shown') return null;
    const raw = await db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', DEMO_IDS_KEY);
    const ids: DemoIds = raw ? JSON.parse(raw.value) : { tasks: [], blocks: [], tags: [] };
    const del = demoRowsToDelete(ids, {
      tasks: await db.getAllAsync<Task>('SELECT id, parent_id FROM tasks'),
      blocks: await db.getAllAsync<Block>('SELECT id, task_id FROM blocks'),
      taskTags: await db.getAllAsync<TaskTag>('SELECT task_id, tag_id FROM task_tags'),
    });
    const { tasks, blocks, tags } = del;
    await db.runAsync(`DELETE FROM tasks WHERE id IN (${qs(tasks.length)})`, ...tasks);
    await db.runAsync(`DELETE FROM blocks WHERE id IN (${qs(blocks.length)})`, ...blocks);
    await db.runAsync(`DELETE FROM tags WHERE id IN (${qs(tags.length)})`, ...tags);
    await db.runAsync(
      `DELETE FROM task_tags WHERE task_id IN (${qs(tasks.length)}) OR tag_id IN (${qs(tags.length)})`,
      ...tasks, ...tags,
    );
    await db.runAsync(
      `DELETE FROM outbox WHERE (table_name IN ('tasks','task_tags') AND row_id IN (${qs(tasks.length)}))
         OR (table_name = 'blocks' AND row_id IN (${qs(blocks.length)}))
         OR (table_name = 'tags' AND row_id IN (${qs(tags.length)}))`,
      ...tasks, ...blocks, ...tags,
    );
    await markDemo(db, { tasks: [], blocks: [], tags: [] }, 'cleared');
    return del;
  });
}

/**
 * 로그인 상태에서는 예시를 쓰지 않는다 — 보여 있으면 치우고, 아직 안 넣었으면 다시는 안 넣게 적어 둔다.
 * 로그인 화면이 먼저 나오므로(9.2.1) 예시를 보여 줄 자리가 없다. 웹과 같다
 */
export async function retireDemo(): Promise<void> {
  await clearDemo();
  if (!(await getMeta(DEMO_STATE_KEY))) await setMeta(DEMO_STATE_KEY, 'cleared');
}

/** 로그아웃 — 이 기기의 데이터를 전부 지운다 */
export async function wipeLocal() {
  const db = await getDb();
  await serial(async () => {
    await db.execAsync(
      'DELETE FROM task_tags; DELETE FROM blocks; DELETE FROM tasks; DELETE FROM tags;' +
        ' DELETE FROM routine_checks; DELETE FROM routines; DELETE FROM timetables; DELETE FROM settings;' +
        ' DELETE FROM outbox; DELETE FROM meta;',
    );
    // 예시를 다시 넣지 않는다 — 로그아웃한 동안 홈 화면 위젯에 예시가 보이면 안 된다
    await markDemo(db, { tasks: [], blocks: [], tags: [] }, 'cleared');
  });
}

/** 개발용 — 전부 지우고 예시를 다시 심는다 */
export async function resetAll() {
  await wipeLocal();
  const db = await getDb();
  await db.runAsync('DELETE FROM meta WHERE key = ?', DEMO_STATE_KEY);
  await seedIfEmpty(db);
}

/** 앱 설정 몇 개 — 온보딩 봤는지 같은 것. 동기화 대상이 아니라 meta에 둔다 */
export async function getMeta(key: string): Promise<string | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key);
  return r?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  const db = await getDb();
  await serial(() => db.runAsync('INSERT OR REPLACE INTO meta (key,value) VALUES (?,?)', key, value));
}
