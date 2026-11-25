import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { QueueCase } from "@/lib/types"
import { ClinicalDetailPanel } from "./clinical-detail-panel"

function makeCase(ticket: string, text: string): QueueCase {
  return {
    ticket_number: ticket,
    patient_name: `Bệnh nhân ${ticket}`,
    status: "confirmed",
    confirmed_text: text,
    gloss_sequence: ["TÔI", "BỤNG-ĐAU"],
    confidence: 0.9,
    created_at: "10:00",
    semantic_frame: {
      intent: "symptom_report",
      specialty: "Nội tổng quát",
      visit_reason: text,
      symptoms: [],
      body_location: null,
      onset: null,
      severity: null,
      allergy_status: "not_confirmed",
      medication_status: "unknown",
      needs_human_review: false,
      review_reasons: [],
      summary_for_clinician: text,
      patient_confirmation_text: text,
      suggested_action: "",
      doctor_quick_responses: [],
    },
  }
}

beforeEach(() => {
  vi.spyOn(api, "getVslGlosses").mockResolvedValue({ glosses: [] })
  vi.spyOn(api, "previewVsl").mockResolvedValue({
    mode: "text_only",
    matched_sample_id: null,
    vsl_glosses: [],
    missing_terms: [],
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe("ClinicalDetailPanel", () => {
  it("clears custom reply draft when switching to another patient ticket, without clearing on queue refresh of the same ticket", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const props = {
      isReplying: false,
      isTogglingQrPass: false,
      isCalling: false,
      isServing: false,
      onSendQuickReply: vi.fn(),
      onToggleQrPass: vi.fn(),
      onCallPatient: vi.fn(),
      onServeCase: vi.fn(),
    }

    const view = render(
      <QueryClientProvider client={client}>
        <ClinicalDetailPanel selectedCase={makeCase("A001", "Tôi bị đau bụng.")} {...props} />
      </QueryClientProvider>,
    )

    const input = screen.getByPlaceholderText<HTMLInputElement>(/Chọn mẫu trên hoặc gõ câu hỏi/)
    fireEvent.change(input, { target: { value: "Mời bạn xuất trình BHYT" } })
    expect(input.value).toBe("Mời bạn xuất trình BHYT")

    // Re-rendering with a fresh object for the same ticket preserves the nurse's draft.
    view.rerender(
      <QueryClientProvider client={client}>
        <ClinicalDetailPanel selectedCase={makeCase("A001", "Tôi bị đau bụng.")} {...props} />
      </QueryClientProvider>,
    )
    expect(screen.getByPlaceholderText<HTMLInputElement>(/Chọn mẫu trên hoặc gõ câu hỏi/).value).toBe(
      "Mời bạn xuất trình BHYT",
    )

    // Switching to another patient clears the draft so it cannot be sent to the wrong person.
    view.rerender(
      <QueryClientProvider client={client}>
        <ClinicalDetailPanel selectedCase={makeCase("A002", "Tôi bị sốt.")} {...props} />
      </QueryClientProvider>,
    )
    expect(screen.getByPlaceholderText<HTMLInputElement>(/Chọn mẫu trên hoặc gõ câu hỏi/).value).toBe("")
  })
})
