// The in-session game picker's list: the chosen collection's games, read live.
//
// Nothing is cached beyond the collection id. The list is fetched when the
// picker opens, when the tab regains focus, every REFRESH_MS while it is open,
// and whenever `collection:updated` names the chosen collection, so a game an
// editor adds in another tab or through the API shows up without a reload.
import { useEventListener, useIntervalFn } from "@vueuse/core";
import { computed, ref, watch, type Ref } from "vue";
import { useSocketEvent } from "@/composables/useSocketEvent";
import { useUserLocalStorage } from "@/composables/useUserLocalStorage";
import streamingApi, {
  type CollectionUpdated,
  type SwapCandidate,
} from "@/services/api/streaming";

export const SWAP_REFRESH_MS = 30_000;

interface Claim {
  platform: string;
  container: string | null;
  claimedAt: string | null;
}

export function useGameSwapCandidates(
  open: Ref<boolean>,
  claim: () => Claim | null,
) {
  // Only the id is remembered, never the list.
  const collectionId = useUserLocalStorage<number | null>(
    "romm:v2:stream:swap-collection",
    null,
    {
      // The default is null, which would pick a string serializer.
      serializer: {
        read: (raw) => {
          const id = Number(raw);
          return Number.isInteger(id) && id > 0 ? id : null;
        },
        write: (id) => (id === null ? "" : String(id)),
      },
    },
  );
  const candidates = ref<SwapCandidate[]>([]);
  const loading = ref(false);
  const failed = ref(false);

  // A late answer for a collection the host has since left must not land.
  let generation = 0;

  async function refresh(): Promise<void> {
    const held = claim();
    const id = collectionId.value;
    if (!held || id === null) {
      candidates.value = [];
      return;
    }
    const mine = ++generation;
    loading.value = true;
    try {
      const { data } = await streamingApi.swapCandidates(
        held.platform,
        id,
        held.container,
        held.claimedAt,
      );
      if (mine !== generation) return;
      candidates.value = data.candidates;
      failed.value = false;
    } catch {
      if (mine !== generation) return;
      failed.value = true;
    } finally {
      if (mine === generation) loading.value = false;
    }
  }

  // Opening and picking another collection both read afresh.
  watch(
    [open, collectionId],
    ([isOpen]) => {
      if (isOpen) void refresh();
    },
    { immediate: true },
  );

  useEventListener(window, "focus", () => {
    if (open.value) void refresh();
  });

  useIntervalFn(() => {
    if (open.value && !document.hidden) void refresh();
  }, SWAP_REFRESH_MS);

  useSocketEvent<CollectionUpdated>("collection:updated", (payload) => {
    if (open.value && payload.collection_id === collectionId.value) {
      void refresh();
    }
  });

  const swappable = computed(() => candidates.value.filter((c) => c.swappable));

  return { collectionId, candidates, swappable, loading, failed, refresh };
}
