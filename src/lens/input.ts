// Raw Even Hub events → gestures. CLICK is enum 0, which protobuf drops, so a text/list/sys event with
// no eventType is a tap.
import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import type { Gesture } from '../core/state';

export function toGesture(e: EvenHubEvent): Gesture | null {
  if (e.audioEvent || e.menuItemClickEvent) return null;
  const ev = e.textEvent ?? e.listEvent ?? e.sysEvent;
  if (!ev) return null;
  const raw = ev.eventType as unknown;
  const type = raw === undefined || raw === null ? OsEventTypeList.CLICK_EVENT : (OsEventTypeList.fromJson(raw) ?? (raw as OsEventTypeList));
  switch (type) {
    case OsEventTypeList.CLICK_EVENT:
      return 'tap';
    case OsEventTypeList.SCROLL_TOP_EVENT:
      return 'up';
    case OsEventTypeList.SCROLL_BOTTOM_EVENT:
      return 'down';
    case OsEventTypeList.DOUBLE_CLICK_EVENT:
      return 'double';
    case OsEventTypeList.LONG_PRESS_EVENT:
      return 'hold';
    case OsEventTypeList.LONG_PRESS_RELEASE_EVENT:
      return 'release';
    default:
      return null;
  }
}
