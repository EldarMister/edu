/**
 * Brings an element to the top of its own scroll container only.
 * scrollIntoView() also scrolls the page itself, which lifts the whole
 * app shell and leaves an empty strip under it.
 */
export function scrollToStart(element: HTMLElement | null) {
  if (!element) return;
  let scroller = element.parentElement;
  while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
  if (!scroller) return;
  const margin = Number.parseFloat(getComputedStyle(element).scrollMarginTop) || 0;
  scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - margin;
}
