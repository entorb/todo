import { flushPromises } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { VueDraggable } from "vue-draggable-plus"
import { mountApp, seedBoard } from "@/__tests__/mount.ts"
import { createCard, moveCard, updateColumn } from "@/client/index.ts"
import BoardColumn from "@/components/BoardColumn.vue"
import { useBoardStore } from "@/stores/board.ts"

vi.mock("@/client/index.ts")

const COLUMN = {
  id: 7,
  name: "Todo",
  cards: [
    { id: 1, column_id: 7, title: "open", date_completed: null },
    { id: 2, column_id: 7, title: "done", date_completed: "2026-01-01" },
  ],
}

function setup(isOwner = true) {
  seedBoard({ id: 1, key: "b", is_owner: isOwner, columns: [COLUMN] })
  return mountApp(BoardColumn, { column: COLUMN })
}

describe("BoardColumn", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it("renders cards and closed/total count", () => {
    const { wrapper } = setup()
    expect(wrapper.findAll("[data-card-id]")).toHaveLength(2)
    expect(wrapper.text()).toContain("1/2")
    expect((wrapper.vm as unknown as { labelStats: unknown }).labelStats).toEqual([])
  })

  it("groups closed/total by label, unlabeled last", () => {
    const column = {
      ...COLUMN,
      cards: [
        { id: 1, column_id: 7, title: "a", date_completed: null },
        { id: 2, column_id: 7, title: "b", date_completed: "2026-01-01", label_id: 3 },
        { id: 3, column_id: 7, title: "c", date_completed: null, label_id: 3 },
      ],
    }
    seedBoard({ id: 1, key: "b", is_owner: true, columns: [column] })
    useBoardStore().labels = [{ id: 3, name: "Work", color: "#f00" }]
    const { wrapper } = mountApp(BoardColumn, { column })
    const vm = wrapper.vm as unknown as { labelStats: unknown }
    expect(vm.labelStats).toEqual([
      { name: "Work", closed: 1, total: 2 },
      { name: "no label", closed: 0, total: 1 },
    ])
  })

  it("backlog cards in collapsed section, not in draggable list or counts", () => {
    const column = {
      ...COLUMN,
      cards: [...COLUMN.cards, { id: 3, column_id: 7, title: "later", is_backlog: true }],
    }
    seedBoard({ id: 1, key: "b", is_owner: true, columns: [column] })
    const { wrapper } = mountApp(BoardColumn, { column })
    expect(wrapper.findComponent(VueDraggable).findAll("[data-card-id]")).toHaveLength(2)
    expect(wrapper.text()).toContain("1/2")
    expect(wrapper.text()).toContain("Backlog (1)")
    expect(wrapper.text()).not.toContain("later")
  })

  it("owner can rename, non-owner cannot", async () => {
    const { wrapper } = setup()
    await wrapper.find('[aria-label="Column name"]').setValue(" Doing ")
    wrapper.findComponent({ name: "QInput" }).vm.$emit("blur")
    expect(updateColumn).toHaveBeenCalledWith({ path: { column_id: 7 }, body: { name: "Doing" } })

    const { wrapper: guest } = setup(false)
    expect(guest.find('[aria-label="Column name"]').attributes("readonly")).toBeDefined()
    expect(guest.find('[aria-label="Delete column"]').exists()).toBe(false)
  })

  it("adds trimmed card on enter, ignores blank", async () => {
    const { wrapper } = setup()
    const input = wrapper.find('[aria-label="Add a card"]')
    await input.setValue("   ")
    await input.trigger("keydown", { key: "Enter" })
    expect(createCard).not.toHaveBeenCalled()

    await input.setValue(" Milk ")
    await input.trigger("keydown", { key: "Enter" })
    await flushPromises()
    expect(createCard).toHaveBeenCalledWith({ body: { column_id: 7, title: "Milk" } })
    expect((input.element as HTMLInputElement).value).toBe("")
  })

  it("drop persists position only when moved", () => {
    const { wrapper } = setup()
    const list = { dataset: { columnId: "7" } }
    const drop = (to: object, oldIndex: number, newIndex: number) =>
      wrapper.findComponent(VueDraggable).vm.$emit("end", {
        item: { dataset: { cardId: "1" } },
        from: list,
        to,
        oldIndex,
        newIndex,
      })

    drop(list, 0, 0)
    expect(moveCard).not.toHaveBeenCalled()
    drop(list, 0, 1)
    expect(moveCard).toHaveBeenLastCalledWith({
      path: { card_id: 1 },
      body: { column_id: 7, position: 1, is_backlog: undefined },
    })
    // into backlog: position after the other active card
    drop({ dataset: { columnId: "7", backlog: "1" } }, 0, 0)
    expect(moveCard).toHaveBeenLastCalledWith({
      path: { card_id: 1 },
      body: { column_id: 7, position: 1, is_backlog: true },
    })
    drop({ dataset: { columnId: "8" } }, 0, 0)
    expect(moveCard).toHaveBeenLastCalledWith({
      path: { card_id: 1 },
      body: { column_id: 8, position: 0, is_backlog: undefined },
    })
  })
})
