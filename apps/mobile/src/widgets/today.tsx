import { TODAY_WIDGET_LIMIT, todayWidgetData, upNextWidgetData, urgentWidgetData } from '@sigwan/core';
import { AppState, Platform } from 'react-native';
import type { WidgetInfo, WidgetRepresentation } from 'react-native-android-widget';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { useStore } from '../store';
import { dark, light } from '../theme';
import { CHROME_H, ROW_H, TodayWidget, TodayWidgetError } from './TodayWidget';
import { UPNEXT_CHROME_H, UPNEXT_ROW_H, UpNextWidget } from './UpNextWidget';
import { UrgentWidget } from './UrgentWidget';

/** app.json plugins.react-native-android-widget.widgets[].name과 같아야 한다 */
export const TODAY = 'Today';
export const UPNEXT = 'UpNext';
export const URGENT = 'Urgent';

/**
 * 위젯은 앱과 **같은 JS 런타임의 같은 store**를 본다.
 *
 * 안드로이드는 headless task를 앱 프로세스의 React 인스턴스에서 돌린다. 앱이 떠 있으면 이미 로드된
 * store를 그대로 쓰고, 안 떠 있으면 여기서 load()가 처음 불린다 — 앱 화면이 쓰는 그 경로 그대로.
 * 위젯 전용 SQL을 따로 두지 않는 이유: 두 벌이면 언젠가 다른 답을 낸다 (3.5).
 */
async function ensureLoaded(): Promise<boolean> {
  if (!useStore.getState().ready) await useStore.getState().load();
  return useStore.getState().ready;
}

/** 위젯 높이에 들어가는 줄 수. 크기를 줄이면 줄도 준다 (resizeMode) */
function rowsFor(info: WidgetInfo) {
  return Math.max(1, Math.min(TODAY_WIDGET_LIMIT, Math.floor((info.height - CHROME_H) / ROW_H)));
}

export async function renderToday(info: WidgetInfo): Promise<WidgetRepresentation> {
  if (!(await ensureLoaded())) {
    return { light: <TodayWidgetError th={light} />, dark: <TodayWidgetError th={dark} /> };
  }
  const data = todayWidgetData(useStore.getState().tasks, new Date());
  const rows = rowsFor(info);
  return {
    light: <TodayWidget data={data} rows={rows} th={light} />,
    dark: <TodayWidget data={data} rows={rows} th={dark} />,
  };
}

export async function renderUpNext(info: WidgetInfo): Promise<WidgetRepresentation> {
  if (!(await ensureLoaded())) {
    return { light: <TodayWidgetError th={light} />, dark: <TodayWidgetError th={dark} /> };
  }
  const { blocks, tasks } = useStore.getState();
  const items = upNextWidgetData(blocks, tasks, new Date());
  const rows = Math.max(1, Math.floor((info.height - UPNEXT_CHROME_H) / UPNEXT_ROW_H));
  return {
    light: <UpNextWidget items={items} rows={rows} th={light} />,
    dark: <UpNextWidget items={items} rows={rows} th={dark} />,
  };
}

export async function renderUrgent(): Promise<WidgetRepresentation> {
  if (!(await ensureLoaded())) {
    return { light: <TodayWidgetError th={light} />, dark: <TodayWidgetError th={dark} /> };
  }
  const items = urgentWidgetData(useStore.getState().tasks, new Date());
  return { light: <UrgentWidget items={items} th={light} />, dark: <UrgentWidget items={items} th={dark} /> };
}

/** 위젯 이름 → 그리는 함수. 이름은 app.json plugins.react-native-android-widget.widgets[].name과 같아야 한다 */
export const WIDGETS = {
  [TODAY]: renderToday,
  [UPNEXT]: renderUpNext,
  [URGENT]: renderUrgent,
} as const;

/** 깔려 있는 위젯을 전부 다시 그린다. 홈 화면에 없는 위젯은 라이브러리가 건너뛴다 */
function refreshAll() {
  for (const [widgetName, renderWidget] of Object.entries(WIDGETS)) {
    requestWidgetUpdate({ widgetName, renderWidget }).catch((e: unknown) => {
      console.warn('[widget] 갱신 실패', widgetName, e);
    });
  }
}

/** 위젯에서 체크박스를 눌렀다. 앱에서 누른 것과 같은 액션 — 하위작업이면 부모 진행률도 같이 바뀐다 */
export async function toggleFromWidget(taskId: string) {
  if (!(await ensureLoaded())) return;
  await useStore.getState().toggleDone(taskId);
}

/**
 * 3.5 갱신 경로 중 「데이터 변경 시 push」. 앱에서 할 일·블록이 바뀌면 홈 화면 위젯 셋을 다시 그린다.
 * 앱이 앞으로 나올 때도 다시 그린다 — 자정이 지나 날짜가 바뀐 것도 이때 반영된다.
 * 나머지 — 주기 갱신은 app.json의 updatePeriodMillis(안드로이드 하한 30분). 정확한 자정 알람은 아직 없다
 * (네이티브 알람이 필요하다). 그래서 자정 뒤 최대 30분은 어제 목록이 보일 수 있다.
 *
 * 연달아 바뀌면(하위작업 체크 → 부모 진행률) 한 번만 그리도록 잠깐 모은다.
 */
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

export function startWidgetPush() {
  if (Platform.OS !== 'android' || started) return;
  started = true;
  useStore.subscribe((s, prev) => {
    if (!s.ready || (s.tasks === prev.tasks && s.blocks === prev.blocks)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      refreshAll();
    }, 300);
  });
  AppState.addEventListener('change', (st) => {
    if (st === 'active') refreshAll();
  });
}
