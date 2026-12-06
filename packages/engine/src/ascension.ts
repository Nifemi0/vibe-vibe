/**
 * Ascension: the difficulty ladder. Each level adds one rule and keeps every rule below it.
 * The engine checks `run.config.ascension >= n` where each rule applies; this table is the
 * single list of what the numbers mean (UIs show it as-is).
 */
export const MAX_ASCENSION = 15;

export const ASCENSION_RULES: readonly { level: number; text: string }[] = [
  { level: 1, text: "Elites appear more often." },
  { level: 2, text: "Normal enemies have 10% more health." },
  { level: 3, text: "Elites have 10% more health and start with 1 Strength." },
  { level: 4, text: "Enemies deal 10% more damage." },
  { level: 5, text: "You heal half as much between acts." },
  { level: 6, text: "Start with 5 less max Capital, and no healing after fights." },
  { level: 7, text: "Rest stops heal 20% instead of 35%." },
  { level: 8, text: "Bosses have 10% more health." },
  { level: 9, text: "Shop prices are 10% higher." },
  { level: 10, text: "Start with a Bag junk card in your deck." },
  { level: 11, text: "Fights pay 20% less Cash." },
  { level: 12, text: "Enemies that add junk add one more." },
  { level: 13, text: "Bosses deal 10% more damage." },
  { level: 14, text: "Start with another 5 less max Capital." },
  { level: 15, text: "Bosses get a second wind at half health: +3 Strength and 20 Block." },
];

/** Every rule active at `level` (cumulative). */
export function ascensionRules(level: number): string[] {
  return ASCENSION_RULES.filter((r) => r.level <= level).map((r) => r.text);
}
