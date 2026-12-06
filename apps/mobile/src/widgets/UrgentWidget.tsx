import type { UrgentItem } from '@sigwan/core';
import type { HexColor } from 'react-native-android-widget';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import type { Theme } from '../theme';

/**
 * 3.5 「급한 3개」 위젯 (2×2) — 점수 상위 3개와 등급색. 무엇을 보여줄지는 core/urgentWidgetData가 정한다.
 * 누르면 그 할 일이 열린다.
 */

const c = (s: string) => s as HexColor;

export function UrgentWidget({ items, th }: { items: UrgentItem[]; th: Theme }) {
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        width: 'match_parent',
        height: 'match_parent',
        backgroundColor: c(th.panel),
        borderRadius: 16,
        paddingHorizontal: 10,
        paddingVertical: 10,
        flexDirection: 'column',
      }}
    >
      <TextWidget text="급한 3개" style={{ fontSize: 13, fontWeight: '700', color: c(th.text), marginBottom: 4 }} />
      {items.length === 0 ? (
        <FlexWidget style={{ flex: 1, width: 'match_parent', justifyContent: 'center', alignItems: 'center' }}>
          <TextWidget text="급한 일이 없어요" style={{ fontSize: 12, color: c(th.textFaint) }} />
        </FlexWidget>
      ) : (
        items.map((it) => (
          <FlexWidget
            key={it.id}
            clickAction="OPEN_URI"
            clickActionData={{ uri: `sigwan:///?task=${it.id}` }}
            style={{ width: 'match_parent', flex: 1, flexDirection: 'row', alignItems: 'center' }}
          >
            <FlexWidget style={{ width: 3, height: 26, borderRadius: 2, backgroundColor: c(it.color) }} />
            <FlexWidget style={{ flex: 1, paddingLeft: 6, flexDirection: 'column' }}>
              <TextWidget
                text={it.title}
                maxLines={1}
                truncate="END"
                style={{ width: 'match_parent', fontSize: 12, color: c(th.text) }}
              />
              <TextWidget
                text={it.due ? `${it.grade} · ${it.due}` : it.grade}
                style={{ fontSize: 10, color: c(it.due === '지남' ? th.nowLine : it.color) }}
              />
            </FlexWidget>
          </FlexWidget>
        ))
      )}
    </FlexWidget>
  );
}
