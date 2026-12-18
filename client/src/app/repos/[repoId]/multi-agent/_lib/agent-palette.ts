/** Number of colours in the agent palette. */
export const AGENT_PALETTE_SIZE = 8;

/** Hue step between neighbouring palette entries, in degrees. */
const HUE_STEP = 45;

/**
 * Colour of an agent by its position (SPEC-06 AC-146).
 * Derived from the theme accent through CSS relative colour, so no colour literal is needed;
 * the position wraps after 8 entries.
 * @param index - zero-based column position of the agent
 * @returns a CSS colour value for `background` or `color`
 */
export function agentColor(index: number): string {
  const slot = ((Math.trunc(index) % AGENT_PALETTE_SIZE) + AGENT_PALETTE_SIZE) % AGENT_PALETTE_SIZE;
  return `hsl(from var(--accent) calc(h + ${slot * HUE_STEP}) s l)`;
}
