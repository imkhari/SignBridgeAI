import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { QueuePanel } from "./queue-panel"
afterEach(cleanup)
it("distinguishes connection errors from an empty queue and allows retry", () => {
  const retry = vi.fn()
  const props = { cases: [], isLoading: false, error: null as unknown, selectedTicket: null,
    onSelectTicket: vi.fn(), onRefresh: retry, onSwitchToKiosk: vi.fn() }
  const view = render(<QueuePanel {...props} />)
  expect(screen.getByText("Hàng đợi tiếp nhận hiện đang trống")).toBeTruthy()
  view.rerender(<QueuePanel {...props} error={new Error("offline")} />)
  expect(screen.queryByText("Hàng đợi tiếp nhận hiện đang trống")).toBeNull()
  expect(screen.getByRole("alert")).toBeTruthy()
  expect(screen.getByText("Chưa cập nhật")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /Thử lại/ }))
  expect(retry).toHaveBeenCalledOnce()
})
