import { getTile, type ElementName, type World } from "../../world/index.ts";

/** An event card is drawn every this many years. */
export const EVENT_INTERVAL_YEARS = 10;

interface TileEffect {
  tileId: string;
  element: ElementName;
  delta: number;
}

/** The kinds of event the server can pick (see `EVENTS` in world_events.py). */
export type EventKind =
  | "dry_spell"
  | "heavy_rain"
  | "forest_recovery"
  | "wildfire"
  | "community_growth"
  | "earthquake";

export const EVENT_KIND_LABELS: Record<EventKind, string> = {
  dry_spell: "Dry spell",
  heavy_rain: "Heavy rain",
  forest_recovery: "Forest recovery",
  wildfire: "Wildfire",
  community_growth: "Community growth",
  earthquake: "Earthquake",
};

// The longest text the server lets through; anything longer is dropped here
// too, so the card never has to cope with more.
export const TITLE_MAX = 60;
export const GAME_EFFECT_MAX = 200;
export const REAL_WORLD_MAX = 300;

/** How many recently changed tiles the server is asked to avoid. */
export const RECENT_TARGET_LIMIT = 6;

export interface ScheduledWorldEvent {
  /** Null if the server named a kind this version doesn't know. */
  kind: EventKind | null;
  title: string;
  /** What happens on the island and how it changes the game. */
  gameEffect: string;
  /** What it means in the real world. */
  realWorld: string;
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

function isText(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    tidy(value).length > 0 &&
    tidy(value).length <= max
  );
}

/** Collapses runs of whitespace (and newlines) the way the server does. */
function tidy(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(" ");
}

function isEventKind(value: unknown): value is EventKind {
  return typeof value === "string" && value in EVENT_KIND_LABELS;
}

function parseEvent(data: unknown, world: World): ScheduledWorldEvent | null {
  if (!isRecord(data)) return null;
  const {
    kind,
    title,
    game_effect: gameEffect,
    real_world: realWorld,
    effects,
  } = data;
  if (
    !isText(title, TITLE_MAX) ||
    !isText(gameEffect, GAME_EFFECT_MAX) ||
    !isText(realWorld, REAL_WORLD_MAX) ||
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
  return {
    kind: isEventKind(kind) ? kind : null,
    title: tidy(title),
    gameEffect: tidy(gameEffect),
    realWorld: tidy(realWorld),
    year: world.year,
    effects: targets,
  };
}

export async function requestWorldEvent(
  world: World,
  recentTargets: readonly string[],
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
        recentTargets: recentTargets.slice(0, RECENT_TARGET_LIMIT),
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
