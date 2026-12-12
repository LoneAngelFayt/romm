"""The swap lock, picker reasons and phase push of an in-session game swap."""

from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager
from typing import Any, NamedTuple

from config import STREAMING_LAUNCH_TIMEOUT, STREAMING_SAVE_TIMEOUT
from endpoints.responses.streaming import SwapPhase, SwapPhasePayload, SwapRefusal
from handler.auth.rom_visibility import RomVisibilityFilter, VisibilityColumns
from handler.database import db_permission_handler
from handler.streaming.config import ResolvedContainer, containers_for_platform
from handler.streaming.notices import push_to_user
from handler.streaming.session_store import (
    StreamingSession,
    nx_gate,
    session_game_id,
)
from models.rom import Rom

# The TTL covers a save, the pulls and two launches (a refused default save
# boots again), so a backend that dies mid-swap frees the room once it lapses.
_SWAP_LOCK_KEY_PREFIX = "romm:streaming:swapping:"
_SWAP_LOCK_TTL_SECONDS = STREAMING_SAVE_TIMEOUT + 2 * STREAMING_LAUNCH_TIMEOUT + 180


@asynccontextmanager
async def swap_lock(session_key: str) -> AsyncIterator[bool]:
    """Hold the room's swap lock, yielding False when another swap holds it."""
    async with nx_gate(
        f"{_SWAP_LOCK_KEY_PREFIX}{session_key}", _SWAP_LOCK_TTL_SECONDS
    ) as entered:
        yield entered


def entry_on_station(
    platform: str, container: ResolvedContainer
) -> ResolvedContainer | None:
    """The entry this container serves the platform with, if any."""
    return next(
        (c for c in containers_for_platform(platform) if c.key == container.key),
        None,
    )


class RoomGuests(NamedTuple):
    """What the players the host let into the room may see."""

    visibilities: tuple[RomVisibilityFilter, ...]
    # A guest RomM cannot check (unknown, disabled, or the broker did not
    # answer) blocks every game, since what they may see is unknown.
    unchecked: bool

    def can_see(self, rom: VisibilityColumns) -> bool:
        return not self.unchecked and all(v.allows(rom) for v in self.visibilities)


def room_guests(status: Mapping[str, Any] | None, host_id: int) -> RoomGuests:
    """The guests seated in the room, read from the broker's status `viewers`.

    A guest who has left may still be listed, which only narrows the choice.
    """
    if status is None:
        return RoomGuests((), unchecked=True)
    viewers = status.get("viewers")
    guest_ids = {
        viewer.get("user_id")
        for viewer in (viewers if isinstance(viewers, list) else [])
        if isinstance(viewer, dict)
    } - {host_id}
    known_ids = {guest_id for guest_id in guest_ids if isinstance(guest_id, int)}
    visibilities = (
        db_permission_handler.get_user_visibilities(known_ids) if known_ids else {}
    )
    return RoomGuests(
        tuple(visibilities.values()),
        unchecked=len(visibilities) != len(guest_ids),
    )


def finished_swap_out(
    status: Mapping[str, Any] | None, session: StreamingSession, slot: int
) -> dict[str, Any] | None:
    """The report of a swap-out that finished after its request failed, if one did.

    The broker's `last_exit` must name the game the session is running, so an
    older exit is never filed again.
    """
    if status is None or status.get("phase") != "swapping":
        return None
    last_exit = status.get("last_exit")
    if not isinstance(last_exit, dict):
        return None
    game_id = last_exit.get("game_id")
    if not game_id or game_id != session_game_id(session):
        return None
    # `last_exit` has no slot, so the requested one stands in, as on an exit.
    return {
        "game_id": game_id,
        "state_saved": bool(last_exit.get("state_saved")),
        "state_slot": slot,
    }


def candidate_refusal(
    rom: Rom,
    session: StreamingSession,
    *,
    on_station: bool,
    guests: RoomGuests,
    can_swap: bool,
) -> SwapRefusal | None:
    """Why the host cannot swap to this rom now, or None when they can.

    Args:
        on_station: True when this container serves the rom's platform.
        guests: the players in the room, every one of whom must see the rom.
        can_swap: True when the broker reports `supports_game_swap` for the
            running game, or when the room is already between two games.
    """
    if rom.id == session.get("rom_id"):
        return "current_game"
    if not on_station:
        return "not_on_this_station"
    if not guests.can_see(rom):
        return "hidden_from_guests"
    if not can_swap:
        return "emulator_cannot_swap"
    return None


async def push_phase(
    session: StreamingSession,
    session_key: str,
    platform: str,
    phase: SwapPhase,
    rom: Rom | None,
    rom_name: str | None,
    detail: str | None = None,
) -> None:
    """Tell the host's tabs how far a swap has got; like every push, it can be lost."""
    await push_to_user(
        session.get("user_id"),
        "streaming:swap-phase",
        SwapPhasePayload(
            platform=platform,
            container=session_key,
            claimed_at=str(session.get("claimed_at") or ""),
            phase=phase,
            rom_id=rom.id if rom is not None else None,
            rom_name=rom_name,
            detail=detail,
        ).model_dump(),
    )
