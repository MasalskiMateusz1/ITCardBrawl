/**
 * The rule numbers the SPA shows outside a match (the lobby subtitle). A mirror of the backend's
 * `com.example.itcardbrawl.game.MatchRules` (`src/main/java/com/example/itcardbrawl/game/MatchRules.java`):
 * change both together. The game itself never reads these; the server enforces the rules.
 */
export const RULES = {
  /** `MatchRules.MAX_HP`: a player's starting and maximum HP. */
  maxHp: 30,
  /** `MatchRules.DECK_SIZE`: cards in a ready-made deck. */
  deckSize: 30,
} as const;
