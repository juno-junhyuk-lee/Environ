import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createDefaultWorld,
  getTile,
  serializeWorld,
} from "../../world/index.ts";
import { BoardProvider } from "../board/BoardProvider.tsx";
import {
  useBoard,
  useBoardActions,
  useSimulation,
} from "../board/boardContext.ts";
import { EventCard } from "./EventCard.tsx";

const YEAR_MS = 1000;
const world = createDefaultWorld();
const forest = world.tiles.find((tile) => tile.element === "forest");
if (forest === undefined) throw new Error("no forest tile");
const response = {
  kind: "forest_recovery",
  title: "New Trees Bloom",
  game_effect: "Young trees sprout in your forests, making them healthier.",
  real_world:
    "Growing forests pull carbon out of the air and shelter wildlife.",
  effects: [{ tile_id: forest.id, delta: 3 }],
};

const fetchEvent = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchEvent);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  fetchEvent.mockReset();
});

function Probe() {
  const board = useBoard();
  const { loadWorld, play } = useBoardActions();
  const { isRunning, yearProgress } = useSimulation();
  return (
    <>
      <span aria-label="Year">{board.year}</span>
      <span aria-label="Forest condition">
        {getTile(board, forest?.id ?? "")?.conditionValue}
      </span>
      <span aria-label="Running">{isRunning ? "yes" : "no"}</span>
      <button
        type="button"
        aria-label="Read progress"
        onClick={(event) => {
          event.currentTarget.textContent = yearProgress().toFixed(2);
        }}
      >
        —
      </button>
      <button
        type="button"
        onClick={() => {
          const initial = createDefaultWorld();
          loadWorld(serializeWorld(8, initial, initial.worldly));
          play();
        }}
      >
        Start from year eight
      </button>
    </>
  );
}

function startPlaying() {
  render(
    <BoardProvider timeStepInterval={YEAR_MS} debugSpeed={0}>
      <EventCard />
      <Probe />
    </BoardProvider>,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Start from year eight" }),
  );
}

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function reachTheMilestone() {
  await pass(YEAR_MS); // year 9
  await pass(YEAR_MS); // year 10, the card is dealt
  await pass(300);
}

it("deals a face-down card at year ten and stops the clock", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await reachTheMilestone();
  expect(screen.getByLabelText("Year")).toHaveTextContent("10");
  expect(fetchEvent).toHaveBeenCalledOnce();
  expect(screen.getByRole("dialog")).toHaveAccessibleName(
    "Year 10: the island has news",
  );
  expect(
    screen.getByRole("button", { name: /Year 10 event card, face down/ }),
  ).toBeInTheDocument();

  // A fast answer still waits out the minimum.
  await pass(3000);
  expect(screen.getByLabelText("Year")).toHaveTextContent("10");
  expect(screen.getByRole("status")).toHaveTextContent(
    "The island is gathering its news.",
  );
});

it("flips to the event, names the tiles that change, and applies them on Continue", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await reachTheMilestone();
  const before = forest.conditionValue;

  await pass(5000);
  expect(screen.getByRole("dialog")).toHaveAccessibleName(response.title);
  expect(screen.getByRole("status")).toHaveTextContent("Tile A: Forest,");
  const rows = screen.getAllByRole("listitem");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toHaveTextContent("Forest");
  expect(rows[0]).toHaveTextContent(
    `${before.toFixed(1)} → ${(before + 3).toFixed(1)}`,
  );
  expect(rows[0]).toHaveTextContent("+3");
  expect(screen.getByText(response.game_effect)).toBeInTheDocument();
  expect(screen.getByText(response.real_world)).toBeInTheDocument();
  expect(screen.getByText("Year 10 · Forest recovery")).toBeInTheDocument();
  // Held until the card is closed.
  expect(screen.getByLabelText("Forest condition")).toHaveTextContent(
    String(before),
  );

  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await pass(300);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Forest condition")).toHaveTextContent(
    String(before + 3),
  );

  await pass(YEAR_MS);
  expect(screen.getByLabelText("Year")).toHaveTextContent("11");
});

it("closes on Escape once the card is turned over, but not before", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await reachTheMilestone();

  fireEvent.keyDown(document, { key: "Escape" });
  await pass(300);
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  await pass(5000);
  fireEvent.keyDown(document, { key: "Escape" });
  await pass(300);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Year")).toHaveTextContent("10");
  await pass(YEAR_MS);
  expect(screen.getByLabelText("Year")).toHaveTextContent("11");
});

it("pokes back with a speech bubble while it waits", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await reachTheMilestone();

  fireEvent.click(screen.getByRole("button", { name: /face down/ }));
  expect(screen.getByText("Hey, hands off!")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /face down/ }));
  expect(screen.getByText("Ooh, ticklish!")).toBeInTheDocument();
});

it("gives up on a slow Gemini after nine seconds and shows a quiet decade", async () => {
  fetchEvent.mockReturnValue(new Promise<Response>(() => undefined));
  startPlaying();
  await reachTheMilestone();

  await pass(8000);
  expect(screen.getByRole("dialog")).toHaveAccessibleName(
    "Year 10: the island has news",
  );
  await pass(1000);
  expect(screen.getByRole("dialog")).toHaveAccessibleName("Not a leaf stirred");
  expect(screen.queryAllByRole("listitem")).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await pass(300);
  await pass(YEAR_MS);
  expect(screen.getByLabelText("Year")).toHaveTextContent("11");
});

it("shows a quiet decade when Gemini failed", async () => {
  fetchEvent.mockResolvedValue(new Response(null, { status: 502 }));
  startPlaying();
  await reachTheMilestone();
  await pass(5000);
  expect(screen.getByRole("dialog")).toHaveAccessibleName("Not a leaf stirred");
});

it("shows no card at all when the event server is not running", async () => {
  fetchEvent.mockRejectedValue(new TypeError("Failed to fetch"));
  startPlaying();
  await pass(YEAR_MS);
  await pass(YEAR_MS);
  await pass(300);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await pass(YEAR_MS);
  expect(screen.getByLabelText("Year")).toHaveTextContent("11");
});

function titleOf() {
  return screen.getByRole("heading", { level: 3 });
}

it("copes with the longest text the server allows", async () => {
  const long = {
    ...response,
    title: "A Very Long Headline That Goes On And On For Sixty Chars!!",
    game_effect: `${"Trees ".repeat(33)}end.`.slice(0, 200),
    real_world: `${"Forests ".repeat(37)}end.`.slice(0, 300),
    effects: [{ tile_id: forest.id, delta: 3 }],
  };
  fetchEvent.mockResolvedValue(Response.json(long));
  startPlaying();
  await reachTheMilestone();
  await pass(5000);

  expect(titleOf()).toHaveTextContent(long.title);
  expect(titleOf()).toHaveAttribute("data-size", "long");
  const details = screen.getByRole("region", { name: "Event details" });
  expect(details).toHaveTextContent(long.game_effect);
  expect(details).toHaveTextContent(long.real_world);
  // Text that doesn't fit scrolls: Tab moves focus here so arrow keys can scroll it.
  expect(details).toHaveAttribute("tabindex", "-1");
  expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
});

it("sizes the title to its length", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await reachTheMilestone();
  await pass(5000);
  expect(titleOf()).toHaveAttribute("data-size", "short");
});

it("leaves the kind out when the server names one it doesn't know", async () => {
  fetchEvent.mockResolvedValue(
    Response.json({ ...response, kind: "meteor_shower" }),
  );
  startPlaying();
  await reachTheMilestone();
  await pass(5000);
  expect(screen.getByText("Year 10")).toBeInTheDocument();
  expect(screen.getByText(response.real_world)).toBeInTheDocument();
});

it("leaves Tab alone until the dialog is visible", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await pass(YEAR_MS);
  await pass(YEAR_MS);
  // Still inside the show delay: no dialog, so Tab must not be trapped.
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  const early = new KeyboardEvent("keydown", {
    key: "Tab",
    bubbles: true,
    cancelable: true,
  });
  document.dispatchEvent(early);
  expect(early.defaultPrevented).toBe(false);

  await pass(300);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  const trapped = new KeyboardEvent("keydown", {
    key: "Tab",
    bubbles: true,
    cancelable: true,
  });
  document.dispatchEvent(trapped);
  expect(trapped.defaultPrevented).toBe(true);
});

it("keeps Tab on the card, between its text and Continue", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await reachTheMilestone();
  await pass(5000);

  const details = screen.getByRole("region", { name: "Event details" });
  const next = screen.getByRole("button", { name: "Continue" });
  expect(next).toHaveFocus();
  fireEvent.keyDown(document, { key: "Tab" });
  expect(details).toHaveFocus();
  fireEvent.keyDown(document, { key: "Tab" });
  expect(next).toHaveFocus();
  fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
  expect(details).toHaveFocus();
});

it("keeps play on during the event but freezes the year timer at empty", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await reachTheMilestone();

  const progress = () => {
    fireEvent.click(screen.getByRole("button", { name: "Read progress" }));
    return screen.getByRole("button", { name: "Read progress" });
  };

  expect(screen.getByLabelText("Running")).toHaveTextContent("yes");
  expect(progress()).toHaveTextContent("0.00");
  // Wall clock moves on; the year itself must not.
  await pass(4000);
  expect(screen.getByLabelText("Year")).toHaveTextContent("10");
  expect(screen.getByLabelText("Running")).toHaveTextContent("yes");
  expect(progress()).toHaveTextContent("0.00");
});

it("shows a single changed tile as its own lettered row", async () => {
  fetchEvent.mockResolvedValue(
    Response.json({
      ...response,
      effects: [{ tile_id: forest.id, delta: -3 }],
    }),
  );
  startPlaying();
  await reachTheMilestone();
  await pass(5000);
  const rows = screen.getAllByRole("listitem");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toHaveTextContent("A");
  expect(rows[0]).toHaveTextContent("−3");
});
