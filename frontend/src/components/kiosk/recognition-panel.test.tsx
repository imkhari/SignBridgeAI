import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it } from "vitest"
import { RecognitionPanel } from "./recognition-panel"

afterEach(cleanup)
it("shows live glosses immediately while withholding the previous sentence", () => {
  render(<RecognitionPanel glosses={["CŨ"]} translation="Câu cũ không liên quan." confidence={.9}
    isPending={false} liveUpdate={{ phase: "recording", stable: ["TÔI"],
      tentative: ["BỤNG-ĐAU"], message: "Đang nhận" }} />)
  expect(screen.getByText("TÔI")).toBeTruthy()
  expect(screen.getByText("BỤNG-ĐAU · tạm")).toBeTruthy()
  expect(screen.queryByText("Câu cũ không liên quan.")).toBeNull()
  expect(screen.queryByText("CŨ")).toBeNull()
})
