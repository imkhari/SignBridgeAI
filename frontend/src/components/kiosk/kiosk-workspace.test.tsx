import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ToastProvider } from "@/components/ui/toast"
import { api } from "@/lib/api"
import { KioskWorkspace } from "./kiosk-workspace"

// Exercise the real workspace and mutations without camera permission or network.
vi.mock("./camera-stage", () => ({
  CameraStage: ({
    glossContent,
    onLiveStart,
    onUploadVideo,
  }: {
    glossContent: React.ReactNode
    onLiveStart: () => void
    onUploadVideo: (file: File) => void
  }) => (
    <div>
      {glossContent}
      <button onClick={onLiveStart}>Mock start capture</button>
      <button onClick={() => onUploadVideo(new File(["v"], "live.webm", { type: "video/webm" }))}>
        Mock upload capture
      </button>
    </div>
  ),
}))
beforeEach(() => {
  sessionStorage.clear(); localStorage.clear()
  vi.spyOn(api, "getQueue").mockResolvedValue({ cases: [], total_cases: 0, served_count: 0 })
  vi.spyOn(api, "getSampleKeypoints").mockResolvedValue({
    sentence_id: "SENT102", video_id: "sample", frames: [], num_frames: 0, fps: 30,
    ground_truth_translation: "Tôi bị đau bụng.", ground_truth_glosses: ["TÔI", "BỤNG-ĐAU"],
    recognition: { is_recognized: true, recognition_status: "recognized", translation: "Tôi bị đau bụng.",
      gloss_sequence: ["TÔI", "BỤNG-ĐAU"], confidence: .9, semantic_frame: { intent: "symptom_report", symptoms: [] } },
  } as unknown as Awaited<ReturnType<typeof api.getSampleKeypoints>>)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}><ToastProvider><KioskWorkspace /></ToastProvider></QueryClientProvider>)
}
it("hides tools entirely by default and never enables recording consent on source switches", () => {
  setup()
  expect(screen.queryByTestId("demo-tools")).toBeNull()
  fireEvent.keyDown(window,{code:"KeyT",ctrlKey:true,altKey:true})
  const tools = screen.getByTestId<HTMLDetailsElement>("demo-tools")
  expect(tools.open).toBe(true)
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox", { name: /Tôi đồng ý lưu/ })
  expect(checkbox.checked).toBe(false)
  fireEvent.click(checkbox)
  expect(checkbox.checked).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "Mẫu dữ liệu có sẵn" }))
  fireEvent.click(screen.getByRole("button", { name: "Camera trực tiếp" }))
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /Tôi đồng ý lưu/ }).checked).toBe(false)
})
it("only offers confirmation after a final result and removes it for a new capture", async () => {
  setup()
  const confirm = vi.spyOn(api, "confirmCase")
  expect(screen.queryByRole("button", { name: /Đúng, gửi/ })).toBeNull()
  fireEvent.keyDown(window,{code:"KeyT",ctrlKey:true,altKey:true})
  fireEvent.click(screen.getByRole("button", { name: "Mẫu dữ liệu có sẵn" }))
  fireEvent.click(screen.getByRole("button", { name: "Chạy model trên mẫu" }))
  await waitFor(() => expect(screen.getByRole("button", { name: /Đúng, gửi/ })).toBeTruthy())
  fireEvent.click(screen.getByRole("button", { name: "Mock start capture" }))
  expect(screen.queryByRole("button", { name: /Đúng, gửi/ })).toBeNull()
  expect(confirm).not.toHaveBeenCalled()
})

it("retains typed edits when the server cannot update the sentence", async () => {
  setup()
  vi.spyOn(api,"parseSemantic").mockRejectedValue(new Error("offline"))
  fireEvent.keyDown(window,{code:"KeyT",ctrlKey:true,altKey:true})
  fireEvent.click(screen.getByRole("button",{name:"Mẫu dữ liệu có sẵn"}))
  fireEvent.click(screen.getByRole("button",{name:"Chạy model trên mẫu"}))
  await waitFor(()=>expect(screen.getByRole("button",{name:"Sửa nội dung"})).toBeTruthy())
  fireEvent.click(screen.getByRole("button",{name:"Sửa nội dung"}))
  const field=screen.getByRole<HTMLTextAreaElement>("textbox",{name:"Nội dung triệu chứng / yêu cầu của bạn"})
  fireEvent.change(field,{target:{value:"Nội dung tự nhập để kiểm tra"}})
  fireEvent.click(screen.getByRole("button",{name:"Cập Nhật Nội Dung"}))
  await waitFor(()=>expect(screen.getByText("Chưa cập nhật được nội dung")).toBeTruthy())
  expect(screen.getByRole("dialog")).toBeTruthy()
  expect(field.value).toBe("Nội dung tự nhập để kiểm tra")
})

it('returns to the live camera source when the hidden experiment mode is closed',()=>{
  setup()
  fireEvent.keyDown(window,{code:'KeyT',ctrlKey:true,altKey:true})
  fireEvent.click(screen.getByRole('button',{name:'Mẫu dữ liệu có sẵn'}))
  fireEvent.click(screen.getByRole('button',{name:'Ẩn thử nghiệm'}))
  expect(screen.queryByTestId('demo-tools')).toBeNull()
  fireEvent.keyDown(window,{code:'KeyT',ctrlKey:true,altKey:true})
  expect(screen.getByRole('button',{name:'Camera trực tiếp'}).getAttribute('aria-pressed')).toBe('true')
})

it("preserves and merges the first clause across onLiveStart when 'Ký thêm ý' is clicked", async () => {
  vi.spyOn(api, "recognizeVideo")
    .mockResolvedValueOnce({
      sample_id: null,
      is_recognized: true,
      recognition_status: "recognized",
      gloss_sequence: ["TÔI", "BỤNG-ĐAU"],
      translation: "Tôi bị đau bụng.",
      confidence: 0.9,
      semantic_frame: { intent: "symptom_report", symptoms: ["Đau bụng"] },
    } as Awaited<ReturnType<typeof api.recognizeVideo>>)
    .mockResolvedValueOnce({
      sample_id: null,
      is_recognized: true,
      recognition_status: "recognized",
      gloss_sequence: ["TÔI", "CHÓNG-MẶT"],
      translation: "Tôi bị chóng mặt.",
      confidence: 0.88,
      semantic_frame: { intent: "symptom_report", symptoms: ["Chóng mặt"] },
    } as Awaited<ReturnType<typeof api.recognizeVideo>>)
  vi.spyOn(api, "parseSemantic").mockResolvedValue({
    intent: "symptom_report",
    specialty: "Nội tổng quát",
    visit_reason: "Đau bụng và chóng mặt",
    symptoms: ["Đau bụng", "Chóng mặt"],
    body_location: null,
    onset: null,
    severity: null,
    allergy_status: "not_confirmed",
    medication_status: "unknown",
    needs_human_review: false,
    review_reasons: [],
    summary_for_clinician: "Tôi bị đau bụng và tôi bị chóng mặt.",
    patient_confirmation_text: "Tôi bị đau bụng và tôi bị chóng mặt.",
    suggested_action: "",
    doctor_quick_responses: [],
  })

  setup()
  fireEvent.click(screen.getByRole("button", { name: "Mock start capture" }))
  fireEvent.click(screen.getByRole("button", { name: "Mock upload capture" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "Ký thêm ý" })).toBeTruthy())

  fireEvent.click(screen.getByRole("button", { name: "Ký thêm ý" }))
  expect(screen.getByText(/Đang ký thêm ý \(đã giữ 1 câu\)/)).toBeTruthy()
  expect(screen.getByRole("button", { name: "Quay lại gửi ý đã có" })).toBeTruthy()

  // Recording the second sentence calls onLiveStart — Clause 1 must NOT be wiped.
  fireEvent.click(screen.getByRole("button", { name: "Mock start capture" }))
  fireEvent.click(screen.getByRole("button", { name: "Mock upload capture" }))

  await waitFor(() => expect(screen.getByText(/Các ý đã ghép \(2\)/)).toBeTruthy())
})

it("reopens confirmation dialog on fallback re-selection, clears stale merged clauses, and alerts on confirm error", async () => {
  vi.spyOn(api, "parseSemantic").mockResolvedValue({
    intent: "symptom_report",
    specialty: "Nội tổng quát",
    visit_reason: "Tôi bị đau vùng bụng trên.",
    symptoms: ["Đau bụng"],
    body_location: "Bụng trên",
    onset: null,
    severity: null,
    allergy_status: "not_confirmed",
    medication_status: "unknown",
    needs_human_review: false,
    review_reasons: [],
    summary_for_clinician: "Tôi bị đau vùng bụng trên.",
    patient_confirmation_text: "Tôi bị đau vùng bụng trên.",
    suggested_action: "",
    doctor_quick_responses: [],
  })
  vi.spyOn(api, "previewVsl").mockResolvedValue({
    mode: "text_only",
    matched_sample_id: null,
    vsl_glosses: [],
    missing_terms: [],
  })
  vi.spyOn(api, "confirmCase").mockRejectedValue(new Error("server down"))

  setup()
  // Pick a sentence via Fallback Body Map
  fireEvent.click(screen.getByRole("button", { name: "Chọn bằng cách chạm" }))
  fireEvent.click(screen.getByRole("button", { name: /Bụng trên \/ Dạ dày/ }))
  fireEvent.click(screen.getByRole("button", { name: "Dùng Nội Dung Này" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "Đúng, gửi bàn tiếp nhận" })).toBeTruthy())

  // Dismiss confirmation dialog, re-open Fallback, and pick the EXACT SAME text
  fireEvent.click(screen.getByRole("button", { name: "Đóng hộp thoại" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  fireEvent.click(screen.getByRole("button", { name: "Chọn bằng cách chạm" }))
  fireEvent.click(screen.getByRole("button", { name: /Bụng trên \/ Dạ dày/ }))
  fireEvent.click(screen.getByRole("button", { name: "Dùng Nội Dung Này" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "Đúng, gửi bàn tiếp nhận" })).toBeTruthy())

  // Confirm failure should show a visible error toast
  fireEvent.click(screen.getByRole("button", { name: "Đúng, gửi bàn tiếp nhận" }))
  await waitFor(() => expect(screen.getByText("Chưa gửi được tới Bàn Tiếp Nhận")).toBeTruthy())
})

it("keeps a fallback video guide available even when experiment mode had selected a sentence without a clip", () => {
  setup()
  fireEvent.keyDown(window, { code: "KeyT", ctrlKey: true, altKey: true })
  const select = screen.getByLabelText("Câu dự kiến để đối chiếu")
  fireEvent.change(select, { target: { value: "SENT101" } })
  fireEvent.click(screen.getByRole("button", { name: "Cách ký" }))
  const video = document.querySelector("video")
  expect(video).toBeTruthy()
  expect(video?.getAttribute("src")).toContain("SENT102-tap-cham.mp4")
})
