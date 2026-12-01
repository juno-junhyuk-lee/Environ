import { getTile, type ElementName, type World } from "../../world/index.ts";

export const EVENT_INTERVAL_YEARS = 10;

export interface WorldEventMessage {
  name: string;
  message: string;
}

interface TileEffect {
  tileId: string;
  element: ElementName;
  delta: number;
}

export interface ScheduledWorldEvent extends WorldEventMessage {
  year: number;
  effects: TileEffect[];
}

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
  return { name, message, year: world.year + 1, effects: targets };
}

export async function requestWorldEvent(
  world: World,
  signal: AbortSignal,
): Promise<ScheduledWorldEvent | null> {
  try {
    const response = await fetch("/api/events", {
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
    return response.ok ? parseEvent(await response.json(), world) : null;
  } catch {
    return null;
  }
}
