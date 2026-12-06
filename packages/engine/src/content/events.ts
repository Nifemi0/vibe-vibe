export interface EventDef {
  id: string;
  name: string;
  text: string;
  options: { label: string; text: string }[];
  /** Only shown in Market Event rooms. */
  market?: boolean;
}

const list: EventDef[] = [
  {
    id: "hot_tip",
    name: "Hot Tip",
    text: "A stranger in a hoodie leans over: \"I know something you don't.\"",
    options: [
      { label: "Pay 30 Cash", text: "Gain a random rare card." },
      { label: "Walk away", text: "Nothing happens." },
    ],
  },
  {
    id: "margin_desk",
    name: "The Margin Desk",
    text: "A desk clerk offers to sharpen your strategy, for a price paid in blood.",
    options: [
      { label: "Lose 8 Capital", text: "Upgrade a random card." },
      { label: "Leave", text: "Nothing happens." },
    ],
  },
  {
    id: "airdrop",
    name: "Surprise Airdrop",
    text: "Tokens rain from the ceiling.",
    options: [
      { label: "Claim it", text: "Gain 40 Cash." },
      { label: "Farm it", text: "Gain 15 Cash and a random common card." },
    ],
  },
  {
    id: "rug_check",
    name: "Unaudited Contract",
    text: "A shiny new protocol promises 4,000% APY.",
    options: [
      { label: "Ape in", text: "50%: gain a relic. 50%: lose 12 Capital." },
      { label: "Leave", text: "Nothing happens." },
    ],
  },
  {
    id: "market_move",
    name: "Market Event",
    text: "Today's biggest mover is ripping through the floor.",
    market: true,
    options: [
      { label: "Ride it", text: "Start each of your next 3 fights with a free Long 10." },
      { label: "Fade it", text: "Gain 80 Cash. The Whale gets a Big Short card and 50 Cash instead." },
    ],
  },
];

export const EVENTS: Readonly<Record<string, EventDef>> = Object.freeze(
  Object.fromEntries(list.map((e) => [e.id, e])),
);

export const REGULAR_EVENTS: readonly string[] = list.filter((e) => !e.market).map((e) => e.id);
