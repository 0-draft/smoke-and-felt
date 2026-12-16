/// <reference lib="webworker" />
/**
 * Prices a decision off the main thread: the worst case (a pair of twos against
 * a two, resplits and all) takes about a second, which would stall the deal.
 */

import { type Allowed, type Rules, actionEvs } from "./bjmath";

export interface PriceRequest {
  id: number;
  comp: number[];
  cards: number[];
  up: number;
  rules: Rules;
  allowed: Allowed;
}

self.onmessage = (e: MessageEvent<PriceRequest>) => {
  const { id, comp, cards, up, rules, allowed } = e.data;
  const evs = actionEvs(comp, cards, up, rules, allowed);
  (self as unknown as Worker).postMessage({ id, evs });
};
