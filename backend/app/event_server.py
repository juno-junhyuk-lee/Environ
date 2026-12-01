"""Serve the event endpoint for local Environ development."""

import os
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx2
from google.genai import errors
from pydantic import ValidationError

from app.world_events import WorldSnapshot, create_event_client, generate_event

MAX_REQUEST_BYTES = 16_384


class EventServer(ThreadingHTTPServer):
    """Loopback server with Gemini settings shared by request handlers."""

    def __init__(self, api_key: str, model: str) -> None:
        """Bind the local API and keep Gemini settings on the server."""
        self.api_key = api_key
        self.model = model
        super().__init__(("127.0.0.1", 8000), EventHandler)


class EventHandler(BaseHTTPRequestHandler):
    """Generate an event from a JSON world snapshot."""

    server: EventServer

    def do_POST(self) -> None:
        """Handle requests from the Vite proxy."""
        if self.path != "/api/events":
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_error(HTTPStatus.BAD_REQUEST)
            return
        if not 0 < length <= MAX_REQUEST_BYTES:
            self.send_error(HTTPStatus.BAD_REQUEST)
            return

        try:
            world = WorldSnapshot.model_validate_json(self.rfile.read(length))
        except ValidationError:
            self.send_error(HTTPStatus.BAD_REQUEST)
            return

        try:
            with create_event_client(self.server.api_key) as client:
                event = generate_event(client, self.server.model, world)
        except httpx2.TransportError:
            self.send_error(
                HTTPStatus.GATEWAY_TIMEOUT, "Gemini request did not finish."
            )
        except errors.APIError as error:
            self.send_error(
                HTTPStatus.BAD_GATEWAY, f"Gemini returned HTTP {error.code}."
            )
        except (TypeError, ValueError):
            self.send_error(HTTPStatus.BAD_GATEWAY, "Gemini returned an invalid event.")
        else:
            body = event.model_dump_json().encode()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)


def main() -> None:
    """Run the local endpoint with credentials from the backend environment."""
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    model = os.environ.get("GEMINI_MODEL", "").strip()
    if not api_key or not model:
        msg = "Set GEMINI_API_KEY and GEMINI_MODEL before running."
        raise SystemExit(msg)

    with EventServer(api_key, model) as server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            return


if __name__ == "__main__":
    main()
