import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getMeta, setMeta } from '../db/sqlite';
import { useStore } from '../store';
import { radius, sp, useTheme } from '../theme';

/**
 * 12장 온보딩 — 3화면 이하. 로그인한 뒤 처음 한 번 보인다(로그아웃하면 기기 데이터와 함께 지워져 다시 보인다).
 *
 * 마지막 장은 안내가 아니라 행동이다 — 첫 할 일을 여기서 만든다.
 * "나중에 해보세요"로 끝나는 온보딩은 아무도 안 돌아온다.
 */
const KEY = 'onboarded';

const PAGES = [
  {
    badge: '급한 순',
    title: '무엇부터 할지는\n앱이 정해 줘요',
    body: '마감까지 남은 시간이 아니라 여유 시간으로 따져요. 사흘 남았어도 20시간 걸리는 일은 내일 마감인 10분짜리 일보다 급해요. 각 줄 왼쪽의 색이 급한 정도예요.',
  },
  {
    badge: '할 일과 시간',
    title: '할 일을 시간표에\n올려 두세요',
    body: '타임라인의 빈 곳을 길게 누르면 그 시각에 할 일을 넣을 수 있어요. 블록은 길게 눌러 끌면 옮겨지고, 아래쪽 끝을 끌면 길이가 늘어나요.',
  },
  {
    badge: '지금 시작',
    title: '첫 할 일을\n적어 볼까요?',
    body: '제목만 있으면 돼요. 나머지는 기본값으로 채워져 있고, 저장하기 전에 몇 번째로 급한 일인지 미리 보여 줘요.',
    cta: '할 일 추가',
  },
];

export function Onboarding({ onAddTask }: { onAddTask: () => void }) {
  const th = useTheme();
  const insets = useSafeAreaInsets();
  const ready = useStore((s) => s.ready);
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);

  useEffect(() => {
    if (!ready) return;
    void getMeta(KEY).then((v) => {
      if (!v) setOpen(true);
    });
  }, [ready]);

  const close = async (thenAdd: boolean) => {
    setOpen(false);
    await setMeta(KEY, new Date().toISOString());
    if (thenAdd) onAddTask();
  };

  if (!open) return null;
  const p = PAGES[i] as (typeof PAGES)[number];
  const last = i === PAGES.length - 1;

  return (
    <Modal visible animationType="fade" onRequestClose={() => close(false)}>
      <View style={[styles.wrap, { backgroundColor: th.bg, paddingTop: insets.top + sp[5], paddingBottom: insets.bottom + sp[4] }]}>
        <Pressable onPress={() => close(false)} style={styles.skip} hitSlop={10}>
          <Text style={{ color: th.textFaint, fontSize: 13 }}>건너뛰기</Text>
        </Pressable>

        <View style={{ flex: 1, justifyContent: 'center', gap: sp[4] }}>
          <View style={[styles.badge, { backgroundColor: th.accentSoft }]}>
            <Text style={{ color: th.accent, fontSize: 12, fontWeight: '700' }}>{p.badge}</Text>
          </View>
          <Text style={[styles.title, { color: th.text }]}>{p.title}</Text>
          <Text style={[styles.body, { color: th.textDim }]}>{p.body}</Text>
        </View>

        <View style={styles.dots}>
          {PAGES.map((x, n) => (
            <View
              key={x.badge}
              style={[styles.dot, { backgroundColor: n === i ? th.accent : th.border, width: n === i ? 18 : 6 }]}
            />
          ))}
        </View>

        <Pressable
          onPress={() => (last ? close(true) : setI(i + 1))}
          style={[styles.next, { backgroundColor: th.accent }]}
        >
          <Text style={styles.nextText}>{last ? p.cta : '다음'}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, paddingHorizontal: sp[5] },
  skip: { alignSelf: 'flex-end', padding: sp[2] },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  title: { fontSize: 30, fontWeight: '700', lineHeight: 40, letterSpacing: -0.5 },
  body: { fontSize: 15, lineHeight: 23 },
  dots: { flexDirection: 'row', gap: 6, justifyContent: 'center', marginBottom: sp[4] },
  dot: { height: 6, borderRadius: 999 },
  next: { paddingVertical: 15, borderRadius: radius.md, alignItems: 'center' },
  nextText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
