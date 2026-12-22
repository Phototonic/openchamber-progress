import type { FakePage } from './fake-page.ts';

/** Settles a read the service answered with "busy": drains the first response, moves the page's clock
 * past the short retry only (never to an 8 s or 3 s list refresh), then drains the result. */
export const storeBusyClock = (page: FakePage, settle: () => Promise<void>) => async () => {
  await settle();
  page.advance(100);
  await settle();
};
