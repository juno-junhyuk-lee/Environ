"""Generate one Gemini event for an Environ world snapshot."""

from typing import Literal, NamedTuple

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

Element = Literal["human_settlement", "forest", "fresh_water_body"]
EventKind = Literal["dry_spell", "forest_recovery", "community_growth"]


class TileSnapshot(BaseModel):
    """Tile fields needed for event selection."""

    id: str
    element: Element
    condition: float = Field(alias="conditionValue", ge=0, le=100)


class ClimateSnapshot(BaseModel):
    """Climate fields from a world save."""

    temperature_c: float = Field(default=15, alias="temperatureC")
    carbon: float = 50
    weather: Literal["sunny", "rainy", "cloudy", "drought", "storm"] = "sunny"


class WorldSnapshot(BaseModel):
    """Current simulation context sent to Gemini."""

    year: int = Field(ge=0)
    worldly: ClimateSnapshot = Field(default_factory=ClimateSnapshot)
    tiles: list[TileSnapshot] = Field(min_length=1, max_length=19)


class EventSelection(BaseModel):
    """Gemini's choice of event and target tiles."""

    kind: EventKind
    tile_ids: list[str] = Field(min_length=1, max_length=2)


class EventTemplate(NamedTuple):
    """Approved text and condition change for one event kind."""

    element: Element
    name: str
    message: str
    delta: int


EVENTS: dict[EventKind, EventTemplate] = {
    "dry_spell": EventTemplate(
        "fresh_water_body", "Dry spell", "A dry spell lowered water quality.", -2
    ),
    "forest_recovery": EventTemplate(
        "forest", "Forest recovery", "New growth made some forests healthier.", 3
    ),
    "community_growth": EventTemplate(
        "human_settlement", "Community growth", "More people moved into town.", 2
    ),
}


class TileEffect(BaseModel):
    """A single condition change for the simulation to apply."""

    tile_id: str
    delta: int


class WorldEvent(BaseModel):
    """An event ready for the simulation."""

    name: str
    message: str
    effects: list[TileEffect]


def build_event(world: WorldSnapshot, selection: EventSelection) -> WorldEvent:
    """Check targets against the snapshot and attach the approved effect."""
    template = EVENTS[selection.kind]
    elements_by_id = {tile.id: tile.element for tile in world.tiles}
    tile_ids = selection.tile_ids
    if len(set(tile_ids)) != len(tile_ids):
        msg = "Event target IDs must be unique."
        raise ValueError(msg)
    if any(elements_by_id.get(tile_id) != template.element for tile_id in tile_ids):
        msg = "An event target is missing or has the wrong element."
        raise ValueError(msg)
    return WorldEvent(
        name=template.name,
        message=template.message,
        effects=[
            TileEffect(tile_id=tile_id, delta=template.delta) for tile_id in tile_ids
        ],
    )


def generate_event(
    client: genai.Client, model: str, world: WorldSnapshot
) -> WorldEvent:
    """Request one contextual event from Gemini."""
    choices = ", ".join(f"{kind}: {event.element}" for kind, event in EVENTS.items())
    response = client.models.generate_content(
        model=model,
        contents=world.model_dump_json(by_alias=True),
        config=types.GenerateContentConfig(
            system_instruction=(
                "Choose a mild, local surprise that fits this Environ world snapshot. "
                f"Event kinds and their eligible tile elements: {choices}. "
                "Return one kind and one or two distinct tile IDs from the snapshot."
            ),
            response_mime_type="application/json",
            response_schema=EventSelection,
        ),
    )
    selection = response.parsed
    if not isinstance(selection, EventSelection):
        msg = "Gemini did not return a valid event selection."
        raise TypeError(msg)
    return build_event(world, selection)


def create_event_client(api_key: str) -> genai.Client:
    """Create a Gemini client with a bounded request deadline."""
    return genai.Client(
        api_key=api_key,
        vertexai=False,
        http_options=types.HttpOptions(
            timeout=12_000, retry_options=types.HttpRetryOptions(attempts=1)
        ),
    )
