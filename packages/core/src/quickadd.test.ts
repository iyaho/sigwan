import { describe, expect, it } from 'vitest';
import { parseQuickAdd } from './quickadd';

// 2026-12-04 (금) 10:00 KST
const NOW = new Date('2026-12-04T10:00:00+09:00');
const p = (s: string, ignore?: Set<number>) => parseQuickAdd(s, NOW, ignore);

describe('parseQuickAdd — 3.3 한 줄 입력', () => {
  it('명세 예: 날짜·시각·태그·중요도·소요 시간을 칸으로, 나머지는 제목', () => {
    const r = p('내일 3시 보고서 제출 2h #학교 !5');
    expect(r).toMatchObject({
      title: '보고서 제출',
      date: '2026-12-05',
      time: '15:00',
      estimateMin: 120,
      importance: 5,
      tags: ['학교'],
    });
    expect(r.tokens.map((t) => t.label)).toEqual(['12/5 (토)', '15:00', '2시간', '#학교', '중요도 5']);
  });

  it('한국어 꼴 — 오후 3시 반 · 1시간 30분 · 다음주 월요일', () => {
    expect(p('다음주 월요일 오후 3시 반 회의 1시간 30분')).toMatchObject({
      title: '회의',
      date: '2026-12-07',
      time: '15:30',
      estimateMin: 90,
    });
  });

  it('「2시간」을 시각으로, 「3시 30분」의 30분을 소요 시간으로 읽지 않는다', () => {
    expect(p('스터디 2시간')).toMatchObject({ title: '스터디', time: null, estimateMin: 120 });
    expect(p('면담 3시 30분')).toMatchObject({ title: '면담', time: '15:30', estimateMin: null });
  });

  it('오전·오후 없이 1~7시는 오후, 8시부터는 그대로', () => {
    expect(p('운동 7시').time).toBe('19:00');
    expect(p('수업 9시').time).toBe('09:00');
    expect(p('오전 7시 조깅').time).toBe('07:00');
    expect(p('오후 12시 점심').time).toBe('12:00');
  });

  it('시각만 있으면 — 아직 안 지났으면 오늘, 지났으면 내일', () => {
    expect(p('메일 답장 15:30').date).toBe('2026-12-04');
    expect(p('메일 답장 9:00').date).toBe('2026-12-05');
  });

  it('요일 — 이번 주는 가장 가까운 그 요일(오늘 포함), 주말은 토요일', () => {
    expect(p('청소 금요일').date).toBe('2026-12-04');
    expect(p('청소 화요일').date).toBe('2026-12-08');
    expect(p('빨래 주말').date).toBe('2026-12-05');
  });

  it('M/D · M월 D일 — 지난 날짜면 내년', () => {
    expect(p('기말 12/18').date).toBe('2026-12-18');
    expect(p('개강 3월 2일').date).toBe('2027-03-02');
    expect(p('신정 1/1').date).toBe('2027-01-01');
  });

  it('기간 9/10~9/15 → 시작일과 마감, @시각 → 바로 블록', () => {
    expect(p('포폴 정리 12/8~12/12 @14:00')).toMatchObject({
      title: '포폴 정리',
      startDate: '2026-12-08',
      date: '2026-12-12',
      blockAt: '14:00',
    });
  });

  it('못 읽는 것은 제목에 남는다 — 틀리게 읽는 것보다 덜 읽는 게 낫다', () => {
    expect(p('3/45 과제 !9 #')).toMatchObject({ title: '3/45 과제 !9 #', date: null, importance: null, tokens: [] });
    expect(p('C#공부').tags).toEqual([]); // 단어 가운데 #은 태그가 아니다
    expect(p('25시 편의점').time).toBeNull();
  });

  it('칩을 끄면 그 글자는 제목으로 돌아간다', () => {
    const first = p('내일 저녁 약속');
    const tok = first.tokens[0]!;
    expect(p('내일 저녁 약속', new Set([tok.start]))).toMatchObject({ title: '내일 저녁 약속', date: null });
  });

  it('태그는 여러 개, 같은 것은 한 번', () => {
    expect(p('#학교 과제 #SINE #학교').tags).toEqual(['학교', 'SINE']);
  });
});
