<script setup lang="ts">
import { useDialogPluginComponent } from "quasar"
import { computed, ref, watch } from "vue"

import { type CardPublic, cleanupCards } from "@/client/index.ts"
import { useBoardStore } from "@/stores/board.ts"

type Action = "keep" | "backlog" | "delete"
type Preset = "default" | "2w" | "all"

const props = defineProps<{ boardId: number }>()
defineEmits<{ ok: [payload?: unknown]; hide: [] }>()
const DAY_MS = 86_400_000
const COMPLETED_CUTOFF_DAYS = 14
const ACTIONS = [
  { value: "keep", icon: "push_pin", color: "grey-7", label: "Keep" },
  { value: "backlog", icon: "inventory_2", color: "primary", label: "Backlog" },
  { value: "delete", icon: "delete", color: "negative", label: "Delete" },
] as const

const dialog = useDialogPluginComponent()
const { onDialogHide, onDialogOK, onDialogCancel } = dialog
const store = useBoardStore()

const allCards = computed(() => (store.board?.columns ?? []).flatMap((c) => c.cards))
const grouped = computed(() =>
  (store.board?.columns ?? [])
    .filter((c) => c.cards.length > 0)
    .map((c) => [c.name, c.cards] as const),
)

/** Age in ms, dates are naive UTC. */
function ageMs(date: string): number {
  return Date.now() - Date.parse(`${date}Z`)
}

const ageDays = (date: string) => Math.floor(ageMs(date) / DAY_MS)

function presetAction(preset: Preset, card: CardPublic): Action {
  if (card.is_revive) return "keep"
  const done = card.date_completed != null
  if (preset === "all") return "delete"
  if (preset === "2w") {
    return done && ageMs(card.date_completed ?? "") > COMPLETED_CUTOFF_DAYS * DAY_MS ? "delete" : "keep"
  }
  if (done) return "delete"
  return card.is_backlog || card.prio === true ? "keep" : "backlog"
}

const preset = ref<Preset>("default")
const choice = ref<Record<number, Action>>({})
watch(
  preset,
  (p) => {
    choice.value = Object.fromEntries(allCards.value.map((c) => [c.id, presetAction(p, c)]))
  },
  { immediate: true },
)
// board refresh while open: keep user choices, add new cards, drop removed ones
watch(allCards, (cards) => {
  choice.value = Object.fromEntries(
    cards.map((c) => [c.id, choice.value[c.id] ?? presetAction(preset.value, c)]),
  )
})

function options(card: CardPublic) {
  const opts = card.is_backlog ? ACTIONS.filter((a) => a.value !== "backlog") : ACTIONS
  return opts.map((a) => ({
    value: a.value,
    icon: a.icon,
    attrs: { "aria-label": `${a.label} ${card.title}` },
  }))
}

function toggleColor(cardId: number): string {
  return ACTIONS.find((a) => a.value === choice.value[cardId])?.color ?? "grey-7"
}

const idsOf = (action: Action) =>
  Object.entries(choice.value)
    .filter(([, a]) => a === action)
    .map(([id]) => Number(id))
const deleteIds = computed(() => idsOf("delete"))
const backlogIds = computed(() => idsOf("backlog"))
const hasReviveReset = computed(() =>
  allCards.value.some((c) => c.is_revive && c.date_completed != null),
)

async function apply() {
  const ok = await store.run(() =>
    cleanupCards({
      path: { board_id: props.boardId },
      body: { delete_ids: deleteIds.value, backlog_ids: backlogIds.value },
    }),
  )
  if (ok) onDialogOK()
}
</script>

<template>
  <q-dialog
    :ref="dialog.dialogRef"
    @hide="onDialogHide"
  >
    <q-card style="min-width: 320px; max-width: 90vw">
      <q-card-section class="text-h6">
        Cleanup
      </q-card-section>
      <q-card-section class="column q-gutter-sm">
        <q-btn-toggle
          v-model="preset"
          spread
          no-caps
          :options="[
            { label: 'Sweep', value: 'default' },
            { label: 'Completed > 2 weeks', value: '2w' },
            { label: 'Delete All', value: 'all' },
          ]"
        />
        <div class="text-caption text-grey-7">
          Per card:
          <q-icon name="push_pin" /> keep,
          <q-icon name="inventory_2" /> backlog,
          <q-icon name="delete" /> delete. Completed revive cards are reset.
        </div>
      </q-card-section>
      <q-card-section
        class="scroll"
        style="max-height: 50vh"
      >
        <div v-if="allCards.length === 0">
          No cards.
        </div>
        <div
          v-for="[name, cards] in grouped"
          :key="name"
          class="q-mb-sm"
        >
          <div class="text-weight-bold">
            {{ name }}
          </div>
          <div
            v-for="card in cards"
            :key="card.id"
            class="row items-center no-wrap"
          >
            <q-btn-toggle
              v-model="choice[card.id]"
              dense
              flat
              size="sm"
              :toggle-color="toggleColor(card.id)"
              :options="options(card)"
            />
            <span
              class="ellipsis col q-ml-sm"
              :class="{ 'text-strike': card.date_completed != null }"
            >{{ card.title }}</span>
            <span class="text-caption text-grey-7 q-ml-sm">{{ ageDays(card.date_created) }}d</span>
          </div>
        </div>
      </q-card-section>
      <q-card-actions align="right">
        <span class="text-caption text-grey-7 q-mr-auto q-ml-sm">
          {{ backlogIds.length }} → backlog, {{ deleteIds.length }} delete
        </span>
        <q-btn
          type="button"
          flat
          label="Cancel"
          @click="onDialogCancel"
        />
        <q-btn
          type="button"
          color="primary"
          label="Apply"
          :disable="deleteIds.length === 0 && backlogIds.length === 0 && !hasReviveReset"
          @click="apply"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>
