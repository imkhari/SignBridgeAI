import * as React from "react"
import { fireEvent, render, screen, cleanup } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { Dialog } from "./dialog"
afterEach(cleanup)
it("keeps keyboard focus inside the dialog and supports Escape", () => {
  const close = vi.fn()
  render(<Dialog open onOpenChange={close} title="Sửa câu"><textarea aria-label="Nội dung" /><button>Hủy</button><button>Lưu</button></Dialog>)
  const last = screen.getByRole("button",{name:"Lưu"})
  const first = screen.getByRole("button",{name:"Đóng hộp thoại"})
  last.focus(); fireEvent.keyDown(window,{key:"Tab"})
  expect(document.activeElement).toBe(first)
  fireEvent.keyDown(window,{key:"Tab",shiftKey:true})
  expect(document.activeElement).toBe(last)
  fireEvent.keyDown(window,{key:"Escape"})
  expect(close).toHaveBeenCalledWith(false)
})

it("moves focus into dialog on open and restores focus to trigger on close", () => {
  function Demo() {
    const [open, setOpen] = React.useState(false)
    return (
      <div>
        <button onClick={() => setOpen(true)}>Mở hộp thoại</button>
        <Dialog open={open} onOpenChange={setOpen} title="Xác nhận">
          <button>Xác nhận</button>
        </Dialog>
      </div>
    )
  }
  const view = render(<Demo />)
  const trigger = view.getByRole("button", { name: "Mở hộp thoại" })
  trigger.focus()
  fireEvent.click(trigger)
  expect(view.getByRole("dialog").contains(document.activeElement)).toBe(true)
  fireEvent.click(view.getByRole("button", { name: "Đóng hộp thoại" }))
  expect(document.activeElement).toBe(trigger)
})
