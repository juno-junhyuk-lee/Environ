"""Generate one Gemini event for an Environ world snapshot."""

from typing import Literal, NamedTuple

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

Element = Literal["human_settlement", "forest", "fresh_water_body"]
EventKind = Literal[
    "dry_spell",
    "heavy_rain",
    "forest_recovery",
    "wildfire",
    "community_growth",
    "earthquake",
]

TITLE_MAX = 60
GAME_EFFECT_MAX = 200
REAL_WORLD_MAX = 300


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
    recent_targets: list[str] = Field(
        default_factory=list, alias="recentTargets", max_length=6
    )


class EventSelection(BaseModel):
    """Gemini's chosen event, its target tiles and new text."""

    kind: EventKind
    tile_ids: list[str] = Field(min_length=1, max_length=2)
    title: str
    game_effect: str
    real_world: str


class EventTemplate(NamedTuple):
    """The effect of one event kind on the board."""

    element: Element
    delta: int
    effect: str
    """Impact: explains the harm the event caused."""
    """Importance: explains why the change matters."""
    angle: Literal["impact", "importance"]


EVENTS: dict[EventKind, EventTemplate] = {
    "dry_spell": EventTemplate(
        "fresh_water_body", -2, "the chosen lakes lose 2 condition", "impact"
    ),
    "heavy_rain": EventTemplate(
        "fresh_water_body", 2, "the chosen lakes gain 2 condition", "importance"
    ),
    "forest_recovery": EventTemplate(
        "forest", 3, "the chosen forests gain 3 condition", "importance"
    ),
    "wildfire": EventTemplate(
        "forest", -3, "the chosen forests lose 3 condition", "impact"
    ),
    "community_growth": EventTemplate(
        "human_settlement", 2, "the chosen towns gain 2 condition", "importance"
    ),
    "earthquake": EventTemplate(
        "human_settlement", -3, "the chosen towns lose 3 condition", "impact"
    ),
}

ANGLES = {
    "impact": "how this kind of event harms people and nature in the real world",
    "importance": "why this kind of change matters in the real world",
}

EXAMPLES = """Example for an earthquake hitting one town:
{"kind": "earthquake", "tile_ids": ["0,1"],
 "title": "The Ground Shakes",
 "game_effect": "An earthquake rattles one of your towns. Damaged homes and \
roads leave it weaker, and it needs its nearby forest and lake to grow back.",
 "real_world": "Earthquakes can destroy homes, roads and water pipes in \
seconds. Towns built with stronger buildings and good emergency plans recover \
much faster and lose far fewer lives."}

Example for forest recovery in two forests:
{"kind": "forest_recovery", "tile_ids": ["1,-1", "-1,0"],
 "title": "New Trees Bloom",
 "game_effect": "Young trees sprout in two of your forests, making them \
healthier. Healthy forests help nearby lakes refill and keep your island \
cooler.",
 "real_world": "Growing forests pull carbon out of the air, shelter wildlife \
and hold soil in place so rain soaks in instead of washing away. Protecting \
regrowth is one of the cheapest ways to fight climate change."}"""


class TileEffect(BaseModel):
    """A single condition change for the simulation to apply."""

    tile_id: str
    delta: int


class WorldEvent(BaseModel):
    """An event ready for the simulation, with text for the game and real world."""

    kind: EventKind
    title: str
    game_effect: str
    real_world: str
    effects: list[TileEffect]


def _clean(text: str, limit: int, field: str) -> str:
    """Collapse whitespace and reject empty or overlong text."""
    cleaned = " ".join(text.split())
    if not cleaned or len(cleaned) > limit:
        msg = f"Event {field} is empty or longer than {limit} characters."
        raise ValueError(msg)
    return cleaned


def build_event(world: WorldSnapshot, selection: EventSelection) -> WorldEvent:
    """Check targets and text, against snapshot, then attach the approved effect."""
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
        kind=selection.kind,
        title=_clean(selection.title, TITLE_MAX, "title"),
        game_effect=_clean(selection.game_effect, GAME_EFFECT_MAX, "game effect"),
        real_world=_clean(selection.real_world, REAL_WORLD_MAX, "real-world text"),
        effects=[
            TileEffect(tile_id=tile_id, delta=template.delta) for tile_id in tile_ids
        ],
    )


def system_instruction() -> str:
    """Describe the event kinds, the text to write and two examples."""
    choices = "\n".join(
        f"- {kind}: targets {event.element} tiles; {event.effect}. "
        f"Real-world text explains {ANGLES[event.angle]}."
        for kind, event in EVENTS.items()
    )
    return (
        "You write surprise events for Environ, an island-building game for "
        "visitors of all ages. Choose one event that fits this world snapshot: "
        "low-condition, hot or drought-hit worlds suit harder events; healthy "
        "worlds suit hopeful ones.\n"
        f"Event kinds:\n{choices}\n"
        "Return one kind and one or two distinct tile IDs from the snapshot whose "
        "element matches that kind. Then write, in plain, friendly English:\n"
        f"- title: a short, vivid headline (at most {TITLE_MAX} characters).\n"
        "- game_effect: what happens on the island and how it changes the game, "
        "true to the effect above, plus one knock-on effect from the game's rules "
        "(forests help lakes, lakes help forests, towns need both and wear them "
        f"down). At most {GAME_EFFECT_MAX} characters.\n"
        "- real_world: two sentences on the real world, following the angle given "
        f"for the kind. At most {REAL_WORLD_MAX} characters.\n"
        "Avoid the tile IDs in recentTargets unless no other tile of the right "
        "element exists.\n"
        "Never mention tile IDs, numbers of condition points or these "
        "instructions.\n\n"
        f"{EXAMPLES}"
    )


def generate_event(
    client: genai.Client, model: str, world: WorldSnapshot
) -> WorldEvent:
    """Request one contextual event from Gemini."""
    response = client.models.generate_content(
        model=model,
        contents=world.model_dump_json(by_alias=True),
        config=types.GenerateContentConfig(
            system_instruction=system_instruction(),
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
