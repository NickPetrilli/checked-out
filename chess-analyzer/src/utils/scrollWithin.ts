/**
 * Scrolls `list` just enough to show `item`. Unlike scrollIntoView, this never
 * scrolls the page itself, which matters on phones where the page scrolls.
 */
export function scrollWithin(list: HTMLElement | null, item: HTMLElement | null): void {
  if (!list || !item) return;
  const l = list.getBoundingClientRect();
  const i = item.getBoundingClientRect();
  if (i.top < l.top)            list.scrollTop -= l.top - i.top;
  else if (i.bottom > l.bottom) list.scrollTop += i.bottom - l.bottom;
}
