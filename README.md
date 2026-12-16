# Smoke & Felt

Blackjack at a 3D table in a frontier saloon, a 1927 speakeasy or a resort casino. You pick a costume, sit in the middle seat between four regulars, bet real chip stacks and signal your plays by hand, and a ledger prices every decision from the cards left in the shoe.

It grew out of [readme-casino](https://github.com/0-draft/readme-casino), the blackjack table that runs in a GitHub profile README. The math is that table's calculator, ported to TypeScript and checked against it.

## Play

```sh
npm ci
npm run dev
```

Then open the address Vite prints. `npm run build` writes a static site to `dist/`; the Pages workflow publishes it on every push to `main`.

Click a stack in your rack to bet it, or drag a chip into the circle. Keys: `1`–`5` chips, `Space` deal, `H` hit, `S` stand, `D` double, `P` split, `R` surrender, `Y`/`N` insurance, `V` camera, `O` odds, `L` ledger, `T` discard tray, `M` sound, `Esc` leave.

## The table

- Six decks, dealer stands on soft 17, blackjack pays 3:2, double after split, up to four hands, no resplit of aces, late surrender, cut card at 75%.
- Every decision is priced exactly for the cards still in the shoe (composition-dependent EV, the hole card never peeked), in a worker while you look at your cards. The ledger shows what each option was worth and charges you the difference when you leave the best play.
- The other four seats are characters, each with a habit: one plays the chart, one counts and spreads his bet, one plays hunches, one splits everything. Their cards come out of the same shoe as yours.
- In Haneul City, Uncle Zhang plays basic strategy and tells you, in Mandarin, every time you don't.

## Rooms

| Room | Year | Dealer |
| --- | --- | --- |
| The Lucky Spur Saloon | 1881 | Miss Ruby |
| The Velvet Ledger | 1927 | Vera |
| Haneul City | today | Ji-woo |

Haneul City and everything in it is made up.

## Code

| Path | What |
| --- | --- |
| `src/engine/bjmath.ts` | The calculator: dealer distributions, exact EVs, split approximation, Hi-Lo count |
| `src/engine/game.ts` | The table: seats, deal order, insurance, splits, settlement, the cost of each mistake |
| `src/engine/strategy.ts` | The basic strategy chart and the regulars' habits |
| `src/scene/` | Table, cards, chips, people, rooms, hand signals |
| `src/critic.ts` | Uncle Zhang |
| `scripts/fetch-assets.mjs` | Downloads and compresses the models listed in `assets.json` |

`npm test` runs the engine against the readme-casino numbers in `tests/data/`.

## Credits

Models and borrowed techniques are listed in [CREDITS.md](CREDITS.md). Play money only; nothing leaves your browser.

## License

[MIT](LICENSE)
