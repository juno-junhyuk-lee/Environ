import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createDefaultWorld,
  getTile,
  serializeWorld,
} from "../../world/index.ts";
import { BoardProvider } from "../board/BoardProvider.tsx";
import { useBoard, useBoardActions } from "../board/boardContext.ts";
import { WorldEventPopup } from "./WorldEventPopup.tsx";

const YEAR_MS = 1000;
const TARGET = "1,-2";
const response = {
  kind: "dry_spell",
  title: "The Lake Recedes",
  game_effect: "A dry spell lowers one of your lakes.",
  real_world: "Droughts leave towns and wildlife short of water.",
  effects: [{ tile_id: TARGET, delta: -2 }],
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
  const world = useBoard();
  const { loadWorld, play, pause, resetWorld, placeElement } =
    useBoardActions();
  return (
    <>
      <span aria-label="Year">{world.year}</span>
      <span aria-label="Target condition">
        {getTile(world, TARGET)?.conditionValue}
      </span>
      <span aria-label="Other water condition">
        {getTile(world, "-1,0")?.conditionValue}
      </span>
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
      <button
        type="button"
        onClick={() => {
          placeElement(TARGET, "forest");
        }}
      >
        Change target
      </button>
      <button
        type="button"
        onClick={() => {
          pause();
          resetWorld();
        }}
      >
        Reset
      </button>
    </>
  );
}

function startPlaying() {
  render(
    <BoardProvider timeStepInterval={YEAR_MS} debugSpeed={0}>
      <WorldEventPopup />
      <Probe />
    </BoardProvider>,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Start from year eight" }),
  );
}

async function passYear() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(YEAR_MS);
  });
}

function continueButton() {
  return screen.getByRole("button", { name: "Continue" });
}

it("requests one event ahead and pauses at year ten with its popup", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  expect(fetchEvent).not.toHaveBeenCalled();

  await passYear();
  expect(fetchEvent).toHaveBeenCalledOnce();
  const [path, options] = fetchEvent.mock.calls[0] ?? [];
  expect(path).toBe("/api/events");
  expect(options?.body).toContain('"year":9');
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await passYear();
  expect(screen.getByLabelText("Year")).toHaveTextContent("10");
  const dialog = screen.getByRole("dialog", { name: response.title });
  expect(dialog).toHaveTextContent(response.game_effect);
  expect(dialog).toHaveTextContent(response.real_world);
  // Effects wait for Continue, and the clock waits too.
  expect(screen.getByLabelText("Target condition")).toHaveTextContent("50");
  await passYear();
  expect(screen.getByLabelText("Year")).toHaveTextContent("10");
});

it("applies the event once on Continue and resumes the clock", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await passYear();
  await passYear();

  fireEvent.click(continueButton());
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Target condition")).toHaveTextContent("48");
  expect(screen.getByLabelText("Other water condition")).toHaveTextContent(
    "50",
  );

  await passYear();
  expect(screen.getByLabelText("Year")).toHaveTextContent("11");
  expect(screen.getByLabelText("Target condition")).toHaveTextContent("48");
  expect(fetchEvent).toHaveBeenCalledOnce();
});

it("resets to the original world after an event", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await passYear();
  await passYear();
  fireEvent.click(continueButton());
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));

  expect(screen.getByLabelText("Year")).toHaveTextContent("0");
  expect(screen.getByLabelText("Target condition")).toHaveTextContent("50");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("advances past a late event and aborts the pending request", async () => {
  let finish: ((value: Response) => void) | undefined;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  fetchEvent.mockReturnValue(pending);
  startPlaying();
  await passYear();
  await passYear();

  expect(fetchEvent.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await act(async () => {
    finish?.(Response.json(response));
    await pending;
  });
  expect(screen.getByLabelText("Year")).toHaveTextContent("10");
  expect(screen.getByLabelText("Target condition")).toHaveTextContent("50");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("skips an event when its target was replaced during the current year", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await passYear();
  fireEvent.click(screen.getByRole("button", { name: "Change target" }));
  await passYear();

  expect(fetchEvent).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Year")).toHaveTextContent("10");
  expect(screen.getByLabelText("Target condition")).toHaveTextContent("50");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("discards pending events when the world is reset", async () => {
  fetchEvent.mockResolvedValue(Response.json(response));
  startPlaying();
  await passYear();
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));

  expect(fetchEvent.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(screen.getByLabelText("Year")).toHaveTextContent("0");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
