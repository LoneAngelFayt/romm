"""The swap lock, picker reasons and phase push of an in-session game swap."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

from config import STREAMING_LAUNCH_TIMEOUT, STREAMING_SAVE_TIMEOUT
from endpoints.responses.streaming import SwapPhase, SwapPhasePayload
from handler.streaming.config import ResolvedContainer, containers_for_platform
from handler.streaming.notices import push_to_user
from handler.streaming.session_store import StreamingSession, nx_gate
from models.rom import Rom

# Why the picker greys a game out. These are codes; the frontend writes the text.
SwapRefusal = Literal["current_game", "not_on_this_station", "emulator_cannot_swap"]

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


def candidate_refusal(
    rom: Rom,
    session: StreamingSession,
    *,
    on_station: bool,
    can_swap: bool,
) -> SwapRefusal | None:
    """Why the host cannot swap to this rom now, or None when they can.

    Args:
        on_station: True when this container serves the rom's platform.
        can_swap: True when the broker reports `supports_game_swap` for the
            running game, or when the room is already between two games.
    """
    if rom.id == session.get("rom_id"):
        return "current_game"
    if not on_station:
        return "not_on_this_station"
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
