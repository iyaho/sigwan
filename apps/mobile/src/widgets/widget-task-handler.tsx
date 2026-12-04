import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { TOGGLE } from './TodayWidget';
import { toggleFromWidget, WIDGETS } from './today';


export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  // 이름이 app.json과 어긋나면 위젯이 빈 채로 뜨고 에러도 안 난다 — 그래서 여기서 경고를 남긴다
  const render = WIDGETS[props.widgetInfo.widgetName as keyof typeof WIDGETS];

  if (!render) {
    console.warn(`[widget] 등록되지 않은 위젯 이름: ${props.widgetInfo.widgetName}`);
    return;
  }

  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED':
      props.renderWidget(await render(props.widgetInfo));
      break;

    case 'WIDGET_CLICK': {
      // OPEN_APP·OPEN_URI는 네이티브가 처리하고 여기로 오지 않는다
      const id = props.clickActionData?.id;
      if (props.clickAction === TOGGLE && typeof id === 'string') await toggleFromWidget(id);
      props.renderWidget(await render(props.widgetInfo));
      break;
    }

    default:
      break;
  }
}
