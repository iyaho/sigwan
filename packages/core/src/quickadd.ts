import { ymd } from './calendar';

/**
 * 3.3 한 줄 입력 — 「내일 3시 보고서 2시간 #학교 !5」를 칸으로 나눈다.
 *
 * 명세의 토큰(`#태그` `!1~!5` `2h` `90m` `9/15` `~` `@14:00`)에 한국어로 흔히 쓰는 꼴을 더 받는다:
 * 오늘·내일·모레·이번 주말·(다음주) 금요일·12월 5일 · 오전/오후 3시 (반|30분) · 15:30 · 2시간 · 30분 · 1시간 30분
 *
 * 읽은 토큰은 제목에서 뺀다. 못 읽은 것은 전부 제목으로 남는다 — 틀리게 읽는 것보다 덜 읽는 게 낫다.
 * 화면은 tokens를 칩으로 보여 주고, 칩을 끄면(ignore) 그 글자는 다시 제목이 된다.
 */

export type QuickTokenKind = 'date' | 'range' | 'time' | 'estimate' | 'importance' | 'tag' | 'block';

export interface QuickToken {
  kind: QuickTokenKind;
  /** 입력에서 차지한 글자 그대로 */
  text: string;
  /** 칩에 보일 말 — '12/5 (금)' · '15:00' · '1.5시간' · '중요도 5' · '#학교' · '바로 14:00 블록' */
  label: string;
  start: number;
  end: number;
}

export interface QuickAdd {
  title: string;
  /** YYYY-MM-DD */
  date: string | null;
  /** HH:MM — 있으면 마감 시각(deadline), 없으면 그날 하루 할 일(day) */
  time: string | null;
  /** `9/10~9/15`의 앞쪽. YYYY-MM-DD */
  startDate: string | null;
  estimateMin: number | null;
  importance: number | null;
  tags: string[];
  /** `@14:00` — 저장하면서 그 시각에 블록을 잡는다. 날짜는 date, 없으면 오늘 */
  blockAt: string | null;
  tokens: QuickToken[];
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const p2 = (n: number) => String(n).padStart(2, '0');
const hm = (h: number, m: number) => `${p2(h)}:${p2(m)}`;

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dateLabel = (d: Date) => `${d.getMonth() + 1}/${d.getDate()} (${WEEKDAYS[d.getDay()]})`;

/** M/D — 오늘보다 이전이면 내년이다 (12월에 「1/5」라고 쓰면 다음 해 1월이다) */
function monthDay(m: number, d: number, now: Date): Date | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  let y = now.getFullYear();
  let out = new Date(y, m - 1, d);
  if (out.getMonth() !== m - 1) return null; // 2/30 같은 것
  if (ymd(out) < ymd(now)) {
    y += 1;
    out = new Date(y, m - 1, d);
  }
  return out;
}

/** '금요일' → 오늘 이후 가장 가까운 금요일(오늘이 금요일이면 오늘). '다음주 금요일'은 다음 주(월요일 시작)의 금요일 */
function weekday(dow: number, next: boolean, now: Date): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!next) return addDays(today, (dow - today.getDay() + 7) % 7);
  const mon = (today.getDay() + 6) % 7; // 0=월
  const nextMonday = addDays(today, 7 - mon);
  return addDays(nextMonday, (dow + 6) % 7);
}

/**
 * 「3시」 — 오전·오후를 안 쓰면 1~7시는 오후로 읽는다. 마감을 새벽 3시로 잡을 일은 드물다.
 * 8~12시는 쓴 그대로(아침 8시 · 낮 12시).
 */
function hourOf(h: number, ampm: string | undefined): number | null {
  if (h > 24) return null;
  if (ampm === '오전') return h === 12 ? 0 : h;
  if (ampm === '오후') return h < 12 ? h + 12 : h;
  if (h >= 1 && h <= 7) return h + 12;
  return h === 24 ? 0 : h;
}

interface Rule {
  kind: QuickTokenKind;
  re: RegExp;
  read: (m: RegExpExecArray, now: Date, out: QuickAdd) => string | null; // 칩 이름. null이면 못 읽은 것
}

// 앞에서부터 차례로 먹는다. 순서가 중요하다 — 「3시 30분」의 30분을 소요 시간으로, 「2시간」의 2시를 시각으로 읽지 않게
const B = '(?<=^|\\s)'; // 단어 앞
const E = '(?=$|\\s)'; // 단어 뒤
const RULES: Rule[] = [
  {
    kind: 'block',
    re: new RegExp(`${B}@(\\d{1,2})(?::(\\d{2}))?${E}`, 'g'),
    read: (m, _now, out) => {
      const h = Number(m[1]);
      const mi = Number(m[2] ?? 0);
      if (h > 23 || mi > 59) return null;
      out.blockAt = hm(h, mi);
      return `바로 ${out.blockAt} 블록`;
    },
  },
  {
    kind: 'range',
    re: new RegExp(`${B}(\\d{1,2})/(\\d{1,2})\\s*~\\s*(\\d{1,2})/(\\d{1,2})${E}`, 'g'),
    read: (m, now, out) => {
      const a = monthDay(Number(m[1]), Number(m[2]), now);
      const b = monthDay(Number(m[3]), Number(m[4]), now);
      if (!a || !b) return null;
      out.startDate = ymd(a);
      out.date = ymd(b);
      return `${dateLabel(a)} ~ ${dateLabel(b)}`;
    },
  },
  {
    kind: 'date',
    re: new RegExp(`${B}(오늘|내일|모레|이번\\s?주말|주말)${E}`, 'g'),
    read: (m, now, out) => {
      const w = (m[1] ?? '').replace(/\s/g, '');
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const d =
        w === '오늘' ? today : w === '내일' ? addDays(today, 1) : w === '모레' ? addDays(today, 2) : weekday(6, false, now);
      out.date = ymd(d);
      return dateLabel(d);
    },
  },
  {
    kind: 'date',
    re: new RegExp(`${B}(?:(이번\\s?주|다음\\s?주)\\s?)?([월화수목금토일])요일${E}`, 'g'),
    read: (m, now, out) => {
      const d = weekday(WEEKDAYS.indexOf(m[2] ?? ''), !!m[1]?.startsWith('다음'), now);
      out.date = ymd(d);
      return dateLabel(d);
    },
  },
  {
    kind: 'date',
    re: new RegExp(`${B}(\\d{1,2})월\\s?(\\d{1,2})일${E}`, 'g'),
    read: (m, now, out) => {
      const d = monthDay(Number(m[1]), Number(m[2]), now);
      if (!d) return null;
      out.date = ymd(d);
      return dateLabel(d);
    },
  },
  {
    kind: 'date',
    re: new RegExp(`${B}(\\d{1,2})/(\\d{1,2})${E}`, 'g'),
    read: (m, now, out) => {
      const d = monthDay(Number(m[1]), Number(m[2]), now);
      if (!d) return null;
      out.date = ymd(d);
      return dateLabel(d);
    },
  },
  {
    kind: 'time',
    // 오후 3시 · 3시 반 · 3시 30분 — 「시간」(소요 시간)은 시각이 아니다
    re: new RegExp(`${B}(?:(오전|오후)\\s?)?(\\d{1,2})시(?!간)(?:\\s?(반|\\d{1,2}분))?${E}`, 'g'),
    read: (m, _now, out) => {
      const h = hourOf(Number(m[2]), m[1]);
      const mi = !m[3] ? 0 : m[3] === '반' ? 30 : Number(m[3].replace('분', ''));
      if (h === null || mi > 59) return null;
      out.time = hm(h, mi);
      return out.time;
    },
  },
  {
    kind: 'time',
    re: new RegExp(`${B}(\\d{1,2}):(\\d{2})${E}`, 'g'),
    read: (m, _now, out) => {
      const h = Number(m[1]);
      const mi = Number(m[2]);
      if (h > 23 || mi > 59) return null;
      out.time = hm(h, mi);
      return out.time;
    },
  },
  {
    kind: 'estimate',
    // 2h · 1.5h · 90m · 1h30m · 2시간 · 30분 · 1시간 30분
    re: new RegExp(
      `${B}(?:(\\d+(?:\\.\\d+)?)\\s?(?:h|시간)(?:\\s?(\\d+)\\s?(?:m|분))?|(\\d+)\\s?(?:m|분))${E}`,
      'g',
    ),
    read: (m, _now, out) => {
      const min = m[1] ? Math.round(Number(m[1]) * 60) + Number(m[2] ?? 0) : Number(m[3]);
      if (!min || min > 24 * 60) return null;
      out.estimateMin = min;
      return min >= 60 ? `${Number((min / 60).toFixed(2))}시간` : `${min}분`;
    },
  },
  {
    kind: 'importance',
    re: new RegExp(`${B}!([1-5])${E}`, 'g'),
    read: (m, _now, out) => {
      out.importance = Number(m[1]);
      return `중요도 ${out.importance}`;
    },
  },
  {
    kind: 'tag',
    re: new RegExp(`${B}#([^\\s#]{1,50})${E}`, 'g'),
    read: (m, _now, out) => {
      const tag = m[1] ?? '';
      if (!out.tags.includes(tag)) out.tags.push(tag);
      return `#${tag}`;
    },
  },
];

/**
 * @param ignore 칩을 꺼서 읽지 않기로 한 토큰의 시작 위치. 그 글자는 제목으로 남는다
 */
export function parseQuickAdd(text: string, now = new Date(), ignore: ReadonlySet<number> = new Set()): QuickAdd {
  const out: QuickAdd = {
    title: '',
    date: null,
    time: null,
    startDate: null,
    estimateMin: null,
    importance: null,
    tags: [],
    blockAt: null,
    tokens: [],
  };
  // 이미 먹은 자리 — 뒤 규칙이 같은 글자를 또 읽지 않게
  const taken: [number, number][] = [];
  const free = (s: number, e: number) => taken.every(([a, b]) => e <= a || s >= b);

  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    for (let m = rule.re.exec(text); m; m = rule.re.exec(text)) {
      const start = m.index;
      const end = start + m[0].length;
      if (!free(start, end) || ignore.has(start)) continue;
      // 같은 종류가 둘이면 앞의 것만 (「내일 모레」는 내일)
      if (rule.kind !== 'tag' && out.tokens.some((t) => t.kind === rule.kind)) continue;
      if (rule.kind === 'date' && out.startDate) continue; // 기간(9/10~9/15)이 이미 날짜를 정했다
      const label = rule.read(m, now, out);
      if (label === null) continue;
      taken.push([start, end]);
      out.tokens.push({ kind: rule.kind, text: m[0], label, start, end });
    }
  }
  out.tokens.sort((a, b) => a.start - b.start);

  // 시각만 있고 날짜가 없으면 — 아직 안 지난 시각이면 오늘, 지났으면 내일
  if (out.time && !out.date) {
    const [h, mi] = out.time.split(':').map(Number) as [number, number];
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, mi);
    out.date = ymd(today.getTime() > now.getTime() ? today : addDays(today, 1));
  }

  let title = '';
  let pos = 0;
  for (const t of out.tokens) {
    title += text.slice(pos, t.start);
    pos = t.end;
  }
  title += text.slice(pos);
  out.title = title.replace(/\s+/g, ' ').trim();
  return out;
}
