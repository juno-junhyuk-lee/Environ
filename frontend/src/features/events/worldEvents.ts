import { getTile, type ElementName, type World } from "../../world/index.ts";

/** An event card is drawn every this many years. */
export const EVENT_INTERVAL_YEARS = 10;

interface TileEffect {
  tileId: string;
  element: ElementName;
  delta: number;
}

export interface ScheduledWorldEvent {
  name: string;
  message: string;
  /** The milestone year the event was drawn for. */
  year: number;
  effects: TileEffect[];
}

/**
 * What came back from the event server:
 * - `event`: Gemini chose an event.
 * - `quiet`: the server was reached but gave no usable event (Gemini failed,
 *   was too slow, or picked something the board can't take), so the decade is
 *   a calm one.
 * - `unavailable`: no event server to talk to (it isn't running), so the game
 *   carries on without drawing a card at all.
 */
export type WorldEventResult =
  | { status: "event"; event: ScheduledWorldEvent }
  | { status: "quiet" }
  | { status: "unavailable" };

// The statuses `event_server.py` answers with when Gemini itself fails. Any
// other failure (a proxy error, a missing route) means no server is there.
const GEMINI_FAILED = new Set([502, 504]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseEvent(data: unknown, world: World): ScheduledWorldEvent | null {
  if (!isRecord(data)) return null;
  const { name, message, effects } = data;
  if (
    typeof name !== "string" ||
    name.length === 0 ||
    name.length > 60 ||
    typeof message !== "string" ||
    message.length === 0 ||
    message.length > 160 ||
    !Array.isArray(effects) ||
    effects.length === 0 ||
    effects.length > 2
  ) {
    return null;
  }

  const targets: TileEffect[] = [];
  for (const effect of effects as unknown[]) {
    if (!isRecord(effect)) return null;
    const { tile_id: tileId, delta } = effect;
    if (
      typeof tileId !== "string" ||
      typeof delta !== "number" ||
      !Number.isInteger(delta) ||
      delta === 0 ||
      Math.abs(delta) > 3 ||
      targets.some((target) => target.tileId === tileId)
    ) {
      return null;
    }
    const tile = getTile(world, tileId);
    if (!tile) return null;
    targets.push({ tileId, element: tile.element, delta });
  }
  return { name, message, year: world.year, effects: targets };
}

export async function requestWorldEvent(
  world: World,
  signal: AbortSignal,
): Promise<WorldEventResult> {
  let response: Response;
  try {
    response = await fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        year: world.year,
        worldly: world.worldly,
        tiles: world.tiles.map(({ id, element, conditionValue }) => ({
          id,
          element,
          conditionValue,
        })),
      }),
      signal,
    });
  } catch {
    return { status: "unavailable" };
  }

  if (!response.ok) {
    return {
      status: GEMINI_FAILED.has(response.status) ? "quiet" : "unavailable",
    };
  }

  try {
    const event = parseEvent(await response.json(), world);
    return event ? { status: "event", event } : { status: "quiet" };
  } catch {
    return { status: "quiet" };
  }
}
