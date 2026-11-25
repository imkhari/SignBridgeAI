import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { FallbackAssistantPanel } from "./fallback-assistant-panel"

afterEach(cleanup)
function setup() {
  const apply = vi.fn()
  const props = { isRecognized: true, recognitionStatus: "recognized" as const, fallbackMessage: null,
    onRetryCamera: vi.fn(), onPlaySampleGuide: vi.fn(), onApplyFallbackText: apply, onRequestHumanInterpreter: vi.fn() }
  const view = render(<FallbackAssistantPanel {...props} />)
  return { apply, view, props }
}
it("starts without a selected symptom, severity or duration", () => {
  const { apply } = setup()
  expect(screen.getByText("Chưa chọn vị trí")).toBeTruthy()
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Dùng Nội Dung Này" }).disabled).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "Dùng Nội Dung Này" }))
  expect(apply).not.toHaveBeenCalled()
  expect(screen.queryByText(/Tôi bị đau đầu và vùng trán/)).toBeNull()
  fireEvent.mouseEnter(document.querySelector('svg[aria-label] path')!)
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Dùng Nội Dung Này" }).disabled).toBe(true)
})
it("only includes explicitly selected details and allows clearing optional values", () => {
  const { apply } = setup()
  fireEvent.click(screen.getByRole("button", { name: /Bụng trên \/ Dạ dày/ }))
  fireEvent.click(screen.getByRole("button", { name: "Dùng Nội Dung Này" }))
  expect(apply.mock.calls[0][0]).not.toMatch(/mức độ|ngày|tuần|tháng/)
  fireEvent.click(screen.getByRole("button", { name: "Vừa (4–6)" }))
  fireEvent.click(screen.getByRole("button", { name: "3" }))
  fireEvent.click(screen.getByRole("button", { name: "Dùng Nội Dung Này" }))
  expect(apply.mock.calls[1][0]).toContain("mức độ vừa")
  expect(apply.mock.calls[1][0]).not.toContain("3 ngày") // a number alone has no unit
  fireEvent.click(screen.getByRole("button", { name: "ngày" }))
  fireEvent.click(screen.getByRole("button", { name: "Dùng Nội Dung Này" }))
  expect(apply.mock.calls[2][0]).toContain("khoảng 3 ngày trước")
  fireEvent.click(screen.getByRole("button", { name: "Chưa rõ mức độ" }))
  fireEvent.click(screen.getByRole("button", { name: "Chưa rõ thời gian" }))
  fireEvent.click(screen.getByRole("button", { name: "Dùng Nội Dung Này" }))
  expect(apply.mock.calls[3][0]).not.toMatch(/mức độ|ngày/)
})
it("reset and remount discard the previous person's choices", () => {
  const { view, props } = setup()
  fireEvent.click(screen.getByRole("button", { name: /Bụng trên \/ Dạ dày/ }))
  fireEvent.click(screen.getByRole("button", { name: "Hôm qua" }))
  fireEvent.click(screen.getByRole("button", { name: "Xóa lựa chọn / Làm lại" }))
  expect(screen.getByText("Chưa chọn vị trí")).toBeTruthy()
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Dùng Nội Dung Này" }).disabled).toBe(true)
  view.unmount()
  render(<FallbackAssistantPanel {...props} />)
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Dùng Nội Dung Này" }).disabled).toBe(true)
})
it("switching to systemic symptoms does not invent or carry details", () => {
  setup()
  fireEvent.click(screen.getByRole("button", { name: "Triệu chứng khác" }))
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Áp Dụng Triệu Chứng Này" }).disabled).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "Sốt" }))
  expect(screen.getByText("Tôi bị sốt.")).toBeTruthy()
})
