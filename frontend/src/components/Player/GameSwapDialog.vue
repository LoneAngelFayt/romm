<script setup lang="ts">
// The in-session game picker: choose a collection, then a game from it, and the
// host's room switches to that game without anyone leaving the page. Games the
// room cannot swap to stay listed, disabled, with the reason.
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useGameSwapCandidates } from "@/composables/useGameSwapCandidates";
import { RButton, RDialog, RSelect } from "@/lib";
import type { SwapCandidate } from "@/services/api/streaming";
import storeCollections from "@/stores/collections";

const props = defineProps<{
  platform: string;
  container: string | null;
  claimedAt: string | null;
  /** A swap is running, so the picker takes no second one. */
  busy?: boolean;
}>();

const open = defineModel<boolean>({ required: true });
const emit = defineEmits<{ (e: "swap", romId: number): void }>();

const { t } = useI18n();
const collectionsStore = storeCollections();
const selected = ref<number | null>(null);

onMounted(() => {
  if (collectionsStore.allCollections.length === 0) {
    void collectionsStore.fetchCollections();
  }
});

const { collectionId, candidates, swappable, loading, failed } =
  useGameSwapCandidates(open, () => ({
    platform: props.platform,
    container: props.container,
    claimedAt: props.claimedAt,
  }));

const collectionItems = computed(() =>
  collectionsStore.allCollections
    .filter((c) => !c.is_favorite)
    .map((c) => ({ title: c.name, value: c.id })),
);

const REASONS: Record<string, string> = {
  current_game: "play.swap-reason-current",
  not_on_this_station: "play.swap-reason-station",
  emulator_cannot_swap: "play.swap-reason-emulator",
};

function reasonText(reason: string | null | undefined): string {
  return reason && REASONS[reason] ? t(REASONS[reason]!) : (reason ?? "");
}

// The current game is not a choice at all, only the rest are listed.
const listed = computed(() =>
  candidates.value.filter((c) => c.reason !== "current_game"),
);

const gameItems = computed(() =>
  listed.value.map((c: SwapCandidate) => ({
    title: c.swappable ? c.name : `${c.name} (${reasonText(c.reason)})`,
    value: c.rom_id,
    disabled: !c.swappable,
  })),
);

// The whole picker is off when the emulator cannot swap, with its reason.
const pickerReason = computed(() => {
  const refused = listed.value.find((c) => c.reason === "emulator_cannot_swap");
  return refused ? reasonText(refused.reason) : "";
});

// The pick falls away if a refresh dropped or disabled it.
const pick = computed({
  get: () =>
    selected.value !== null &&
    swappable.value.some((c) => c.rom_id === selected.value)
      ? selected.value
      : null,
  set: (v: number | null) => {
    selected.value = v;
  },
});

// With a single candidate there is nothing to be random about.
const randomEnabled = computed(
  () => swappable.value.length > 1 && !pickerReason.value && !props.busy,
);

function pickRandom(): void {
  const pool = swappable.value;
  if (pool.length < 2) return;
  const choice = pool[Math.floor(Math.random() * pool.length)]!;
  // Picks, never swaps: the host still confirms, since a swap ends the game.
  selected.value = choice.rom_id;
}

function confirm(): void {
  if (pick.value === null || props.busy) return;
  emit("swap", pick.value);
}
</script>

<template>
  <RDialog v-model="open" width="480" cancelable :cancel-disabled="busy">
    <template #header>
      <span>{{ t("play.swap-game-title") }}</span>
    </template>
    <template #content>
      <p class="r-swap__text">{{ t("play.swap-game-text") }}</p>
      <RSelect
        v-model="collectionId"
        variant="outlined"
        density="comfortable"
        prepend-inner-icon="mdi-bookmark-box-multiple-outline"
        hide-details
        :label="t('play.swap-collection')"
        :items="collectionItems"
        :disabled="busy"
      />
      <p v-if="pickerReason" class="r-swap__reason" role="alert">
        {{ pickerReason }}
      </p>
      <p v-else-if="failed" class="r-swap__reason" role="alert">
        {{ t("play.swap-candidates-failed") }}
      </p>
      <RSelect
        v-model="pick"
        class="r-swap__games"
        variant="outlined"
        density="comfortable"
        prepend-inner-icon="mdi-gamepad-variant-outline"
        hide-details
        :label="t('play.swap-game')"
        :items="gameItems"
        :loading="loading"
        :disabled="collectionId === null || !!pickerReason || busy"
      />
    </template>
    <template #footer>
      <RButton
        class="r-swap__random"
        variant="outlined"
        prepend-icon="mdi-dice-multiple-outline"
        :disabled="!randomEnabled"
        @click="pickRandom"
      >
        {{ t("play.swap-random") }}
      </RButton>
      <RButton
        class="r-swap__confirm"
        color="primary"
        variant="flat"
        :loading="busy"
        :disabled="pick === null || !!pickerReason"
        @click="confirm"
      >
        {{ t("play.swap-game-confirm") }}
      </RButton>
    </template>
  </RDialog>
</template>

<style scoped>
.r-swap__text {
  margin: 0 0 12px;
  font-size: var(--r-font-size-sm);
  color: var(--r-color-fg-secondary);
  line-height: 1.5;
}
.r-swap__games {
  margin-top: 12px;
}
.r-swap__reason {
  margin: 8px 0 0;
  font-size: var(--r-font-size-sm);
  color: var(--r-color-fg-secondary);
}
</style>
