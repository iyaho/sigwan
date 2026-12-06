import type { UpNextItem } from '@sigwan/core';
import type { HexColor } from 'react-native-android-widget';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import type { Theme } from '../theme';

/**
 * 3.5 「다음 일정」 위젯 (4×2) — 지금부터 6시간 안의 블록. 무엇을 보여줄지는 core/upNextWidgetData가 정한다.
 * 할 일 블록을 누르면 그 할 일이, 순수 일정을 누르면 타임라인이 열린다.
 */

const c = (s: string) => s as HexColor;

export const UPNEXT_ROW_H = 30;
export const UPNEXT_CHROME_H = 52;

export function UpNextWidget({ items, rows, th }: { items: UpNextItem[]; rows: number; th: Theme }) {
  const shown = items.slice(0, rows);
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'sigwan:///timeline' }}
      style={{
        width: 'match_parent',
        height: 'match_parent',
        backgroundColor: c(th.panel),
        borderRadius: 16,
        paddingHorizontal: 12,
        paddingVertical: 10,
        flexDirection: 'column',
      }}
    >
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
        <TextWidget text="다음 일정" style={{ fontSize: 15, fontWeight: '700', color: c(th.text) }} />
        <TextWidget text="  지금부터 6시간" style={{ fontSize: 11, color: c(th.textFaint) }} />
      </FlexWidget>

      {shown.length === 0 ? (
        <FlexWidget style={{ flex: 1, width: 'match_parent', justifyContent: 'center', alignItems: 'center' }}>
          <TextWidget text="잡힌 일정이 없어요" style={{ fontSize: 13, color: c(th.textFaint) }} />
        </FlexWidget>
      ) : (
        shown.map((it) => (
          <FlexWidget
            key={it.id}
            clickAction="OPEN_URI"
            clickActionData={{ uri: it.taskId ? `sigwan:///?task=${it.taskId}` : 'sigwan:///timeline' }}
            style={{ width: 'match_parent', height: UPNEXT_ROW_H, flexDirection: 'row', alignItems: 'center' }}
          >
            {/* 왼쪽 막대 = 등급색. 순수 일정은 테두리색 */}
            <FlexWidget style={{ width: 3, height: 18, borderRadius: 2, backgroundColor: c(it.color ?? th.borderStrong) }} />
            <FlexWidget style={{ width: 62, paddingLeft: 8 }}>
              <TextWidget
                text={it.when}
                style={{ fontSize: 12, fontWeight: '600', color: c(it.running ? (it.color ?? th.accent) : th.textDim) }}
              />
            </FlexWidget>
            <FlexWidget style={{ flex: 1 }}>
              <TextWidget
                text={it.title}
                maxLines={1}
                truncate="END"
                style={{ width: 'match_parent', fontSize: 13, color: c(th.text) }}
              />
            </FlexWidget>
            <TextWidget text={`  ${it.dur}`} style={{ fontSize: 11, color: c(th.textFaint) }} />
          </FlexWidget>
        ))
      )}
    </FlexWidget>
  );
}
