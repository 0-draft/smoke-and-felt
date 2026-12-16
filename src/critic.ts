/**
 * The regular who plays the chart and cannot stand to watch you leave it.
 *
 * He judges you by basic strategy (the chart in engine/strategy.ts), not by the
 * exact composition-dependent EV the ledger uses: he is a man with a chart, not
 * a computer. Each departure makes him angrier; playing the chart cools him
 * down. He speaks Mandarin, with an English gloss for the rest of the table.
 */

import type { Action } from "./engine/bjmath";

const ZH: Record<Action, string> = { hit: "要牌", stand: "停牌", double: "加倍", split: "分牌", surrender: "投降" };
const EN: Record<Action, string> = { hit: "hit", stand: "stand", double: "double", split: "split", surrender: "surrender" };

export interface Line {
  zh: string;
  en: string;
  /** How hard he hits the table: 0 is a word, 1 is a wave of the hand, 2 is a slam. */
  heat: 0 | 1 | 2;
}

export class Critic {
  /** 0 calm .. 4 furious. */
  anger = 0;
  /** You left the chart this round (he remembers it if he loses). */
  blame = false;

  /** He watched you play `action` where the chart says `book`. */
  judge(action: Action, book: Action, hand: { zh: string; en: string }, up: string): Line | null {
    if (action === book) {
      this.anger = Math.max(0, this.anger - 1);
      // He notices the plays people get wrong, done right.
      if (book === "surrender" || book === "split" || (book === "double" && Math.random() < 0.5)) {
        return { zh: "对，就是这样。", en: "Right. That's how.", heat: 0 };
      }
      return null;
    }
    this.anger = Math.min(4, this.anger + 1);
    this.blame = true;
    const specific = { zh: `${hand.zh}对${up}，应该${ZH[book]}！`, en: `${hand.en} against ${up} — you ${EN[book]}!` };
    switch (this.anger) {
      case 1:
        return { ...specific, heat: 1 };
      case 2:
        return { zh: `书上写着呢！${specific.zh}`, en: `It's in the book! ${specific.en}`, heat: 1 };
      case 3:
        return { zh: `哎呀！又乱打！${ZH[action]}？${ZH[book]}啊！`, en: `Aiya! Again! You ${EN[action]}? ${EN[book].replace(/^./, (c) => c.toUpperCase())}!`, heat: 2 };
      default:
        return pick([
          { zh: "你这样打，大家都输！", en: "Play like that and the whole table loses!", heat: 2 },
          { zh: "我不跟你玩了！……再来一把。", en: "I'm done playing with you! …One more hand.", heat: 2 },
          { zh: `${ZH[book]}！${ZH[book]}！${ZH[book]}！`, en: `${EN[book]}! ${EN[book]}! ${EN[book].toUpperCase()}!`, heat: 2 },
        ]);
    }
  }

  insurance(took: boolean): Line | null {
    if (!took) return null;
    this.anger = Math.min(4, this.anger + 1);
    return { zh: "保险？从来不买保险！", en: "Insurance? Never take insurance!", heat: 1 };
  }

  /** The round is over; `lost` if his own hand lost. */
  settle(lost: boolean): Line | null {
    const blamed = this.blame;
    this.blame = false;
    if (blamed && lost) return { zh: "都怪你！庄家的牌被你拿走了！", en: "That's on you! You took the dealer's card!", heat: 2 };
    return null;
  }
}

/** A hand as he says it: 一对8, 软17, 16. */
export function handZh(cards: readonly number[], total: number, soft: boolean): string {
  if (cards.length === 2 && cards[0] === cards[1]) return `一对${cards[0] === 1 ? "A" : cards[0]}`;
  return soft ? `软${total}` : String(total);
}

function pick<T>(xs: T[]): T {
  return xs[Math.floor(Math.random() * xs.length)];
}
