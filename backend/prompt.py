"""Generate one Gemini event for an Environ world snapshot."""

import argparse
import os
import sys
from pathlib import Path

import httpx2
from app.world_events import WorldSnapshot, create_event_client, generate_event
from google.genai import errors


def main() -> int:
    """Read an exported world and write one event as JSON."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("world", type=Path, help="JSON world exported from Environ")
    args = parser.parse_args()
    path: Path = args.world
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    model = os.environ.get("GEMINI_MODEL", "").strip()
    if not api_key or not model:
        sys.stderr.write("Set GEMINI_API_KEY and GEMINI_MODEL before running.\n")
        return 1

    try:
        world = WorldSnapshot.model_validate_json(path.read_bytes())
        with create_event_client(api_key) as client:
            event = generate_event(client, model, world)
    except (OSError, TypeError, ValueError) as error:
        sys.stderr.write(f"Could not generate an event: {error}\n")
        return 1
    except httpx2.TransportError:
        sys.stderr.write("Could not reach Gemini in time.\n")
        return 1
    except errors.APIError as error:
        sys.stderr.write(f"Gemini returned HTTP {error.code}.\n")
        return 1

    sys.stdout.write(event.model_dump_json(indent=2) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
