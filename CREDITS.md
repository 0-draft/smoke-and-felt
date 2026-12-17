# Credits

## People

Every person at the table is a [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) avatar, and every way they move is a Rocketbox animation. Rocketbox is MIT licensed, Copyright (c) 2020 Microsoft; the licence is in [public/people/LICENSE-Rocketbox.md](public/people/LICENSE-Rocketbox.md) and is served next to the models.

`scripts/fetch-people.mjs` downloads the FBX files listed in [people.json](people.json) from that repository, converts them in Blender (`scripts/rocketbox.py`), scales the textures to 1024 px WebP and compresses the meshes with meshopt. Nothing else is changed in the avatars. The hats, cigars, ties, stars and glasses are made in `src/scene/characters.ts`.

| Avatar | Plays |
| --- | --- |
| Female_Adult_11 | Miss Ruby, the saloon's dealer |
| Business_Female_01 | Vera, the speakeasy's dealer |
| Business_Female_04 | Ji-woo, Haneul City's dealer |
| Business_Male_01 | the Riverboat Gambler, the Don |
| Business_Male_02 | the Torpedo, Uncle Zhang |
| Business_Male_03 | the High Roller, Dutch |
| Business_Male_04 | Doc Halloway, the Professor |
| Business_Male_05 | Silas Crane, Sal |
| Business_Male_06 | the Whale |
| Male_Adult_01 | the Tourist |
| Male_Adult_02 | Two-Bit Pete |
| Male_Adult_03 | the Sheriff |
| Male_Adult_05 | the Outlaw, Viktor |
| Male_Adult_06 | Kid Delaney |
| Male_Adult_07 | the Bootlegger |
| Male_Adult_09 | Kenji |
| Male_Adult_13 | Lucky Louie |
| Male_Adult_16 | Brad |

## Props

The revolver on the saloon's bar is [Revolver](https://poly.pizza/m/9C26wSpMS0) by Quaternius, CC0, fetched by `scripts/fetch-assets.mjs`.

Cards, chips, the felt print, the rooms, the textures and the sound are drawn or synthesized in code.

## Code and ideas

- The blackjack math is a port of the calculator in [0-draft/readme-casino](https://github.com/0-draft/readme-casino).
- The arc a card flies on, lifting off the shoe and settling with a small overshoot, follows [ronpicard/blackjack-royale](https://github.com/ronpicard/blackjack-royale) (MIT).
- [ch-bas/rocketbox-threejs](https://github.com/ch-bas/rocketbox-threejs) showed that Rocketbox converts cleanly for three.js.
