import { GRADE_COLOR, GRADE_LABEL, priorityScore, sortByPriority } from './score';
import type { Block, Task } from './types';
import { filterByView, isInToday, localDate, viewProgress } from './views';

/**
 * 3.5 「오늘」 위젯에 들어갈 내용. 위젯 쪽 코드는 이걸 그리기만 한다.
 *
 * 앱 일정 탭의 「오늘」과 같은 함수(filterByView · viewProgress · sortByPriority)로 센다.
 * 위젯이 3/8이라 하고 앱이 4/8이라 하면 둘 중 하나는 거짓말이다 (3.5, 11.1).
 */

export const TODAY_WIDGET_LIMIT = 5;

export interface TodayWidgetItem {
  id: string;
  title: string;
  done: boolean;
  /** 등급색. 끝낸 것은 null */
  color: string | null;
  /** '14:00' · '내일 09:00' · '지남' · '' */
  meta: string;
}

export interface TodayWidgetData {
  /** '10월 20일 (화)' */
  dateLabel: string;
  done: number;
  total: number;
  items: TodayWidgetItem[];
  /** 자리가 없어 못 보여준 열린 할 일 수 */
  more: number;
}

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function metaOf(t: Task, now: Date): string {
  if (t.status === 'done' || !t.due_at) return '';
  const due = new Date(t.due_at);
  if (due.getTime() < now.getTime()) return '지남';
  return localDate(due) === localDate(now) ? hhmm(due) : `내일 ${hhmm(due)}`;
}

export function todayWidgetData(
  tasks: Task[],
  now = new Date(),
  limit = TODAY_WIDGET_LIMIT,
): TodayWidgetData {
  const open = sortByPriority(filterByView(tasks, 'today', now), now);
  const shownOpen = open.slice(0, limit);

  /**
   * 위젯에서 체크하면 그 줄이 바로 목록에서 빠진다. 잘못 눌렀을 때 되돌릴 길이 없어지므로
   * 오늘 끝낸 것을 남는 자리에 채워 둔다 — 다시 누르면 되살아난다.
   * 오늘 끝냈어도 「오늘」에 안 걸리는 할 일(다음 주 마감 등)은 위 숫자에 안 들어가니 여기도 안 넣는다.
   */
  const today = localDate(now);
  const doneToday = tasks
    .filter(
      (t) =>
        !t.deleted_at &&
        t.status === 'done' &&
        !!t.completed_at &&
        localDate(new Date(t.completed_at)) === today &&
        isInToday(t, now),
    )
    .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
    .slice(0, limit - shownOpen.length);

  const prog = viewProgress(tasks, 'today', now) ?? { done: 0, total: 0 };

  return {
    dateLabel: `${now.getMonth() + 1}월 ${now.getDate()}일 (${WEEKDAY[now.getDay()]})`,
    done: prog.done,
    total: prog.total,
    items: [...shownOpen, ...doneToday].map((t) => ({
      id: t.id,
      title: t.title,
      done: t.status === 'done',
      color: t.status === 'done' ? null : GRADE_COLOR[priorityScore(t, now).grade],
      meta: metaOf(t, now),
    })),
    more: open.length - shownOpen.length,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 「다음 일정」 위젯 (4×2) — 지금부터 6시간 안의 블록. 앱 「지금부터 6시간」 스트립과 같은 함수를 쓴다
// ─────────────────────────────────────────────────────────────────────────────

export const UPNEXT_WINDOW_H = 6;

/** 지금 ~ hours 뒤에 걸치는 블록, 시작 순. 이미 시작했지만 안 끝난 것도 들어간다 */
export function upNextBlocks(blocks: Block[], now = new Date(), hours = UPNEXT_WINDOW_H): Block[] {
  const from = now.getTime();
  const to = from + hours * 3600_000;
  return blocks
    .filter((b) => !b.deleted_at && Date.parse(b.end_at) > from && Date.parse(b.start_at) < to)
    .sort((a, b) => a.start_at.localeCompare(b.start_at));
}

export interface UpNextItem {
  id: string;
  /** 할 일에 딸린 블록이면 그 id. 없으면 순수 일정(수업·약속) */
  taskId: string | null;
  title: string;
  /** '14:00' — 진행 중이면 '진행 중' */
  when: string;
  /** '1시간' · '30분' · '1.5시간' */
  dur: string;
  running: boolean;
  /** 할 일의 등급색. 순수 일정은 null */
  color: string | null;
}

const durLabel = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m >= 60 ? `${(m / 60).toFixed(m % 60 ? 1 : 0)}시간` : `${m}분`;
};

export function upNextWidgetData(blocks: Block[], tasks: Task[], now = new Date()): UpNextItem[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return upNextBlocks(blocks, now).map((b) => {
    const task = b.task_id ? byId.get(b.task_id) : undefined;
    const running = Date.parse(b.start_at) <= now.getTime();
    return {
      id: b.id,
      taskId: task ? task.id : null,
      title: task?.title ?? b.title ?? '',
      when: running ? '진행 중' : hhmm(new Date(b.start_at)),
      dur: durLabel(Date.parse(b.end_at) - Date.parse(b.start_at)),
      running,
      color: task ? GRADE_COLOR[priorityScore(task, now).grade] : null,
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 「급한 3개」 위젯 (2×2) — 점수 상위 3개 + 등급색. 앱 「전체(급한 순)」의 맨 위 세 줄과 같다
// ─────────────────────────────────────────────────────────────────────────────

export interface UrgentItem {
  id: string;
  title: string;
  grade: string;
  color: string;
  /** '지남' · '오늘 14:00' · '내일' · '12/9' · '' */
  due: string;
}

function dueShort(t: Task, now: Date): string {
  if (t.due_at) {
    const d = new Date(t.due_at);
    if (d.getTime() < now.getTime()) return '지남';
    if (localDate(d) === localDate(now)) return `오늘 ${hhmm(d)}`;
    if (localDate(d) === localDate(new Date(now.getTime() + 864e5))) return '내일';
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }
  return t.day_of === localDate(now) ? '오늘' : '';
}

export function urgentWidgetData(tasks: Task[], now = new Date(), n = 3): UrgentItem[] {
  // 인박스(someday)는 날짜가 없어 정렬에서 빠진다 (4장)
  const open = filterByView(tasks, 'all', now).filter((t) => t.kind !== 'someday');
  return sortByPriority(open, now)
    .slice(0, n)
    .map((t) => {
      const g = priorityScore(t, now).grade;
      return { id: t.id, title: t.title, grade: GRADE_LABEL[g], color: GRADE_COLOR[g], due: dueShort(t, now) };
    });
}
