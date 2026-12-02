import { flushPromises, type VueWrapper } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { button, dialogOk, mountApp, seedBoard } from "@/__tests__/mount.ts"
import {
  cleanupCards,
  createBoard,
  createLabel,
  deleteLabel,
  exportBoard,
  listBoards,
  listLabels,
  updateBoard,
  updateLabel,
} from "@/client/index.ts"
import BoardEditDialog from "@/components/dialogs/BoardEditDialog.vue"
import CleanupDialog from "@/components/dialogs/CleanupDialog.vue"
import ExportDialog from "@/components/dialogs/ExportDialog.vue"
import LabelEditorDialog from "@/components/dialogs/LabelEditorDialog.vue"
import LabelPickerDialog from "@/components/dialogs/LabelPickerDialog.vue"
import ManageLabelsDialog from "@/components/dialogs/ManageLabelsDialog.vue"
import MoveCopyDialog from "@/components/dialogs/MoveCopyDialog.vue"
import { useBoardStore } from "@/stores/board.ts"
import { copyHtml, copyText } from "@/utils/clipboard.ts"

vi.mock("@/client/index.ts")
vi.mock("@/utils/clipboard.ts")

const LABELS = [
  { id: 3, name: "Work", color: "#ff0000" },
  { id: 4, name: "Home", color: "#00ff00" },
]

async function submit(wrapper: VueWrapper) {
  await wrapper.find("form").trigger("submit")
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe("BoardEditDialog", () => {
  it("requires name, creates board with lowercased name as default key", async () => {
    vi.mocked(createBoard).mockResolvedValue({ data: { key: "my board" } } as never)
    const { wrapper } = mountApp(BoardEditDialog, { title: "New Board" })
    await submit(wrapper)
    expect(wrapper.text()).toContain("Board name is required")
    expect(createBoard).not.toHaveBeenCalled()

    await wrapper.findAll("input")[0]?.setValue(" My Board ")
    await submit(wrapper)
    expect(createBoard).toHaveBeenCalledWith({ body: { name: "My Board", key: "my board" } })
    expect(wrapper.emitted("ok")).toEqual([["my board"]])
  })

  it("renames existing board, shows server error", async () => {
    vi.mocked(updateBoard).mockRejectedValue(new Error("Key exists"))
    const { wrapper } = mountApp(BoardEditDialog, {
      title: "Rename",
      boardId: 1,
      name: "A",
      boardKey: "a",
    })
    await submit(wrapper)
    expect(updateBoard).toHaveBeenCalledWith({
      path: { board_id: 1 },
      body: { name: "A", key: "a" },
    })
    expect(wrapper.text()).toContain("Key exists")
    expect(wrapper.emitted("ok")).toBeUndefined()
  })
})

describe("LabelEditorDialog", () => {
  it("validates hex color, saves normalized color", async () => {
    const { wrapper } = mountApp(LabelEditorDialog)
    const [name, color] = wrapper.findAll("input")
    await name?.setValue("Urgent")
    await color?.setValue("red")
    await submit(wrapper)
    expect(wrapper.text()).toContain("Color must be hex")

    await color?.setValue(" #FF8800 ")
    await submit(wrapper)
    expect(createLabel).toHaveBeenCalledWith({ body: { name: "Urgent", color: "#ff8800" } })
    expect(wrapper.emitted("ok")).toHaveLength(1)
  })

  it("updates existing label", async () => {
    const { wrapper } = mountApp(LabelEditorDialog, { label: LABELS[0] })
    await submit(wrapper)
    expect(updateLabel).toHaveBeenCalledWith({
      path: { label_id: 3 },
      body: { name: "Work", color: "#ff0000" },
    })
  })
})

describe("LabelPickerDialog", () => {
  it("returns label id or null", async () => {
    useBoardStore().labels = LABELS
    const { wrapper } = mountApp(LabelPickerDialog)
    await button(wrapper, "Home").trigger("click")
    await button(wrapper, "Remove label").trigger("click")
    expect(wrapper.emitted("ok")).toEqual([[4], [null]])
  })
})

describe("ManageLabelsDialog", () => {
  it("delete and edit reload labels", async () => {
    seedBoard({ id: 1, key: "b", columns: [] })
    useBoardStore().labels = LABELS
    vi.mocked(listLabels).mockResolvedValue({ data: [] } as never)
    const { wrapper } = mountApp(ManageLabelsDialog)
    dialogOk(wrapper.vm.$q)

    await wrapper.findAll('[aria-label="Delete label"]')[1]?.trigger("click")
    await flushPromises()
    expect(deleteLabel).toHaveBeenCalledWith({ path: { label_id: 4 } })
    expect(listLabels).toHaveBeenCalledTimes(1)

    await button(wrapper, "Create New Label").trigger("click")
    await flushPromises()
    expect(listLabels).toHaveBeenCalledTimes(2)
  })
})

describe("MoveCopyDialog", () => {
  const BOARDS = [
    {
      id: 2,
      name: "Other",
      columns: [
        { id: 20, name: "Backlog" },
        { id: 21, name: "Done" },
      ],
    },
    { id: 3, name: "Empty", columns: [] },
    { id: 1, name: "Current", columns: [{ id: 10, name: "Todo" }] },
  ]

  it("lists current board first, skips empty boards, preselects same column name", async () => {
    useBoardStore().board = { id: 1 } as never
    vi.mocked(listBoards).mockResolvedValue({ data: BOARDS } as never)
    const { wrapper } = mountApp(MoveCopyDialog, { mode: "move", sourceColumnName: "Done" })
    await flushPromises()
    const [board, column] = wrapper.findAllComponents({ name: "QSelect" })
    expect(board?.props("options")).toEqual([
      { label: "Current", value: 1 },
      { label: "Other", value: 2 },
    ])
    // current board has no "Done" column -> first column
    expect(column?.props("modelValue")).toBe(10)

    board?.vm.$emit("update:modelValue", 2)
    await flushPromises()
    expect(column?.props("modelValue")).toBe(21)
    await button(wrapper, "Move").trigger("click")
    expect(wrapper.emitted("ok")).toEqual([[21]])
  })
})

describe("ExportDialog", () => {
  it("copies html as html, other formats as text", async () => {
    vi.mocked(exportBoard).mockResolvedValue({ data: { text: "x" } } as never)
    const { wrapper } = mountApp(ExportDialog, { boardId: 1 })
    await button(wrapper, "Copy").trigger("click")
    await flushPromises()
    expect(exportBoard).toHaveBeenCalledWith({
      path: { board_id: 1 },
      query: { fmt: "txt", completed_only: true },
    })
    expect(copyText).toHaveBeenCalledWith("x")
    expect(wrapper.emitted("ok")).toHaveLength(1)

    await button(wrapper, "HTML").trigger("click")
    await button(wrapper, "Copy").trigger("click")
    await flushPromises()
    expect(copyHtml).toHaveBeenCalledWith("x")
  })

  it("stays open on error", async () => {
    vi.mocked(exportBoard).mockRejectedValue(new Error("boom"))
    const { wrapper } = mountApp(ExportDialog, { boardId: 1 })
    await button(wrapper, "Copy").trigger("click")
    await flushPromises()
    expect(copyText).not.toHaveBeenCalled()
    expect(wrapper.emitted("ok")).toBeUndefined()
  })
})

describe("CleanupDialog", () => {
  const old = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, -1)
  const recent = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, -1)
  const card = (id: number, extra: object) => ({
    id,
    column_id: 7,
    title: `c${id}`,
    date_created: recent,
    date_completed: null,
    ...extra,
  })
  const pressed = (wrapper: VueWrapper, label: string) =>
    wrapper.find(`[aria-label="${label}"]`).attributes("aria-pressed") === "true"

  function setup() {
    seedBoard({
      id: 1,
      key: "b",
      columns: [
        {
          id: 7,
          name: "Todo",
          cards: [
            card(1, {}),
            card(2, { prio: true }),
            card(3, { is_revive: true }),
            card(4, { is_backlog: true }),
            card(5, { date_completed: old }),
            card(6, { date_completed: recent }),
          ],
        },
        { id: 8, name: "Empty", cards: [] },
      ],
    })
    return mountApp(CleanupDialog, { boardId: 1 }).wrapper
  }

  it("sweep: open to backlog, completed deleted, important/revive/backlog kept", async () => {
    const wrapper = setup()
    expect(wrapper.text()).toContain("7d")
    expect(wrapper.findAll(".text-weight-bold").map((e) => e.text())).toEqual(["Todo"])
    expect(pressed(wrapper, "Backlog c1")).toBe(true)
    expect(pressed(wrapper, "Keep c2")).toBe(true)
    expect(pressed(wrapper, "Keep c3")).toBe(true)
    expect(pressed(wrapper, "Keep c4")).toBe(true)
    expect(wrapper.find('[aria-label="Backlog c4"]').exists()).toBe(false)
    expect(pressed(wrapper, "Delete c5")).toBe(true)

    // one choice per card: switching c1 to delete drops it from backlog
    await wrapper.find('[aria-label="Delete c1"]').trigger("click")
    await button(wrapper, "Apply").trigger("click")
    await flushPromises()
    expect(cleanupCards).toHaveBeenCalledWith({
      path: { board_id: 1 },
      body: { delete_ids: [1, 5, 6], backlog_ids: [] },
    })
    expect(wrapper.emitted("ok")).toHaveLength(1)
  })

  it("presets: completed > 2 weeks, delete all (revive kept)", async () => {
    const wrapper = setup()
    await button(wrapper, "Completed > 2 weeks").trigger("click")
    await button(wrapper, "Apply").trigger("click")
    await flushPromises()
    expect(cleanupCards).toHaveBeenLastCalledWith({
      path: { board_id: 1 },
      body: { delete_ids: [5], backlog_ids: [] },
    })
    await button(wrapper, "Delete All").trigger("click")
    await button(wrapper, "Apply").trigger("click")
    await flushPromises()
    expect(cleanupCards).toHaveBeenLastCalledWith({
      path: { board_id: 1 },
      body: { delete_ids: [1, 2, 4, 5, 6], backlog_ids: [] },
    })
  })

  it("nothing chosen disables apply", () => {
    seedBoard({ id: 1, key: "b", columns: [{ id: 7, name: "Todo", cards: [] }] })
    const { wrapper } = mountApp(CleanupDialog, { boardId: 1 })
    expect(wrapper.text()).toContain("No cards")
    expect(button(wrapper, "Apply").attributes("disabled")).toBeDefined()
  })

  it("completed revive card alone enables apply, 2w cutoff is exact", async () => {
    const d = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, -1)
    seedBoard({
      id: 1,
      key: "b",
      columns: [
        {
          id: 7,
          name: "Todo",
          cards: [
            card(1, { is_revive: true, date_completed: recent }),
            card(2, { date_completed: d(14.5) }),
          ],
        },
      ],
    })
    const { wrapper } = mountApp(CleanupDialog, { boardId: 1 })
    await button(wrapper, "Completed > 2 weeks").trigger("click")
    expect(pressed(wrapper, "Delete c2")).toBe(true)
    await wrapper.find('[aria-label="Keep c2"]').trigger("click")
    expect(button(wrapper, "Apply").attributes("disabled")).toBeUndefined()
  })
})
