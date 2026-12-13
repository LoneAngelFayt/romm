import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import storeCollections from "@/stores/collections";
import { collectionFixture } from "@/utils/collection.fixtures";
import GameSwapDialog from "./GameSwapDialog.vue";

const state = vi.hoisted(() => ({ candidates: [] as unknown[] }));

vi.mock("vue-i18n");
vi.mock("@/composables/useGameSwapCandidates", async () => {
  const { ref, computed } = await import("vue");
  return {
    useGameSwapCandidates: () => {
      const candidates = computed(() => state.candidates as never[]);
      return {
        collectionId: ref(7),
        candidates,
        swappable: computed(() =>
          (state.candidates as { swappable: boolean }[]).filter(
            (c) => c.swappable,
          ),
        ),
        loading: ref(false),
        failed: ref(false),
        refresh: vi.fn(),
      };
    },
  };
});

const RDialog = {
  props: ["modelValue"],
  template: `<div><slot name="content" /><slot name="footer" /></div>`,
};
const RSelect = {
  props: ["modelValue", "items", "disabled", "label"],
  emits: ["update:modelValue"],
  template: `<div :class="label === 'play.swap-game' ? 'games' : 'colls'"><button v-for="i in items" :key="i.value" class="item" :disabled="i.disabled" @click="$emit('update:modelValue', i.value)">{{ i.title }}</button></div>`,
};
const RButton = {
  props: ["disabled", "loading"],
  template: `<button :disabled="disabled"><slot /></button>`,
};

function cand(id: number, extra: Record<string, unknown> = {}) {
  return {
    rom_id: id,
    name: `Game ${id}`,
    platform: "snes",
    swappable: true,
    reason: null,
    ...extra,
  };
}

function mountDialog() {
  return mount(GameSwapDialog, {
    props: {
      modelValue: true,
      platform: "snes",
      container: "c1",
      claimedAt: "t1",
    },
    global: { stubs: { RDialog, RSelect, RButton } },
  });
}

describe("GameSwapDialog", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    storeCollections().allCollections = [collectionFixture({ id: 7 })];
    state.candidates = [];
  });

  it("disables Random with a single candidate", async () => {
    state.candidates = [
      cand(1, { swappable: false, reason: "current_game" }),
      cand(2),
    ];
    const wrapper = mountDialog();
    await flushPromises();
    expect(wrapper.get(".r-swap__random").attributes("disabled")).toBeDefined();
  });

  it("enables Random with two or more candidates and only picks", async () => {
    state.candidates = [cand(2), cand(3)];
    const wrapper = mountDialog();
    await flushPromises();
    const random = wrapper.get(".r-swap__random");
    expect(random.attributes("disabled")).toBeUndefined();
    await random.trigger("click");
    expect(wrapper.emitted("swap")).toBeUndefined();
    await wrapper.get(".r-swap__confirm").trigger("click");
    expect(wrapper.emitted("swap")).toHaveLength(1);
  });

  it("leaves out the current game and disables refused ones with the reason", async () => {
    state.candidates = [
      cand(1, { swappable: false, reason: "current_game" }),
      cand(2, { swappable: false, reason: "not_on_this_station" }),
      cand(3),
    ];
    const wrapper = mountDialog();
    await flushPromises();
    const items = wrapper.findAll(".games .item");
    expect(items).toHaveLength(2);
    expect(items[0]!.text()).toContain("play.swap-reason-station");
    expect(items[0]!.attributes("disabled")).toBeDefined();
    expect(items[1]!.attributes("disabled")).toBeUndefined();
  });

  it("is off with a reason when the emulator cannot swap", async () => {
    state.candidates = [
      cand(2, { swappable: false, reason: "emulator_cannot_swap" }),
    ];
    const wrapper = mountDialog();
    await flushPromises();
    expect(wrapper.text()).toContain("play.swap-reason-emulator");
    expect(wrapper.get(".r-swap__random").attributes("disabled")).toBeDefined();
    expect(
      wrapper.get(".r-swap__confirm").attributes("disabled"),
    ).toBeDefined();
  });

  it("emits the chosen game once confirmed", async () => {
    state.candidates = [cand(2), cand(3)];
    const wrapper = mountDialog();
    await flushPromises();
    await wrapper.findAll(".games .item")[1]!.trigger("click");
    await wrapper.get(".r-swap__confirm").trigger("click");
    expect(wrapper.emitted("swap")![0]).toEqual([3]);
  });
});
