import { useBoard } from "../board/boardContext.ts";
import "./worldEventBanner.css";

export function WorldEventBanner() {
  const { lastEvent } = useBoard();
  return (
    <div className="world-event-status" role="status">
      {lastEvent && (
        <div className="world-event-banner">
          <strong>{lastEvent.name}</strong> {lastEvent.message}
        </div>
      )}
    </div>
  );
}
