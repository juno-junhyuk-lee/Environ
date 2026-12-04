import {
  type Board,
  type ElementName,
  type World,
  type WorldSave,
  boardFromSave,
  createDefaultWorld,
  DEFAULT_WORLDLY_STATE,
  getTile,
  replaceTile,
  sanitizeWorldly,
  setConditionValue,
  setNewElement,
  stepWorld,
} from "../../world/index.ts";
import {
  EVENT_INTERVAL_YEARS,
  type EventKind,
  RECENT_TARGET_LIMIT,
  type ScheduledWorldEvent,
} from "../events/worldEvents.ts";

/** One tile an event changed, with exactly what it was and what it becomes. */
export interface TileChange {
  tileId: string;
  element: ElementName;
  q: number;
  r: number;
  before: number;
  after: number;
}

/** An event as the card shows it, checked against the board. */
export interface AppliedEvent {
  kind: EventKind | null;
  title: string;
  gameEffect: string;
  realWorld: string;
  /** Only tiles whose condition really moves (a tile already at its limit can't). */
  changes: TileChange[];
}

/**
 * The pause at each decade, while the event card is up:
 * - `waiting`: the card is face down while an event is fetched.
 * - `revealed`: the card is face up. `event` is null for a quiet decade.
 * The clock is frozen throughout; the event's effects are applied when the
 * card is closed (`finishEvent`).
 */
export type EventMoment =
  | { phase: "waiting"; year: number }
  | { phase: "revealed"; year: number; event: AppliedEvent | null };

export interface BoardWorld extends World {
  eventMoment?: EventMoment;
  /** Tiles the last event changed, popped up until the next year passes. */
  eventHighlight?: readonly string[];
  /** Tiles recent events changed, newest first, so the next event avoids them. */
  recentEventTargets?: readonly string[];
}

export interface BoardAction {
  type: "placeElement";
  tileId: string;
  element: ElementName;
}

export type WorldAction =
  | BoardAction
  | { type: "resetWorld" }
  | { type: "loadWorld"; save: WorldSave }
  /**
   * One simulated year. `roll` is a random number in [0, 1) for the weather
   * draw, made outside so the reducer stays pure (StrictMode runs it twice).
   */
  | {
      type: "advanceYear";
      roll: number;
      /** Debugging only: speeds up tile changes (see `applyToBoard`). */
      deltaScale?: number;
    }
  /** The event server answered: turn the card over (no event: a quiet decade). */
  | { type: "revealEvent"; event?: ScheduledWorldEvent }
  /** Close the card: apply what it showed and let the clock run again. */
  | { type: "finishEvent" }
  | {
      type: "setWorldly";
      worldly: {
        temperatureC: number;
        carbon: number;
        weather: string;
      };
    };

/**
 * Checks an event against the board and works out exactly what each of its
 * tiles goes from and to. Null if any target is missing or isn't the element
 * the event was drawn for (the board changed since it was requested).
 */
function describeEvent(
  world: BoardWorld,
  event: ScheduledWorldEvent,
): AppliedEvent | null {
  const changes: TileChange[] = [];
  for (const { tileId, element, delta } of event.effects) {
    const tile = getTile(world, tileId);
    if (tile?.element !== element) return null;
    const after = setConditionValue(
      tile,
      tile.conditionValue + delta,
    ).conditionValue;
    if (after !== tile.conditionValue) {
      changes.push({
        tileId,
        element,
        q: tile.q,
        r: tile.r,
        before: tile.conditionValue,
        after,
      });
    }
  }
  return {
    kind: event.kind,
    title: event.title,
    gameEffect: event.gameEffect,
    realWorld: event.realWorld,
    changes,
  };
}

export function worldReducer(
  world: BoardWorld,
  action: WorldAction,
): BoardWorld {
  if (action.type === "resetWorld") {
    return createDefaultWorld();
  }
  if (action.type === "loadWorld") {
    return {
      ...boardFromSave(action.save),
      year: action.save.year,
      worldly: action.save.worldly
        ? { ...action.save.worldly }
        : { ...DEFAULT_WORLDLY_STATE },
    };
  }
  if (action.type === "setWorldly") {
    return { ...world, worldly: sanitizeWorldly(action.worldly) };
  }
  if (action.type === "advanceYear") {
    // Frozen while the event card is up (a late clock tick must not slip
    // past the milestone); it moves on again once the card is closed.
    if (world.eventMoment) return world;
    const { roll, deltaScale = 1 } = action;
    const year = world.year + 1;
    const next = stepWorld(world, world.worldly, () => roll, deltaScale);
    const advanced: BoardWorld = {
      tiles: next.board.tiles,
      maxTiles: world.maxTiles,
      year,
      worldly: next.worldly,
    };
    if (year % EVENT_INTERVAL_YEARS === 0) {
      advanced.eventMoment = { phase: "waiting", year };
    }
    if (world.recentEventTargets) {
      advanced.recentEventTargets = world.recentEventTargets;
    }
    return advanced;
  }
  if (action.type === "revealEvent") {
    const moment = world.eventMoment;
    if (moment?.phase !== "waiting") return world;
    const event = action.event ? describeEvent(world, action.event) : null;
    return {
      ...world,
      eventMoment: { phase: "revealed", year: moment.year, event },
    };
  }
  if (action.type === "finishEvent") {
    const moment = world.eventMoment;
    if (!moment) return world;
    const changes =
      moment.phase === "revealed" && moment.event ? moment.event.changes : [];
    // Skip any change the board has moved on from (the tile's element differs).
    const applicable = new Map(
      changes
        .filter(
          ({ tileId, element }) => getTile(world, tileId)?.element === element,
        )
        .map((change) => [change.tileId, change]),
    );
    const finished: BoardWorld = {
      tiles: world.tiles.map((tile) => {
        const change = applicable.get(tile.id);
        return change ? setConditionValue(tile, change.after) : tile;
      }),
      maxTiles: world.maxTiles,
      year: world.year,
      worldly: world.worldly,
    };
    if (applicable.size > 0) {
      finished.eventHighlight = [...applicable.keys()];
      finished.recentEventTargets = [
        ...new Set([...applicable.keys(), ...(world.recentEventTargets ?? [])]),
      ].slice(0, RECENT_TARGET_LIMIT);
    } else if (world.recentEventTargets) {
      finished.recentEventTargets = world.recentEventTargets;
    }
    return finished;
  }

  const board = boardReducer(world, action);
  return board === world ? world : { ...world, ...board };
}

/** Returns the same board when nothing changes, so React can skip re-rendering. */
export function boardReducer(board: Board, action: BoardAction): Board {
  const tile = getTile(board, action.tileId);

  // Re-placing the same element is a no-op, so the tile keeps its condition.
  if (tile === undefined || tile.element === action.element) {
    return board;
  }

  return replaceTile(board, setNewElement(tile, action.element));
}
