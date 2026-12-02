import { createPinia, setActivePinia } from "pinia"
import { Notify } from "quasar"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  bulkUpdateCards,
  copyCard,
  createCard,
  getBoard,
  moveCard,
  updateCard,
} from "@/client/index.ts"
import { useBoardStore } from "@/stores/board.ts"

vi.mock("quasar", () => ({ Notify: { create: vi.fn() } }))
vi.mock("@/client/index.ts", () => ({
  bulkUpdateCards: vi.fn(),
  copyCard: vi.fn(),
  createCard: vi.fn(),
  getBoard: vi.fn(),
  moveCard: vi.fn(),
  updateCard: vi.fn(),
}))
vi.mock("@/services/apiClient", () => ({
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : "Request failed"),
}))

const BOARD = { id: 1, key: "b", name: "B", last_login: null, columns: [] }

describe("board store", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    vi.mocked(getBoard).mockResolvedValue({ data: BOARD } as never)
  })

  it("patch applies response locally, error reloads board and returns false", async () => {
    const card = { id: 5, column_id: 7, title: "t", prio: null }
    vi.mocked(getBoard).mockResolvedValue({
      data: { ...BOARD, columns: [{ id: 7, name: "c", cards: [card] }] },
    } as never)
    const store = useBoardStore()
    await store.loadBoard("b")
    vi.mocked(getBoard).mockClear()

    vi.mocked(updateCard).mockResolvedValue({ data: { ...card, prio: true } } as never)
    expect(await store.patchCard(5, { prio: true })).toBe(true)
    expect(updateCard).toHaveBeenCalledWith({ path: { card_id: 5 }, body: { prio: true } })
    expect(store.board?.columns[0]?.cards[0]?.prio).toBe(true)
    expect(getBoard).not.toHaveBeenCalled()

    vi.mocked(updateCard).mockRejectedValue(new Error("Not found"))
    expect(await store.patchCard(5, { prio: true })).toBe(false)
    expect(getBoard).toHaveBeenCalledTimes(1)
  })

  it("add / move / copy apply response locally without board reload", async () => {
    const a = { id: 1, column_id: 7, title: "a", is_backlog: false }
    const bl = { id: 2, column_id: 7, title: "bl", is_backlog: true }
    vi.mocked(getBoard).mockResolvedValue({
      data: {
        ...BOARD,
        columns: [
          { id: 7, name: "c", cards: [a, bl] },
          { id: 8, name: "d", cards: [] },
        ],
      },
    } as never)
    const store = useBoardStore()
    await store.loadBoard("b")
    vi.mocked(getBoard).mockClear()
    const ids = (i: number) => store.board?.columns[i]?.cards.map((c) => c.id)

    // new card goes before backlog
    vi.mocked(createCard).mockResolvedValue({ data: { ...a, id: 3, title: "n" } } as never)
    expect(await store.addCard(7, "n")).toBe(true)
    expect(ids(0)).toEqual([1, 3, 2])

    // move without position: out of source, appended to target
    vi.mocked(moveCard).mockResolvedValue({ data: { ...a, column_id: 8 } } as never)
    expect(await store.moveCardTo(1, 8)).toBe(true)
    expect([ids(0), ids(1)]).toEqual([[3, 2], [1]])

    // copy to other board: no local column, nothing added
    vi.mocked(copyCard).mockResolvedValue({ data: { ...a, id: 4, column_id: 99 } } as never)
    expect(await store.copyCardTo(1, 99)).toBe(true)
    expect([ids(0), ids(1)]).toEqual([[3, 2], [1]])
    expect(getBoard).not.toHaveBeenCalled()

    vi.mocked(moveCard).mockRejectedValue(new Error("Not found"))
    expect(await store.moveCardTo(1, 7, 0)).toBe(false)
    expect(getBoard).toHaveBeenCalledTimes(1)
  })

  it("bulk update sends selection and exits bulk mode", async () => {
    const store = useBoardStore()
    store.toggleBulk()
    store.toggleSelected(1)
    store.toggleSelected(2)
    store.toggleSelected(2)
    await store.bulkUpdate({ label_id: null })
    expect(bulkUpdateCards).toHaveBeenCalledWith({ body: { ids: [1], label_id: null } })
    expect(store.bulkMode).toBe(false)
    expect(store.selected.size).toBe(0)
  })

  it("bulk update without selection does nothing", async () => {
    const store = useBoardStore()
    store.toggleBulk()
    await store.bulkUpdate({ prio: true })
    expect(bulkUpdateCards).not.toHaveBeenCalled()
  })
})

describe("board store run / optimistic updates", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it("run notifies on error and always reloads board", async () => {
    vi.mocked(getBoard).mockResolvedValue({ data: BOARD } as never)
    const store = useBoardStore()
    await store.loadBoard("b")
    vi.mocked(getBoard).mockClear()

    expect(await store.run(async () => Promise.reject(new Error("Conflict")))).toBe(false)
    expect(Notify.create).toHaveBeenCalledWith({ type: "warning", message: "Conflict" })
    expect(await store.run(async () => Promise.resolve())).toBe(true)
    expect(getBoard).toHaveBeenCalledTimes(2)
  })

  it("sortCards without board is a no-op", async () => {
    const store = useBoardStore()
    expect(await store.sortCards("prio")).toBe(false)
    expect(getBoard).not.toHaveBeenCalled()
  })
})
