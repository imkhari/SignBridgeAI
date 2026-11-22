import { GlossStrip } from "./gloss-strip"
import { useLiveGloss } from "@/hooks/use-live-gloss"
import { Button } from "@/components/ui/button"
import * as React from "react"
import { Languages, Video, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { CameraStage } from "@/components/kiosk/camera-stage"
import { ConfirmationBanner } from "@/components/kiosk/confirmation-banner"
import { DialogueSession } from "@/components/kiosk/dialogue-session"
import { FallbackAssistantPanel } from "@/components/kiosk/fallback-assistant-panel"
import { RecognitionPanel } from "@/components/kiosk/recognition-panel"
import { useToast } from "@/components/ui/toast"
import { api } from "@/lib/api"
import {
  mergeCapturedClauses,
  resolveVslDisplayText,
  type CapturedVslClause,
} from "@/lib/vsl-format"
import {
  useAcknowledgeDoctorReply,
  useConfirmCase,
  useConfirmOnTheWay,
  useParseSemantic,
  useQueue,
  useRecognizeVideo,
  useSampleKeypoints,
  useSendPatientMessage,
} from "@/hooks/use-signbridge"
import type {
  LiveGlossInput,
  RecognitionStatus,
  SampleKeypointsResponse,
  SemanticFrame,
} from "@/lib/types"

export function KioskWorkspace() {
  const { pushToast } = useToast()
  const liveGloss = useLiveGloss()
  const queueQuery = useQueue()
  const parseMutation = useParseSemantic()
  const recognizeMutation = useRecognizeVideo()
  const sampleKeypointsMutation = useSampleKeypoints()
  const confirmMutation = useConfirmCase()
  const ackMutation = useAcknowledgeDoctorReply()
  const onTheWayMutation = useConfirmOnTheWay()
  const sendPatientMsgMutation = useSendPatientMessage()

  const [demoMode, setDemoMode] = React.useState<"camera" | "sample">("camera")
  const [captureBusy, setCaptureBusy] = React.useState(false)
  const demoSentences = [
    { id: "SENT102", text: "Tôi bị đau bụng.", guide: "SENT102-tap-cham.mp4" },
    { id: "SENT110", text: "Tôi bị chóng mặt.", guide: "SENT110-tap-cham.mp4" },
    { id: "SENT001", text: "Tôi muốn đăng ký khám sức khỏe.", guide: "SENT001-tap-cham.mp4" },
    { id: "SENT101", text: "Tôi bị đau đầu." },
    { id: "SENT105", text: "Tôi bị sốt." },
    { id: "SENT115", text: "Tôi cảm thấy khó thở." },
    { id: "SENT148", text: "Tôi bị sâu răng." },
    { id: "SENT141", text: "Tôi bị cận thị." },
    { id: "SENT151", text: "Bác sĩ hỏi tôi đau ở đâu hả?" },
    { id: "SENT222", text: "Tôi há miệng ra phải không?" },
  ]
  const [demoId, setDemoId] = React.useState("SENT102")
  const chosenDemo = demoSentences.find((item) => item.id === demoId)!
  const [saveRecording, setSaveRecording] = React.useState(false)
  const [signerId, setSignerId] = React.useState("")
  const [trialSplit, setTrialSplit] = React.useState<"calibration" | "evaluation">("evaluation")
  const [trialMessage, setTrialMessage] = React.useState<string | null>(null)

  const [isManuallyEdited, setIsManuallyEdited] = React.useState(false)
  const [samplePlaybackData, setSamplePlaybackData] =
    React.useState<SampleKeypointsResponse | null>(null)
  const [glosses, setGlosses] = React.useState<string[]>([])
  const [translation, setTranslation] = React.useState<string>("")
  const [vslText, setVslText] = React.useState<string | null>(null)
  const [showVslOrder, setShowVslOrder] = React.useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem("vsl_dual_text_mode")
      return saved === null ? true : saved === "true"
    } catch {
      return true
    }
  })
  const [confidence, setConfidence] = React.useState<number>(0)
  const [isRecognized, setIsRecognized] = React.useState<boolean>(true)
  const [recognitionStatus, setRecognitionStatus] =
    React.useState<RecognitionStatus>("recognized")
  const [fallbackMessage, setFallbackMessage] = React.useState<string | null>(null)
  const [frame, setFrame] = React.useState<SemanticFrame | null>(null)
  const [activeVideoName, setActiveVideoName] = React.useState<string | null>(null)
  const [activeTicket, setActiveTicket] = React.useState<string | null>(null)
  const [capturedClauses, setCapturedClauses] = React.useState<
    CapturedVslClause[]
  >([])
  const [isAppendingClause, setIsAppendingClause] = React.useState(false)

  // Người dùng chủ động mở bảng chạm trực quan Zero-Typing (khi không thuộc ký hiệu hoặc muốn chọn lại)
  const [forceShowFallback, setForceShowFallback] = React.useState(false)

  const syncMergedClauses = React.useCallback(
    (nextClauses: CapturedVslClause[]) => {
      setCapturedClauses(nextClauses)
      if (nextClauses.length === 0) {
        setGlosses([])
        setTranslation("")
        setVslText(null)
        setConfidence(0)
        setFrame(null)
        return
      }
      const { mergedText, mergedGlosses, mergedVslText, avgConfidence } =
        mergeCapturedClauses(nextClauses)

      setGlosses(mergedGlosses)
      setTranslation(mergedText)
      setVslText(mergedVslText)
      setConfidence(avgConfidence)
      parseMutation.mutate(
        { gloss_sequence: mergedGlosses, translation: mergedText },
        {
          onSuccess: (parsed) => {
            setFrame(parsed)
          },
        },
      )
    },
    [parseMutation],
  )

  React.useEffect(() => {
    try {
      window.localStorage.setItem("vsl_dual_text_mode", String(showVslOrder))
    } catch {
      // ignore storage errors
    }
  }, [showVslOrder])

  React.useEffect(() => {
    if (activeTicket) {
      sessionStorage.setItem("vsl_active_ticket", activeTicket)
    }
  }, [activeTicket])

  const resetPrediction = React.useCallback(() => {
    setSamplePlaybackData(null)
    setGlosses([])
    setTranslation("")
    setVslText(null)
    setFrame(null)
    setCapturedClauses([])
    setIsAppendingClause(false)
    setIsRecognized(true)
    setFallbackMessage(null)
    setConfidence(0)
    setForceShowFallback(false)
    setTrialMessage(null)
  }, [])

  const loadSampleKeypointsAndInfer = React.useCallback(
    (sampleId: string, showToast = false) => {
      resetPrediction()
      sampleKeypointsMutation.mutate(sampleId, {
        onSuccess: (data) => {
          setIsManuallyEdited(false)
          setSamplePlaybackData(data)
          const rec = data.recognition
          const recognized = rec.is_recognized !== false
          setIsRecognized(recognized)
          setRecognitionStatus(rec.recognition_status ?? "recognized")
          setFallbackMessage(rec.fallback_message ?? null)
          setGlosses(rec.gloss_sequence)
          setTranslation(rec.translation)
          setVslText(
            rec.vsl_text ??
              resolveVslDisplayText({
                glosses: rec.gloss_sequence,
                vietnameseText: rec.translation,
              }),
          )
          setConfidence(rec.confidence)
          setFrame(rec.semantic_frame)
          setIsAppendingClause(false)
          setCapturedClauses(
            recognized && rec.translation
              ? [
                  {
                    translation: rec.translation,
                    glosses: rec.gloss_sequence,
                    confidence: rec.confidence,
                  },
                ]
              : [],
          )
          setForceShowFallback(false)
          if (showToast) {
            pushToast({
              title: `Đang phát mẫu ${data.video_id}`,
              description: `SLTModel suy luận: "${rec.translation}" (điểm mô hình ${(rec.confidence * 100).toFixed(1)}/100, cần đối chiếu)`,
              tone: "default",
            })
          }
        },
        onError: () => {
          setIsRecognized(false)
          setFallbackMessage("Không tải hoặc suy luận được mẫu. Hãy thử lại hoặc dùng camera.")
        },
      })
    },
    [pushToast, sampleKeypointsMutation, resetPrediction],
  )

  // Phương thức 1 không nhận diện được (Out-of-vocabulary hoặc dưới ngưỡng an toàn) ➔ Kích hoạt 5 Phương án dự phòng
  const handleSimulateUnknownSign = () => {
    setIsManuallyEdited(false)
    setActiveTicket(null)
    setIsRecognized(false)
    setRecognitionStatus("out_of_vocabulary")
    setForceShowFallback(true) // Kích hoạt 5 Phương án dự phòng
    const msg =
      "Phương thức 1 (Ký hiệu) chưa nhận diện chắc chắn cử chỉ vừa rồi. Hệ thống đã kích hoạt 5 Phương án dự phòng để đảm bảo an toàn."
    setFallbackMessage(msg)
    setGlosses([])
    setTranslation("")
    setVslText(null)
    setConfidence(0.34)
    setCapturedClauses([])
    setIsAppendingClause(false)
    setFrame({
      intent: "general",
      specialty: "Bàn Tiếp Nhận & Hỗ Trợ",
      visit_reason: "Ký hiệu ngoài bộ từ điển — Sử dụng 5 phương án dự phòng",
      symptoms: [],
      body_location: null,
      onset: null,
      severity: null,
      allergy_status: "not_confirmed",
      medication_status: "unknown",
      needs_human_review: true,
      review_reasons: [msg],
      summary_for_clinician:
        "Phương thức 1 không nhận diện được ký hiệu. Bệnh nhân đang sử dụng Bảng chạm trực quan Zero-Typing (Sơ đồ cơ thể / Biểu tượng triệu chứng / Câu chạm sẵn).",
      patient_confirmation_text:
        "Hệ thống chưa nhận diện được ký hiệu vừa rồi. Vui lòng chạm chọn trên bảng trực quan bên dưới (không cần gõ chữ).",
      suggested_action: "Sử dụng Sơ đồ cơ thể, Câu giao tiếp có sẵn, Nhập chữ hoặc Gọi nhân viên hỗ trợ",
      doctor_quick_responses: [
        "Mời bạn chỉ vào vị trí đau trên sơ đồ cơ thể",
        "Nhân viên y tế đang ra hỗ trợ trực tiếp",
      ],
    })
    pushToast({
      title: "Kích hoạt 5 Phương Án Dự Phòng",
      description: "Phương thức 1 không nhận diện được. Mời chọn Sơ đồ cơ thể (PA 2) hoặc Câu có sẵn (PA 3).",
      tone: "destructive",
    })
  }

  const handleUploadVideo = (file: File, live?: LiveGlossInput) => {
    setActiveVideoName(file.name)
    setForceShowFallback(false)
    setIsManuallyEdited(false)
    setActiveTicket(null)

    const trial = { saveRecording, expectedText: chosenDemo.text, signerId, split: trialSplit }
    setSaveRecording(false)
    setTrialMessage(null)
    recognizeMutation.mutate({ file, trial, live }, {
      onSuccess: (res) => {
        liveGloss.finish(res.gloss_sequence)
        setTrialMessage(res.trial_save_error || (res.trial_id ? "Đã lưu lượt thử cục bộ · ID " + res.trial_id : null))
        const recognized = res.is_recognized !== false
        setIsRecognized(recognized)
        setRecognitionStatus(
          res.recognition_status ?? (recognized ? "recognized" : "low_confidence"),
        )
        setFallbackMessage(res.fallback_message ?? null)

        const newClause = {
          translation: res.translation,
          glosses: res.gloss_sequence,
          confidence: res.confidence,
          vslText: res.vsl_text,
        }

        if (recognized && isAppendingClause && capturedClauses.length > 0) {
          setIsAppendingClause(false)
          syncMergedClauses([...capturedClauses, newClause])
        } else {
          setIsAppendingClause(false)
          if (recognized && res.translation) {
            setCapturedClauses([newClause])
          } else if (!isAppendingClause) {
            setCapturedClauses([])
          }
          setGlosses(res.gloss_sequence)
          setTranslation(res.translation)
          setVslText(
            res.is_recognized !== false
              ? (res.vsl_text ??
                resolveVslDisplayText({
                  glosses: res.gloss_sequence,
                  vietnameseText: res.translation,
                }))
              : null,
          )
          setConfidence(res.confidence)
          setFrame(res.semantic_frame)
        }

        // Tự động phát lại khung xương chuyển động của chính video người dùng vừa gửi
        if (res.extracted_frames && res.extracted_frames.length > 0) {
          setSamplePlaybackData({
            video_id: file.name,
            sentence_id: "USER_INPUT",
            num_frames: res.extracted_frames.length,
            fps: res.diagnostics?.capture_fps ?? 30,
            ground_truth_glosses: [],
            ground_truth_translation: "",
            gloss_frame_boundaries: [],
            frames: res.extracted_frames,
            recognition: res,
          })
        }

        if (recognized) {
          setForceShowFallback(false)
          const diag = res.diagnostics
          pushToast({
            title: "Bản dịch dự đoán — hãy kiểm tra lại",
            description: `Câu dịch: "${res.translation}" (điểm mô hình ${(res.confidence * 100).toFixed(0)}/100)${diag ? ` • Khung hình có tay: ${diag.hand_ratio}%` : ""}`,
            tone: "default",
          })
        } else {
          // Giữ kết quả và lý do tại camera để người dùng chọn bước tiếp theo.
          setForceShowFallback(false)
          const diag = res.diagnostics
          pushToast({
            title: "Phương thức 1 chưa nhận diện được",
            description: res.fallback_message || (diag
              ? `Thu nhận ${diag.num_frames} frames (${diag.duration_seconds}s). Bắt dính tay: ${diag.hand_ratio}%. Bạn có thể xem lại khung xương cử chỉ trên màn hình.`
              : "Chưa có kết quả nhận diện. Bạn có thể quay lại hoặc chọn bảng chạm."),
            tone: "destructive",
          })
        }
      },
      onError: () => {
        liveGloss.finish()
        setForceShowFallback(false)
        setIsRecognized(false)
        setTranslation("")
        setGlosses([])
        setFrame(null)
        setConfidence(0)
        setFallbackMessage("Không kết nối được bộ nhận diện. Hãy thử lại.")
        pushToast({
          title: "Không thể phân tích video",
          description: "Hãy thử quay lại hoặc chọn bảng chạm trực quan.",
          tone: "destructive",
        })
      },
    })
  }

  const handleConfirm = () => {
    if (!frame || !translation) return
    confirmMutation.mutate(
      {
        patient_name: "Bệnh nhân VSL",
        status: isManuallyEdited ? "edited" : "confirmed",
        confirmed_text: translation,
        gloss_sequence: glosses,
        vsl_text:
          vslText ??
          resolveVslDisplayText({ glosses, vietnameseText: translation }),
        confidence,
        semantic_frame: frame,
      },
      {
        onSuccess: (res) => {
          setActiveTicket(res.ticket_number)
          pushToast({
            title: `Đã cấp số thứ tự ${res.ticket_number}`,
            description: "Hồ sơ của bạn đã được chuyển tới Bàn Tiếp Nhận.",
            tone: "success",
          })
        },
      },
    )
  }

  // Khi bệnh nhân dùng PA 2 (Sơ đồ cơ thể), PA 3 (Câu có sẵn) hoặc PA 4 (Nhập chữ)
  const handleApplyFallbackText = (newText: string, glossLabel: string) => {
    parseMutation.mutate(
      { translation: newText },
      {
        onSuccess: (parsed) => {
          setIsManuallyEdited(true)
          setIsRecognized(true)
          setRecognitionStatus("recognized")
          setFallbackMessage(null)
          setGlosses([glossLabel])
          setTranslation(newText)
          const initialVsl = resolveVslDisplayText({
            glosses: [glossLabel],
            vietnameseText: newText,
          })
          setVslText(initialVsl)
          void api
            .previewVsl(newText)
            .then((plan) => {
              if (plan.vsl_text) {
                setVslText(plan.vsl_text)
              }
            })
            .catch(() => {
              // keep client-side VSL fallback
            })
          setConfidence(1.0)
          setFrame(parsed)
          setForceShowFallback(false) // Trở về màn hình xác nhận sẵn sàng gửi
          pushToast({
            title: "Đã áp dụng nội dung dự phòng thành công",
            description: `Nội dung: "${newText}" — Bấm [ĐÚNG, GỬI BÀN TIẾP NHẬN] để lấy số khám.`,
            tone: "success",
          })
        },
      },
    )
  }

  // Phương án 5: Yêu cầu người hỗ trợ trực tiếp
  const handleRequestHumanHelp = () => {
    const helpFrame: SemanticFrame = frame ?? {
      intent: "general",
      specialty: "Quầy Hỗ Trợ & Phiên Dịch VSL",
      visit_reason: "Bệnh nhân khiếm thính yêu cầu nhân viên / phiên dịch viên hỗ trợ trực tiếp",
      symptoms: [],
      body_location: null,
      onset: null,
      severity: null,
      allergy_status: "not_confirmed",
      medication_status: "unknown",
      needs_human_review: true,
      review_reasons: ["Bệnh nhân bấm nút Gọi người hỗ trợ trực tiếp tại Kiosk (PA 5)"],
      summary_for_clinician:
        "Bệnh nhân cần nhân viên y tế hoặc phiên dịch viên ngôn ngữ ký hiệu hỗ trợ trực tiếp tại Kiosk.",
      patient_confirmation_text: "Đã gửi yêu cầu gọi người hỗ trợ.",
      suggested_action: "Điều dưỡng / Phiên dịch viên ra hỗ trợ trực tiếp tại Kiosk",
      doctor_quick_responses: [
        "Nhân viên hỗ trợ đang ra quầy Kiosk ngay",
        "Mời bạn ngồi chờ tại ghế ưu tiên số 1",
      ],
    }

    confirmMutation.mutate(
      {
        patient_name: "Bệnh nhân VSL (Cần hỗ trợ)",
        status: "need_help",
        confirmed_text:
          translation || "Tôi cần nhân viên y tế hoặc phiên dịch viên hỗ trợ trực tiếp.",
        gloss_sequence: glosses.length > 0 ? glosses : ["YÊU-CẦU-HỖ-TRỢ"],
        confidence,
        semantic_frame: helpFrame,
      },
      {
        onSuccess: (res) => {
          setActiveTicket(res.ticket_number)
          pushToast({
            title: `Đã gọi hỗ trợ — Mã phiếu ${res.ticket_number}`,
            description:
              "Yêu cầu đã chuyển tới Bàn Tiếp Nhận. Nhân viên y tế / Phiên dịch viên sẽ tới hỗ trợ bạn ngay.",
            tone: "success",
          })
        },
      },
    )
  }

  const handleAcknowledge = (
    action: "understood" | "yes" | "no" | "need_help",
    note?: string,
  ) => {
    if (!activeTicket) return
    ackMutation.mutate(
      { ticketNumber: activeTicket, action, note },
      {
        onSuccess: () => {
          pushToast({
            title: "Đã phản hồi thành công",
            description: "Bàn Tiếp Nhận đã nhận được xác nhận của bạn.",
            tone: "success",
          })
        },
      },
    )
  }

  const resetKioskState = React.useCallback(
    (toastInfo?: { title: string; description: string; tone?: "default" | "success" }) => {
      setActiveTicket(null)
      setIsManuallyEdited(false)
      setSamplePlaybackData(null)
      setGlosses([])
      setTranslation("")
      setVslText(null)
      setConfidence(0)
      setFrame(null)
      setCapturedClauses([])
      setIsAppendingClause(false)
      setIsRecognized(true)
      setRecognitionStatus("recognized")
      setFallbackMessage(null)
      setForceShowFallback(false)
      sessionStorage.removeItem("vsl_active_ticket")
      pushToast(
        toastInfo ?? {
          title: "Sẵn sàng đón lượt khám mới",
          description: "Màn hình Kiosk đã trở về chế độ Khai báo ban đầu.",
        },
      )
    },
    [pushToast],
  )

  const handleResetKiosk = () => {
    resetKioskState()
  }

  const activeCase = React.useMemo(
    () =>
      activeTicket
        ? queueQuery.data?.cases.find((c) => c.ticket_number === activeTicket) ??
          null
        : null,
    [activeTicket, queueQuery.data?.cases],
  )

  const seenActiveTicketInQueueRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (!activeTicket) {
      seenActiveTicketInQueueRef.current = null
      return
    }
    if (activeCase) {
      seenActiveTicketInQueueRef.current = activeTicket
      return
    }
    if (!queueQuery.isSuccess) return

    const isServed = Boolean(
      queueQuery.data?.served_tickets?.includes(activeTicket.toUpperCase()),
    )
    const disappearedAfterSeen =
      seenActiveTicketInQueueRef.current === activeTicket

    if (isServed || disappearedAfterSeen) {
      const finishedTicket = activeTicket
      seenActiveTicketInQueueRef.current = null
      resetKioskState({
        title: `Đã hoàn tất tiếp nhận phiếu ${finishedTicket}`,
        description:
          "Màn hình Kiosk đã tự động quay về trang bắt đầu để đón người tiếp theo.",
        tone: "success",
      })
    }
  }, [
    activeTicket,
    activeCase,
    queueQuery.isSuccess,
    queueQuery.data?.served_tickets,
    resetKioskState,
  ])

  const doctorReply =
    activeCase?.doctor_reply ??
    (activeTicket ? queueQuery.data?.doctor_replies?.[activeTicket] : undefined) ??
    null

  const handleSendDialogueMessage = (payload: {
    text: string
    source: "vsl" | "body_map" | "quick_reply" | "text"
    gloss_sequence?: string[]
    vsl_text?: string | null
  }) => {
    if (!activeTicket) return
    sendPatientMsgMutation.mutate(
      { ticketNumber: activeTicket, ...payload },
      {
        onSuccess: () => {
          pushToast({
            title: "Đã gửi phản hồi",
            description: "Bàn Tiếp Nhận đã nhận được câu trả lời của bạn.",
            tone: "success",
          })
        },
      },
    )
  }

  // Chỉ mở bảng chạm khi người dùng chọn.
  const showFallbackOptions = forceShowFallback

  return (
    <div className="flex w-full flex-col gap-6">
      {/* Thanh chọn kiểu chữ Song ngữ (Tiếng Việt + Trật tự ngữ pháp VSL) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/35 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Languages className="size-4 text-primary shrink-0" aria-hidden />
          <span>
            Chế độ hiển thị chữ cho người thăm khám:{" "}
            <strong className="text-foreground">
              {showVslOrder
                ? "Tiếng Việt và gloss diễn giải ở dưới"
                : "Chỉ Tiếng Việt chuẩn"}
            </strong>
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowVslOrder((prev) => !prev)}
          aria-pressed={showVslOrder}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
            showVslOrder
              ? "border-primary/40 bg-primary/15 text-primary hover:bg-primary/20"
              : "border-border bg-background text-muted-foreground hover:text-foreground"
          }`}
        >
          <span>{showVslOrder ? "Đang bật dòng VSL" : "Đang ẩn dòng VSL"}</span>
          <span className="rounded bg-background/80 px-1.5 py-0.5 text-[10px] uppercase">
            {showVslOrder ? "Bật" : "Tắt"}
          </span>
        </button>
      </div>
      {/* 
        =========================================================================
        TRẠNG THÁI 1: BÀN KHAI BÁO LIỀN MẠCH (KHI CHƯA CÓ VÉ activeTicket === null)
        Phương thức 1 (Ký hiệu) là trung tâm. Chỉ khi nào không được mới mở 5 PA dự phòng!
        ========================================================================= 
      */}
      {!activeTicket && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Cột trái: Phương thức 1 — Camera & Ký hiệu VSL */}
            <div className="flex flex-col gap-4 lg:col-span-7">
              <Card className="space-y-3 p-4">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Nguồn nhận diện">
                  <Button disabled={captureBusy || recognizeMutation.isPending || sampleKeypointsMutation.isPending} variant={demoMode === "camera" ? "default" : "outline"}
                    onClick={() => { setDemoMode("camera"); liveGloss.clear(); resetPrediction() }}>
                    Camera trực tiếp
                  </Button>
                  <Button disabled={captureBusy || recognizeMutation.isPending || sampleKeypointsMutation.isPending} variant={demoMode === "sample" ? "default" : "outline"}
                    onClick={() => { setDemoMode("sample"); liveGloss.clear(); resetPrediction() }}>
                    Mẫu dữ liệu có sẵn
                  </Button>
                </div>
                <label className="block space-y-1 text-sm">
                  <span>Câu dự kiến để đối chiếu</span>
                  <select aria-label="Câu dự kiến để đối chiếu" className="block h-10 w-full rounded border bg-background px-2"
                    value={demoId} disabled={captureBusy || recognizeMutation.isPending || sampleKeypointsMutation.isPending}
                    onChange={(event) => { setDemoId(event.target.value); resetPrediction() }}>
                    {demoSentences.map((item) => <option key={item.id} value={item.id}>{item.text}</option>)}
                  </select>
                </label>
                {chosenDemo?.guide ? (
                  <details>
                    <summary className="cursor-pointer text-sm font-medium">Xem hướng dẫn động tác trước khi quay</summary>
                    <video key={demoId} src={"/demo/" + chosenDemo.guide} controls playsInline preload="none" className="mt-2 w-full rounded-lg" />
                    <p className="mt-1 text-xs text-muted-foreground">Khung xương mẫu VSL-GH, phát chậm 0,5×. Khi ghi hình, thực hiện câu ở tốc độ tự nhiên.</p>
                  </details>
                ) : (
                  <p className="text-xs text-muted-foreground italic">
                    (Mẹo: Bạn có thể bấm sang tab <strong>Mẫu dữ liệu có sẵn</strong> để xem mô phỏng bộ khung xương 3D và chạy thử suy luận AI trực tiếp từ dataset)
                  </p>
                )}
                {demoMode === "sample" ? (
                  <Button loading={sampleKeypointsMutation.isPending} onClick={() => loadSampleKeypointsAndInfer(demoId, true)}>
                    Chạy model trên mẫu
                  </Button>
                ) : (
                  <fieldset disabled={captureBusy || recognizeMutation.isPending} className="space-y-2 text-sm">
                    <label className="flex items-start gap-2">
                      <input type="checkbox" checked={saveRecording} onChange={(event) => setSaveRecording(event.target.checked)} />
                      Tôi đồng ý lưu lượt thử tiếp theo trên máy chủ cục bộ, gồm video, tọa độ, câu dự kiến và kết quả model.
                    </label>
                    {saveRecording && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label>Mã người ký
                          <input aria-label="Mã người ký" value={signerId} maxLength={50} placeholder="Ví dụ P01" className="block h-10 w-full rounded border bg-background px-2"
                            onChange={(event) => setSignerId(event.target.value)} />
                        </label>
                        <label>Tập dùng cho lượt thử
                          <select aria-label="Tập dùng cho lượt thử" value={trialSplit} className="block h-10 w-full rounded border bg-background px-2"
                            onChange={(event) => setTrialSplit(event.target.value as "calibration" | "evaluation")}>
                            <option value="evaluation">Đánh giá · không chỉnh ngưỡng</option>
                            <option value="calibration">Hiệu chỉnh</option>
                          </select>
                        </label>
                      </div>
                    )}
                  </fieldset>
                )}
                {trialMessage && <p className="break-all text-sm" role="status">{trialMessage}</p>}
                {demoMode === "sample" && samplePlaybackData?.sentence_id !== "USER_INPUT" && samplePlaybackData && (
                  <div className="space-y-1 rounded border p-3 text-sm">
                    <p>Tham chiếu mẫu — {samplePlaybackData.ground_truth_translation}</p>
                    <p>Gloss tham chiếu — {samplePlaybackData.ground_truth_glosses.join(" → ")}</p>
                    <p>Kết quả model — {samplePlaybackData.recognition.translation || "Chưa có bản dịch được chấp nhận"}</p>
                  </div>
                )}
              </Card>
              <CameraStage
                autoStopRequested={liveGloss.update?.autoStop === true}
                glossContent={<GlossStrip update={liveGloss.update} glosses={glosses} predictedSentence={translation} />}
                onLiveCancel={liveGloss.clear}
                onLiveStart={() => { resetPrediction(); liveGloss.start() }}
                onLiveFrame={liveGloss.append}
                onLiveStop={liveGloss.stop}
                key={demoMode}
                showCameraControls={demoMode === "camera"}
                captureBlocked={saveRecording && !signerId.trim()}
                onCaptureBusyChange={setCaptureBusy}
                isAnalyzing={recognizeMutation.isPending}
                activeVideoName={activeVideoName}
                samplePlaybackData={samplePlaybackData}
                isLoadingSample={sampleKeypointsMutation.isPending}
                onUploadVideo={handleUploadVideo}
                onCameraActivated={() => {}}
                onSimulateUnknownSign={handleSimulateUnknownSign}
              />

              {/* Lối chuyển nhanh khi người dùng không muốn ký hiệu */}
              {!showFallbackOptions && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-5 py-3.5 text-sm text-muted-foreground">
                  <span>
                    💡 <strong>Phương thức 1:</strong> Đứng chính diện camera và làm ký hiệu hoặc tải video lên.
                  </span>
                  <button
                    type="button"
                    onClick={() => setForceShowFallback(true)}
                    className="cursor-pointer font-semibold text-primary underline underline-offset-4 hover:text-primary/80"
                  >
                    Không thuộc ký hiệu? Mở Bảng Chạm Trực Quan ➔
                  </button>
                </div>
              )}
            </div>

            {/* Cột phải: Kết quả nhận diện HOẶC Bảng Chạm Trực Quan Zero-Typing */}
            <div className="flex flex-col gap-4 lg:col-span-5">
              {/* NẾU PHƯƠNG THỨC 1 KHÔNG ĐƯỢC ➔ HIỂN THỊ BẢNG CHẠM ZERO-TYPING TẠI ĐÂY */}
              {showFallbackOptions ? (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-warning">
                      Chế Độ Chạm Trực Quan (Không Cần Gõ Chữ)
                    </span>
                    <button
                      type="button"
                      onClick={() => setForceShowFallback(false)}
                      className="text-xs text-muted-foreground underline hover:text-foreground"
                    >
                      Quay lại Phương thức 1 (Ký hiệu)
                    </button>
                  </div>

                  <FallbackAssistantPanel
                    isRecognized={isRecognized}
                    recognitionStatus={recognitionStatus}
                    fallbackMessage={fallbackMessage}
                    onRetryCamera={() => {
                      setForceShowFallback(false)
                      pushToast({
                        title: "Phương án 1: Thực hiện lại",
                        description: "Hãy đưa 2 bàn tay vào giữa khung hình và làm lại chậm hơn.",
                      })
                    }}
                    onPlaySampleGuide={() =>
                      loadSampleKeypointsAndInfer("SENT001", true)
                    }
                    onApplyFallbackText={handleApplyFallbackText}
                    onRequestHumanInterpreter={handleRequestHumanHelp}
                  />
                </div>
              ) : (
                /* KHI PHƯƠNG THỨC 1 HOẠT ĐỘNG BÌNH THƯỜNG */
                <div className="flex flex-col gap-4">
                  <RecognitionPanel
                    showGlosses={false}
                    liveUpdate={liveGloss.update?.phase === "finished" ? null : liveGloss.update}
                    glosses={glosses}
                    translation={translation}
                    vslText={vslText}
                    showVslOrder={showVslOrder}
                    confidence={confidence}
                    isPending={
                      parseMutation.isPending ||
                      recognizeMutation.isPending ||
                      sampleKeypointsMutation.isPending
                    }
                    isRecognized={isRecognized}
                    recognitionStatus={recognitionStatus}
                    fallbackMessage={fallbackMessage}
                    diagnostics={demoMode === "camera" ? recognizeMutation.data?.diagnostics : undefined}
                  />

                  {!isRecognized && (
                    <Button variant="outline" onClick={() => setForceShowFallback(true)}>
                      Mở phương án 2 — Bảng chạm trực quan
                    </Button>
                  )}

                  {capturedClauses.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5">
                      <span className="text-xs font-semibold text-muted-foreground">
                        Các ý đã ghép ({capturedClauses.length}):
                      </span>
                      {capturedClauses.map((clause, idx) => (
                        <Badge
                          key={`${clause.translation}-${idx}`}
                          variant="secondary"
                          className="gap-1.5 pr-1.5 text-xs"
                        >
                          <span>{clause.translation}</span>
                          <button
                            type="button"
                            aria-label={`Xóa ý ${idx + 1}`}
                            onClick={() =>
                              syncMergedClauses(
                                capturedClauses.filter((_, i) => i !== idx),
                              )
                            }
                            className="cursor-pointer rounded-full p-0.5 hover:bg-destructive/20 hover:text-destructive"
                          >
                            <X className="size-3" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                  )}

                  {translation && (
                    <ConfirmationBanner
                      frame={frame}
                      translation={translation}
                      glosses={glosses}
                      vslText={vslText}
                      showVslOrder={showVslOrder}
                      isSending={confirmMutation.isPending}
                      activeTicket={activeTicket}
                      doctorReply={doctorReply}
                      onConfirm={handleConfirm}
                      onOpenEdit={() => setForceShowFallback(true)}
                      isAppendingClause={isAppendingClause}
                      onAppendCameraClause={() => {
                        setIsAppendingClause((prev) => {
                          const next = !prev
                          if (next) {
                            pushToast({
                              title: "Chế độ quay nối tiếp",
                              description:
                                "Hãy quay hoặc tải thêm video câu tiếp theo bên trái — hệ thống sẽ tự ghép vào cùng hồ sơ.",
                            })
                          }
                          return next
                        })
                      }}
                      onRequestHumanHelp={handleRequestHumanHelp}
                      onAcknowledge={handleAcknowledge}
                      isAcking={ackMutation.isPending}
                    />
                  )}

                  {!translation && (
                    <Card className="flex flex-col items-center justify-center p-10 text-center text-muted-foreground border-dashed">
                      <Video className="size-10 mb-3 opacity-50" />
                      <p className="text-base font-semibold text-foreground">Chờ kết quả ký hiệu</p>
                      <p className="text-sm mt-1.5 max-w-md leading-relaxed">
                        Bấm <strong>[Bật Camera Tập Ký Hiệu]</strong> hoặc tải lên video ký hiệu để bắt đầu khai báo triệu chứng.
                      </p>
                    </Card>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 
        =========================================================================
        TRẠNG THÁI 2: PHIÊN ĐỐI THOẠI 2 CHIỀU TRỰC TIẾP (activeTicket !== null)
        Hỗ trợ hỏi đáp nhiều lượt: 1 chạm, Camera VSL, Sơ đồ cơ thể & VSL mẫu.
        ========================================================================= 
      */}
      {activeTicket && (
        <DialogueSession
          ticketNumber={activeTicket}
          messages={activeCase?.messages ?? []}
          doctorReply={doctorReply}
          qrPassEnabled={activeCase?.qr_pass_enabled ?? false}
          callStatus={activeCase?.call_status}
          assignedRoom={activeCase?.assigned_room}
          callVslText={activeCase?.call_vsl_text}
          showVslOrder={showVslOrder}
          isAcking={ackMutation.isPending}
          isConfirmingOnTheWay={onTheWayMutation.isPending}
          isSendingMessage={sendPatientMsgMutation.isPending}
          isAnalyzingVideo={recognizeMutation.isPending}
          onAcknowledge={handleAcknowledge}
          onConfirmOnTheWay={() =>
            onTheWayMutation.mutate(activeTicket, {
              onSuccess: () => {
                pushToast({
                  title: "Đã báo bác sĩ bạn đang vào phòng",
                  description: "Bác sĩ sẽ giữ lượt cho bạn.",
                  tone: "success",
                })
              },
            })
          }
          onSendPatientMessage={handleSendDialogueMessage}
          onRecognizeVideo={(file, live) => recognizeMutation.mutateAsync({ file, live })}
          onResetKiosk={handleResetKiosk}
        />
      )}
    </div>
  )
}
