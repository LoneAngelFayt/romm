import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import collectionApi from "@/services/api/collection";
import storeAuth from "@/stores/auth";
import storeUsers from "@/stores/users";
import { collectionFixture } from "@/utils/collection.fixtures";
import { userFixture } from "@/utils/user.fixtures";
import CollectionEditorsSection from "./CollectionEditorsSection.vue";

vi.mock("vue-i18n");
vi.mock("@/services/api/collection", () => ({
  default: { setCollectionEditors: vi.fn() },
}));
vi.mock("@/composables/useSnackbar", () => ({
  useSnackbar: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const RSelect = {
  props: ["modelValue", "items"],
  emits: ["update:modelValue"],
  template: `<div><span v-for="i in items" :key="i.value" class="opt">{{ i.title }}</span><button class="pick" @click="$emit('update:modelValue', [...modelValue, 3])" /></div>`,
};
const RButton = {
  template: `<button><slot /></button>`,
};

describe("CollectionEditorsSection", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    storeAuth().setCurrentUser(userFixture({ id: 1 }));
    storeUsers().allUsers = [
      userFixture({ id: 1, username: "owner" }),
      userFixture({ id: 2, username: "ann" }),
      userFixture({ id: 3, username: "bob" }),
      userFixture({ id: 4, username: "off", enabled: false }),
    ];
  });

  it("offers enabled accounts other than the owner", async () => {
    const wrapper = mount(CollectionEditorsSection, {
      props: { collection: collectionFixture({ id: 5 }) },
      global: { stubs: { RSelect, RButton, RIcon: true } },
    });
    await flushPromises();
    expect(wrapper.findAll(".opt").map((o) => o.text())).toEqual([
      "ann",
      "bob",
    ]);
  });

  it("saves the whole list through the editors route", async () => {
    vi.mocked(collectionApi.setCollectionEditors).mockResolvedValue({
      data: collectionFixture({ id: 5 }),
    } as never);
    const wrapper = mount(CollectionEditorsSection, {
      props: {
        collection: collectionFixture({
          id: 5,
          editors: [{ user_id: 2, username: "ann" }],
        }),
      },
      global: { stubs: { RSelect, RButton, RIcon: true } },
    });
    await flushPromises();
    await wrapper.get(".pick").trigger("click");
    await wrapper.get(".r-coll-editors__save").trigger("click");
    await flushPromises();
    expect(collectionApi.setCollectionEditors).toHaveBeenCalledWith(5, [2, 3]);
  });
});
