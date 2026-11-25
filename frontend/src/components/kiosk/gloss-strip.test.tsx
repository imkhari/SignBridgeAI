import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { GlossStrip, inferSentenceFromGlosses } from "./gloss-strip"

afterEach(cleanup)

describe("inferSentenceFromGlosses", () => {
  it("infers belly pain sentence from single or compound glosses", () => {
    expect(inferSentenceFromGlosses(["TÔI", "BỤNG-ĐAU"])).toBe("Tôi bị đau bụng.")
    expect(inferSentenceFromGlosses(["BỤNG-ĐAU"])).toBe("Tôi bị đau bụng.")
    expect(inferSentenceFromGlosses(["ĐAU-BỤNG"])).toBe("Tôi bị đau bụng.")
    expect(inferSentenceFromGlosses(["TÔI", "BỤNG-ĐAU", "BỤNG-ĐAU"])).toBe("Tôi bị đau bụng.")
  })

  it("infers headache sentence", () => {
    expect(inferSentenceFromGlosses(["TÔI", "ĐẦU-ĐAU"])).toBe("Tôi bị đau đầu.")
    expect(inferSentenceFromGlosses(["ĐẦU-ĐAU"])).toBe("Tôi bị đau đầu.")
  })

  it("infers chest pain, dizzy and breath difficulty", () => {
    expect(inferSentenceFromGlosses(["NGỰC-ĐAU"])).toBe("Tôi bị đau ngực.")
    expect(inferSentenceFromGlosses(["CHÓNG-MẶT"])).toBe("Tôi bị chóng mặt.")
    expect(inferSentenceFromGlosses(["THỞ-KHÓ"])).toBe("Tôi cảm thấy khó thở.")
  })

  it("resolves mixed symptom sequence by majority voting to filter hand-lowering artifacts", () => {
    const mixed = ["TÔI", "CHÓNG-MẶT", "CHÓNG-MẶT", "CHÓNG-MẶT", "CHÓNG-MẶT", "ĐẦU-ĐAU", "ĐẦU-ĐAU"]
    expect(inferSentenceFromGlosses(mixed)).toBe("Tôi bị chóng mặt.")
  })

  it("returns null when no complete sentence predicate is found", () => {
    expect(inferSentenceFromGlosses([])).toBeNull()
    expect(inferSentenceFromGlosses(["TÔI", "TÔI"])).toBeNull()
  })
})

describe("GlossStrip UI rendering", () => {
  it("renders stable gloss badges and inline prediction pill with arrow", () => {
    render(
      <GlossStrip
        update={{
          phase: "recording",
          stable: ["TÔI", "BỤNG-ĐAU"],
          tentative: [],
          message: "Đang nhận dạng",
        }}
        glosses={["TÔI", "BỤNG-ĐAU"]}
      />
    )

    expect(screen.getByText("TÔI")).toBeTruthy()
    expect(screen.getByText("BỤNG-ĐAU")).toBeTruthy()
    expect(screen.getByText(/Tôi bị đau bụng\./)).toBeTruthy()
  })

  it("renders empty state placeholder when no gestures recorded", () => {
    render(<GlossStrip update={null} glosses={[]} />)
    expect(screen.getByText(/Chưa có cử chỉ ký hiệu nào được ghi nhận/)).toBeTruthy()
  })
})

it("labels inferred or tentative text as provisional without providing a send action", () => {
  render(<GlossStrip update={{ phase: "recording", stable: ["TÔI"], tentative: ["BỤNG-ĐAU"], message: "Đang ký" }} glosses={[]} />)
  expect(screen.getByText("Câu dự đoán tạm")).toBeTruthy()
  expect(screen.queryByText("Câu chờ bạn xác nhận")).toBeNull()
  expect(screen.queryByRole("button", { name: /gửi/i })).toBeNull()
})
