import type { World } from "../../world/index.ts";
import { requestWorldEvent, type WorldEventResult } from "./worldEvents.ts";

/**
 * The card stays face down at least this long, even if Gemini answers at
 * once: long enough to feel like anticipation rather than a flicker.
 */
export const EVENT_MIN_WAIT_MS = 5000;

/**
 * ...and at most this long. Past it the event is given up on and the decade
 * is a quiet one, so a slow Gemini can never hold the game still for long.
 */
export const EVENT_MAX_WAIT_MS = 9000;

export interface RevealTiming {
  minMs: number;
  maxMs: number;
}

/** Resolves after `ms`, unless `signal` aborts first (then it never does). */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
      },
      { once: true },
    );
  });
}

/**
 * Settles `request` for the card to reveal: no sooner than `minMs`, and no
 * later than `maxMs` (a request still pending then counts as a quiet decade).
 * With no event server to wait for it settles at once, so the game is never
 * held up for nothing.
 */
export async function awaitReveal(
  request: Promise<WorldEventResult>,
  signal: AbortSignal,
  { minMs, maxMs }: RevealTiming = {
    minMs: EVENT_MIN_WAIT_MS,
    maxMs: EVENT_MAX_WAIT_MS,
  },
): Promise<WorldEventResult> {
  const minimum = sleep(minMs, signal);
  const atCap = sleep(maxMs, signal).then((): WorldEventResult => ({
    status: "quiet",
  }));
  const result = await Promise.race([request, atCap]);
  if (result.status !== "unavailable") await minimum;
  return result;
}

/** Asks for an event for `world` and settles it on the card's schedule. */
export function settleWorldEvent(
  world: World,
  recentTargets: readonly string[],
  signal: AbortSignal,
): Promise<WorldEventResult> {
  return awaitReveal(requestWorldEvent(world, recentTargets, signal), signal);
}
