/**
 * The three rooms and the people in them. Everything that differs between the
 * saloon, the speakeasy and the resort casino is data here; the scene code
 * reads it.
 */

export type HatKind = "cowboy" | "gambler" | "fedora" | "bowler" | "newsboy" | "visor" | "cap" | "none";
export type Extra = "bandana" | "star" | "cigar" | "stringtie" | "pocketsquare" | "moustache" | "shades" | "none";

export interface Costume {
  id: string;
  name: string;
  blurb: string;
  /** Which body: the plain man or the man in a suit (same rig, both sit). */
  body: "player-man" | "player-suit";
  /** Material name in the glb -> colour. */
  colors: Record<string, string>;
  hat: HatKind;
  hatColor: string;
  bandColor: string;
  extras: Extra[];
  extraColor?: string;
}

export interface Regular extends Omit<Costume, "id" | "blurb"> {
  style: "book" | "hunch" | "counter" | "reckless";
  /** Seat at the table: 0, 1, 3 or 4 (you are in 2). */
  seat: number;
  quips: { win: string[]; lose: string[]; bj: string[] };
  /** Plays the chart and cannot stand to watch you leave it (see critic.ts). */
  critic?: boolean;
}

export interface Theme {
  id: "saloon" | "speakeasy" | "city";
  name: string;
  tagline: string;
  year: string;
  // Cloth and print.
  felt: string;
  feltPrint: string;
  feltTitle: string;
  emblem: string;
  printFont: string;
  cardBack: string;
  cardBackLine: string;
  rail: string;
  wood: string;
  // Room.
  floor: [string, string];
  floorKind: "planks" | "carpet";
  wall: "planks" | "brick" | "wallpaper";
  wallColors: [string, string];
  ambient: string;
  ambientIntensity: number;
  lamp: string;
  lampIntensity: number;
  fog: string;
  fogDensity: number;
  exposure: number;
  // People.
  dealer: {
    body: "dealer-woman";
    colors: Record<string, string>;
    hat: HatKind;
    hatColor: string;
    bandColor: string;
    extras: Extra[];
    name: string;
  };
  costumes: Costume[];
  /** The four other people at the table. */
  regulars: Regular[];
  // Words.
  lines: {
    welcome: string;
    win: string[];
    lose: string[];
    push: string[];
    blackjack: string[];
    bust: string[];
    shuffle: string;
    broke: string;
  };
}

export const SALOON: Theme = {
  id: "saloon",
  name: "The Lucky Spur Saloon",
  tagline: "Dust on the boots, whiskey on the bar, a six-deck shoe on the felt.",
  year: "1881",
  felt: "#1f5a3c",
  feltPrint: "#e9dcb8",
  feltTitle: "BLACKJACK PAYS 3 TO 2",
  emblem: "✦ LUCKY SPUR ✦",
  printFont: "'Rockwell','Clarendon','Georgia',serif",
  cardBack: "#8b1f2f",
  cardBackLine: "#6d1724",
  rail: "#4a2a17",
  wood: "#6b3f1f",
  floor: ["#7a5230", "#3b2614"],
  floorKind: "planks",
  wall: "planks",
  wallColors: ["#8a5a32", "#3a2412"],
  ambient: "#ffcf9a",
  ambientIntensity: 0.35,
  lamp: "#ffb35c",
  lampIntensity: 11,
  fog: "#2a1a0e",
  fogDensity: 0.06,
  exposure: 1.05,
  dealer: {
    body: "dealer-woman",
    colors: { LimeGreen: "#6a1626", Red: "#9a3a1e", Gold: "#c9a646", Brown: "#2a1a12" },
    hat: "none",
    hatColor: "#000000",
    bandColor: "#000000",
    extras: [],
    name: "Miss Ruby",
  },
  costumes: [
    {
      id: "outlaw",
      name: "Outlaw",
      blurb: "Black hat, red bandana, a price on your head.",
      body: "player-man",
      colors: { Shirt: "#2a2a2e", Pants: "#3b3a46", Hair: "#2b1b10", Socks: "#2a1c12" },
      hat: "cowboy",
      hatColor: "#1d1b1a",
      bandColor: "#6b5a44",
      extras: ["bandana"],
      extraColor: "#a31d1d",
    },
    {
      id: "sheriff",
      name: "Sheriff",
      blurb: "Tin star, tan hat. The law plays too.",
      body: "player-man",
      colors: { Shirt: "#a8794a", Pants: "#4b3a2a", Hair: "#6b4a2b", Socks: "#2a1c12" },
      hat: "cowboy",
      hatColor: "#b08a5a",
      bandColor: "#3a2412",
      extras: ["star", "moustache"],
      extraColor: "#d8c27a",
    },
    {
      id: "gambler",
      name: "Riverboat Gambler",
      blurb: "Flat brim, string tie, cards up the sleeve (not here).",
      body: "player-suit",
      colors: { Shirt: "#1b1b1f", Pants: "#1b1b1f", Hair: "#121212", Details: "#e9e1cf", TieTexture: "#111111" },
      hat: "gambler",
      hatColor: "#141414",
      bandColor: "#7a1d1d",
      extras: ["stringtie"],
      extraColor: "#111111",
    },
  ],
  regulars: [
    {
      seat: 0,
      name: "Doc Halloway",
      style: "book",
      body: "player-suit",
      colors: { Shirt: "#3b2f2a", Pants: "#2b2522", Hair: "#9a9a9a", Details: "#e9e1cf", TieTexture: "#2b1b10" },
      hat: "bowler",
      hatColor: "#2a2420",
      bandColor: "#151210",
      extras: ["moustache"],
      quips: { win: ["As the book says."], lose: ["The book is right on average."], bj: ["Hm. Natural."] },
    },
    {
      seat: 1,
      name: "Kid Delaney",
      style: "reckless",
      body: "player-man",
      colors: { Shirt: "#7a2a1a", Pants: "#3a4a6a", Hair: "#c9a04a", Socks: "#2a1c12" },
      hat: "cowboy",
      hatColor: "#c4a27a",
      bandColor: "#5a3a22",
      extras: ["bandana"],
      extraColor: "#2a4a8a",
      quips: { win: ["Yeehaw!", "Told ya!"], lose: ["Aw, shucks.", "Double next time."], bj: ["BLACKJACK, boys!"] },
    },
    {
      seat: 3,
      name: "Two-Bit Pete",
      style: "hunch",
      body: "player-man",
      colors: { Shirt: "#5a6a3a", Pants: "#4a3a2a", Hair: "#3a2a1a", Socks: "#2a1c12" },
      hat: "gambler",
      hatColor: "#4a3a2a",
      bandColor: "#2a1a10",
      extras: [],
      quips: { win: ["Felt it in my bones."], lose: ["Shoulda stood. Did stand."], bj: ["Lucky Pete!"] },
    },
    {
      seat: 4,
      name: "Silas Crane",
      style: "counter",
      body: "player-suit",
      colors: { Shirt: "#1d2630", Pants: "#1d2630", Hair: "#2a2a2a", Details: "#d9d4c7", TieTexture: "#6d1022" },
      hat: "cowboy",
      hatColor: "#202020",
      bandColor: "#8a7a5a",
      extras: ["stringtie"],
      quips: { win: ["Mm."], lose: ["Mm."], bj: ["Mm-hm."] },
    },
  ],
  lines: {
    welcome: "Pull up a chair, stranger. Six decks, and I stand on all seventeens.",
    win: ["Well, I'll be.", "Pays even.", "Fortune favors the bold, partner."],
    lose: ["House takes it.", "Tough draw, friend.", "That's the frontier."],
    push: ["A standoff. Bet stays.", "Nobody draws first. Push."],
    blackjack: ["Blackjack! Three to two.", "Twenty-one, clean as a whistle."],
    bust: ["Over the line.", "Too many cards, cowboy."],
    shuffle: "Cut card's out. Shufflin' up a fresh shoe.",
    broke: "You're tapped out. The house stakes you another thousand — don't tell the boss.",
  },
};

export const SPEAKEASY: Theme = {
  id: "speakeasy",
  name: "The Velvet Ledger",
  tagline: "Knock twice. Jazz through the wall, bathtub gin, and a dealer who never smiles.",
  year: "1927",
  felt: "#5a1621",
  feltPrint: "#e7c873",
  feltTitle: "BLACKJACK PAYS 3 TO 2",
  emblem: "◆ MEMBERS ONLY ◆",
  printFont: "'Futura','Avenir Next','Gill Sans',sans-serif",
  cardBack: "#1f2a44",
  cardBackLine: "#c9a646",
  rail: "#1a1110",
  wood: "#2b1a14",
  floor: ["#2a1f1b", "#120c0a"],
  floorKind: "planks",
  wall: "brick",
  wallColors: ["#5e2b22", "#2a1a16"],
  ambient: "#9fb4ff",
  ambientIntensity: 0.18,
  lamp: "#ffd9a0",
  lampIntensity: 8,
  fog: "#0d0a0c",
  fogDensity: 0.09,
  exposure: 1.0,
  dealer: {
    body: "dealer-woman",
    colors: { LimeGreen: "#111114", Red: "#1a1412", Gold: "#c9a646", Brown: "#0b0b0c" },
    hat: "none",
    hatColor: "#000000",
    bandColor: "#000000",
    extras: [],
    name: "Vera",
  },
  costumes: [
    {
      id: "don",
      name: "The Don",
      blurb: "Charcoal three-piece, white band on a black fedora, and a cigar.",
      body: "player-suit",
      colors: { Shirt: "#2b2b30", Pants: "#2b2b30", Hair: "#1a1714", Details: "#f2efe8", TieTexture: "#6d1022" },
      hat: "fedora",
      hatColor: "#141416",
      bandColor: "#e9e4d6",
      extras: ["cigar", "pocketsquare"],
      extraColor: "#e9e4d6",
    },
    {
      id: "bootlegger",
      name: "Bootlegger",
      blurb: "Tweed, a newsboy cap, and a truck full of something.",
      body: "player-man",
      colors: { Shirt: "#6b5a44", Pants: "#3e3428", Hair: "#5a3a22", Socks: "#2a2420" },
      hat: "newsboy",
      hatColor: "#5c5144",
      bandColor: "#3a3128",
      extras: ["moustache"],
      extraColor: "#3a2418",
    },
    {
      id: "torpedo",
      name: "Torpedo",
      blurb: "Navy pinstripe, grey fedora. Here on business.",
      body: "player-suit",
      colors: { Shirt: "#1e2740", Pants: "#1e2740", Hair: "#0f0f10", Details: "#d9d4c7", TieTexture: "#151515" },
      hat: "fedora",
      hatColor: "#6a6a70",
      bandColor: "#151515",
      extras: ["pocketsquare"],
      extraColor: "#b8202e",
    },
  ],
  regulars: [
    {
      seat: 0,
      name: "The Professor",
      style: "counter",
      body: "player-suit",
      colors: { Shirt: "#3a3428", Pants: "#3a3428", Hair: "#b8b8b8", Details: "#e9e4d6", TieTexture: "#1d3a5a" },
      hat: "bowler",
      hatColor: "#1a1a1a",
      bandColor: "#0d0d0d",
      extras: ["moustache"],
      quips: { win: ["Expected."], lose: ["Variance, gentlemen."], bj: ["Three to two. Thank you."] },
    },
    {
      seat: 1,
      name: "Lucky Louie",
      style: "hunch",
      body: "player-man",
      colors: { Shirt: "#d9cfb8", Pants: "#3a3a40", Hair: "#2a1a10", Socks: "#1a1a1a" },
      hat: "newsboy",
      hatColor: "#4a4a52",
      bandColor: "#2a2a30",
      extras: [],
      quips: { win: ["What'd I say? Lucky."], lose: ["Next one's mine."], bj: ["Lucky Louie, baby!"] },
    },
    {
      seat: 3,
      name: "Dutch",
      style: "reckless",
      body: "player-suit",
      colors: { Shirt: "#5a1a22", Pants: "#2a2a2e", Hair: "#c9a04a", Details: "#f2efe8", TieTexture: "#e9c873" },
      hat: "fedora",
      hatColor: "#e9e4d6",
      bandColor: "#151515",
      extras: ["cigar", "pocketsquare"],
      extraColor: "#e9c873",
      quips: { win: ["Ha! Pay the man."], lose: ["Put it on my tab."], bj: ["Now THAT'S a hand."] },
    },
    {
      seat: 4,
      name: "Sal",
      style: "book",
      body: "player-man",
      colors: { Shirt: "#2a2e3a", Pants: "#1a1a20", Hair: "#141210", Socks: "#141414" },
      hat: "fedora",
      hatColor: "#2a2a30",
      bandColor: "#6d1022",
      extras: [],
      quips: { win: ["Good."], lose: ["Fine."], bj: ["Nice."] },
    },
  ],
  lines: {
    welcome: "Password's good, sugar. Sit. Six decks, and nobody counts at my table — out loud.",
    win: ["The house pays its debts.", "Nice hand. Don't get used to it.", "Pays even."],
    lose: ["Business is business.", "The house thanks you.", "Too bad, pal."],
    push: ["Even. Nobody walks away mad.", "Push. Leave it or take it."],
    blackjack: ["Blackjack. Three to two, as promised.", "Look at that. Natural."],
    bust: ["Over. Shoulda stood.", "Twenty-two's an unlucky number, see."],
    shuffle: "Shoe's done. New one coming — six decks, fresh wrap.",
    broke: "You're tapped. The family extends you credit. A thousand. We'll talk later.",
  },
};

/**
 * A resort casino by an airport, of the kind built for visitors from abroad:
 * crystal over the tables, carpet that hides everything, a dealer in
 * navy. The name and everything in it are made up.
 */
export const CITY: Theme = {
  id: "city",
  name: "Haneul City",
  tagline: "An airport resort casino: chandeliers, a dealer who smiles, and an uncle who knows the chart by heart.",
  year: "today",
  felt: "#123a5e",
  feltPrint: "#e8cf86",
  feltTitle: "BLACKJACK PAYS 3 TO 2",
  emblem: "✧ HANEUL CITY ✧",
  printFont: "'Avenir Next','Helvetica Neue','Gill Sans',sans-serif",
  cardBack: "#8c1426",
  cardBackLine: "#e2c46e",
  rail: "#15100e",
  wood: "#2a1c16",
  floor: ["#5a1420", "#c9a24a"],
  floorKind: "carpet",
  wall: "wallpaper",
  wallColors: ["#18202e", "#2a3346"],
  ambient: "#ffe8c8",
  ambientIntensity: 0.6,
  lamp: "#fff0d8",
  lampIntensity: 7,
  fog: "#140f12",
  fogDensity: 0.035,
  exposure: 1.0,
  dealer: {
    body: "dealer-woman",
    colors: { LimeGreen: "#151a2a", Red: "#2a1a12", Gold: "#e2c46e", Brown: "#111114" },
    hat: "none",
    hatColor: "#000000",
    bandColor: "#000000",
    extras: [],
    name: "Ji-woo",
  },
  costumes: [
    {
      id: "highroller",
      name: "High Roller",
      blurb: "Black suit, gold square, dark glasses indoors.",
      body: "player-suit",
      colors: { Shirt: "#141418", Pants: "#141418", Hair: "#121212", Details: "#f1efe9", TieTexture: "#141418" },
      hat: "none",
      hatColor: "#000000",
      bandColor: "#000000",
      extras: ["shades", "pocketsquare"],
      extraColor: "#d8b24a",
    },
    {
      id: "tourist",
      name: "Tourist",
      blurb: "Straight off the plane: ball cap, polo, boarding pass in a pocket.",
      body: "player-man",
      colors: { Shirt: "#2f7a8c", Pants: "#c9b99a", Hair: "#2a1a10", Socks: "#f1efe9" },
      hat: "cap",
      hatColor: "#f1efe9",
      bandColor: "#1d3a5a",
      extras: [],
    },
    {
      id: "whale",
      name: "Whale",
      blurb: "White suit, white hat, a marker at the cage with your name on it.",
      body: "player-suit",
      colors: { Shirt: "#ece8de", Pants: "#ece8de", Hair: "#141210", Details: "#1c1c1c", TieTexture: "#8c1426" },
      hat: "fedora",
      hatColor: "#ece8de",
      bandColor: "#141414",
      extras: ["shades", "pocketsquare"],
      extraColor: "#8c1426",
    },
  ],
  regulars: [
    {
      seat: 0,
      name: "Kenji",
      style: "counter",
      body: "player-suit",
      colors: { Shirt: "#1d2a3e", Pants: "#1d2a3e", Hair: "#141414", Details: "#e9e4d6", TieTexture: "#3a4f7a" },
      hat: "none",
      hatColor: "#000000",
      bandColor: "#000000",
      extras: ["shades"],
      extraColor: "#111111",
      quips: { win: ["Good shoe."], lose: ["Hm."], bj: ["Yes."] },
    },
    {
      seat: 1,
      name: "Brad",
      style: "reckless",
      body: "player-man",
      colors: { Shirt: "#c23a2a", Pants: "#3a4a6a", Hair: "#c9a04a", Socks: "#f1efe9" },
      hat: "cap",
      hatColor: "#1d3a5a",
      bandColor: "#c23a2a",
      extras: [],
      quips: { win: ["Let's GO!", "Run it back!"], lose: ["Double next time.", "That's fine, that's fine."], bj: ["BLACKJACK, baby!"] },
    },
    {
      seat: 3,
      name: "Uncle Zhang",
      style: "book",
      critic: true,
      body: "player-suit",
      colors: { Shirt: "#4a4a50", Pants: "#3a3a40", Hair: "#2a2a2a", Details: "#e9e4d6", TieTexture: "#8c1426" },
      hat: "none",
      hatColor: "#000000",
      bandColor: "#000000",
      extras: [],
      quips: {
        win: ["「按书打，就赢。」 Play the book, you win."],
        lose: ["「没办法。」 Nothing to be done."],
        bj: ["「好！」 Good!"],
      },
    },
    {
      seat: 4,
      name: "Viktor",
      style: "hunch",
      body: "player-man",
      colors: { Shirt: "#2a2a2e", Pants: "#1a1a20", Hair: "#8a8a8a", Socks: "#141414" },
      hat: "newsboy",
      hatColor: "#3a3a40",
      bandColor: "#2a2a30",
      extras: ["moustache"],
      extraColor: "#6a6a6a",
      quips: { win: ["I feel this card."], lose: ["Next shoe."], bj: ["Ha!"] },
    },
  ],
  lines: {
    welcome: "Welcome! Six decks, dealer stands on all seventeens. Good luck~",
    win: ["Winner. Paying even.", "Congratulations.", "Nice hand."],
    lose: ["Dealer wins.", "Sorry.", "Next one."],
    push: ["Push. Your bet stays.", "Tie hand."],
    blackjack: ["Blackjack. Three to two.", "Blackjack! Congratulations."],
    bust: ["Too many.", "Over twenty-one."],
    shuffle: "Last hand was the cut. Fresh shoe, six decks.",
    broke: "The cage extends you a marker: another thousand. Play well.",
  },
};

export const THEMES = { saloon: SALOON, speakeasy: SPEAKEASY, city: CITY };
