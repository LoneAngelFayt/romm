import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, ref, type Ref } from "vue";
import {
  SWAP_REFRESH_MS,
  useGameSwapCandidates,
} from "./useGameSwapCandidates";

const mocks = vi.hoisted(() => ({
  swapCandidates: vi.fn(),
  handlers: {} as Record<string, (payload: unknown) => void>,
}));

vi.mock("@/services/api/streaming", () => ({
  default: { swapCandidates: mocks.swapCandidates },
}));
vi.mock("@/composables/useSocketEvent", () => ({
  useSocketEvent: (event: string, handler: (payload: unknown) => void) => {
    mocks.handlers[event] = handler;
  },
}));

function candidate(id: number, extra: Record<string, unknown> = {}) {
  return {
    rom_id: id,
    name: `Game ${id}`,
    platform: "snes",
    swappable: true,
    reason: null,
    ...extra,
  };
}

function setup(open: Ref<boolean>) {
  let api!: ReturnType<typeof useGameSwapCandidates>;
  mount(
    defineComponent({
      setup() {
        api = useGameSwapCandidates(open, () => ({
          platform: "snes",
          container: "c1",
          claimedAt: "t1",
        }));
        return () => null;
      },
    }),
  );
  return api;
}

describe("useGameSwapCandidates", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("romm:v2:stream:swap-collection", "7");
    mocks.swapCandidates.mockReset();
    mocks.swapCandidates.mockResolvedValue({
      data: { collection_id: 7, collection_name: "Night", candidates: [] },
    });
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("fetches when the picker opens, not while it is closed", async () => {
    const open = ref(false);
    setup(open);
    await flushPromises();
    expect(mocks.swapCandidates).not.toHaveBeenCalled();
    open.value = true;
    await flushPromises();
    expect(mocks.swapCandidates).toHaveBeenCalledTimes(1);
    expect(mocks.swapCandidates).toHaveBeenCalledWith("snes", 7, "c1", "t1");
  });

  it("re-fetches on collection:updated for its own collection only", async () => {
    setup(ref(true));
    await flushPromises();
    mocks.swapCandidates.mockClear();
    mocks.handlers["collection:updated"]!({ collection_id: 99 });
    await flushPromises();
    expect(mocks.swapCandidates).not.toHaveBeenCalled();
    mocks.handlers["collection:updated"]!({ collection_id: 7 });
    await flushPromises();
    expect(mocks.swapCandidates).toHaveBeenCalledTimes(1);
  });

  it("re-fetches when the tab regains focus", async () => {
    setup(ref(true));
    await flushPromises();
    mocks.swapCandidates.mockClear();
    window.dispatchEvent(new Event("focus"));
    await flushPromises();
    expect(mocks.swapCandidates).toHaveBeenCalledTimes(1);
  });

  it("re-fetches every 30 s while open and stops when closed", async () => {
    const open = ref(true);
    setup(open);
    await flushPromises();
    mocks.swapCandidates.mockClear();
    await vi.advanceTimersByTimeAsync(SWAP_REFRESH_MS);
    expect(mocks.swapCandidates).toHaveBeenCalledTimes(1);
    open.value = false;
    await flushPromises();
    await vi.advanceTimersByTimeAsync(SWAP_REFRESH_MS * 2);
    expect(mocks.swapCandidates).toHaveBeenCalledTimes(1);
  });

  it("shows a game added after the first read", async () => {
    mocks.swapCandidates.mockResolvedValueOnce({
      data: { candidates: [candidate(1)] },
    });
    const api = setup(ref(true));
    await flushPromises();
    expect(api.candidates.value).toHaveLength(1);
    mocks.swapCandidates.mockResolvedValueOnce({
      data: { candidates: [candidate(1), candidate(2)] },
    });
    mocks.handlers["collection:updated"]!({ collection_id: 7 });
    await flushPromises();
    expect(api.candidates.value.map((c) => c.rom_id)).toEqual([1, 2]);
  });

  it("remembers only the collection id, never the list", async () => {
    mocks.swapCandidates.mockResolvedValue({
      data: { candidates: [candidate(1)] },
    });
    setup(ref(true));
    await flushPromises();
    const stored = Object.values(localStorage).join("|");
    expect(stored).not.toContain("Game 1");
  });
});
