<script setup lang="ts">
// CollectionEditorsSection: the owner names the accounts that may edit a
// collection (add and remove games, rename, change the cover). Shown to the
// owner only. Accounts only: anonymous room guests never edit. The list is
// replaced as a whole, and read live by the backend on every write.
import { computed, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useSnackbar } from "@/composables/useSnackbar";
import { RButton, RIcon, RSelect } from "@/lib";
import collectionApi from "@/services/api/collection";
import storeAuth from "@/stores/auth";
import storeCollections, { type Collection } from "@/stores/collections";
import storeUsers from "@/stores/users";
import { errorMessage } from "@/utils/errorMessage";

const props = defineProps<{ collection: Collection }>();

const { t } = useI18n();
const snackbar = useSnackbar();
const auth = storeAuth();
const collectionsStore = storeCollections();
const usersStore = storeUsers();

const picked = ref<number[]>([]);
const saving = ref(false);
const usersFailed = ref(false);

const currentIds = computed(() =>
  (props.collection.editors ?? []).map((e) => e.user_id),
);

const dirty = computed(() => {
  const a = [...picked.value].sort();
  const b = [...currentIds.value].sort();
  return a.length !== b.length || a.some((v, i) => v !== b[i]);
});

// Enabled accounts other than the owner, plus anyone already an editor so a
// disabled account can still be removed.
const options = computed(() => {
  const known = new Map<number, string>();
  for (const e of props.collection.editors ?? []) {
    known.set(e.user_id, e.username);
  }
  for (const u of usersStore.allUsers) {
    if (u.enabled && u.id !== auth.user?.id) known.set(u.id, u.username);
  }
  return [...known].map(([value, title]) => ({ title, value }));
});

function snapshot(): void {
  picked.value = [...currentIds.value];
}

watch(() => [props.collection.id, currentIds.value.join(",")], snapshot);

onMounted(async () => {
  snapshot();
  try {
    await usersStore.ensureLoaded();
  } catch {
    usersFailed.value = true;
  }
});

async function save(): Promise<void> {
  if (!dirty.value || saving.value) return;
  saving.value = true;
  try {
    const { data } = await collectionApi.setCollectionEditors(
      props.collection.id,
      picked.value,
    );
    collectionsStore.updateCollection(data);
    snackbar.success(t("collection.editors-saved"), { icon: "mdi-check-bold" });
  } catch (err) {
    snackbar.error(errorMessage(err, t("collection.editors-failed")), {
      icon: "mdi-close-circle",
    });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section class="r-coll-editors">
    <header class="r-section-head">
      <RIcon icon="mdi-account-edit-outline" size="14" />
      <span>{{ t("collection.editors") }}</span>
    </header>
    <p class="r-coll-editors__hint">{{ t("collection.editors-hint") }}</p>
    <p v-if="usersFailed" class="r-coll-editors__hint" role="alert">
      {{ t("collection.editors-users-failed") }}
    </p>
    <RSelect
      v-model="picked"
      multiple
      searchable
      chips
      variant="outlined"
      density="comfortable"
      hide-details
      :label="t('collection.editors')"
      :items="options"
      :disabled="saving"
    />
    <div v-if="dirty" class="r-coll-editors__actions">
      <RButton variant="text" :disabled="saving" @click="snapshot">
        {{ t("common.discard") }}
      </RButton>
      <RButton
        class="r-coll-editors__save"
        variant="flat"
        color="primary"
        prepend-icon="mdi-check"
        :loading="saving"
        @click="save"
      >
        {{ t("common.apply") }}
      </RButton>
    </div>
  </section>
</template>

<style scoped>
.r-coll-editors {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.r-coll-editors__hint {
  margin: 0;
  font-size: var(--r-font-size-sm);
  color: var(--r-color-fg-secondary);
}
.r-coll-editors__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
