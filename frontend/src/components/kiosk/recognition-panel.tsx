import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import type { RecognitionStatus, MotionDiagnostics, LiveGlossUpdate } from "@/lib/types"
import { resolveVslDisplayText } from "@/lib/vsl-format"
import { cn } from "@/lib/utils"

interface RecognitionPanelProps {
  showGlosses?: boolean
  liveUpdate?: LiveGlossUpdate | null
  glosses: string[]
  translation: string
  vslText?: string | null
  showVslOrder?: boolean
  confidence: number
  isPending: boolean
  isRecognized?: boolean
  recognitionStatus?: RecognitionStatus
  fallbackMessage?: string | null
  diagnostics?: MotionDiagnostics
}

export function RecognitionPanel({
  showGlosses = true,
  liveUpdate,
  glosses,
  translation,
  vslText,
  showVslOrder = true,
  confidence,
  isPending,
  isRecognized = true,
  fallbackMessage,
  diagnostics,
}: RecognitionPanelProps) {
  const hasResult = Boolean(translation) || !isRecognized
  const resolvedVsl =
    isRecognized && hasResult
      ? resolveVslDisplayText({
          vslText,
          glosses,
          vietnameseText: translation,
        })
      : null

  const receiving = Boolean(liveUpdate && liveUpdate.phase !== "finished")
  return <Card className={cn("flex min-w-0 flex-col gap-4 p-5", !isRecognized && "border-warning/60")}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">Nội dung của bạn</h2>
      <Badge variant={!isRecognized ? "warning" : "secondary"}>
        {receiving ? liveUpdate?.phase === "recording" ? "Đang nhận ký hiệu" : "Đang kiểm tra câu"
          : isPending ? "Đang xử lý" : translation && isRecognized ? "Chờ xác nhận" : !isRecognized ? "Cần kiểm tra lại" : "Chưa bắt đầu"}
      </Badge>
    </div>
    <div className="rounded-xl border bg-muted/20 p-4" role="status">
      {receiving ? <p>{liveUpdate?.phase === "recording" ? "Bạn tiếp tục ký. Ký xong, giữ tay trong khung và nghỉ một chút để hệ thống tự chốt." : "Đã ghi xong. Đang kiểm tra câu."}</p>
        : isPending ? <p>Đang xử lý nội dung. Vui lòng chờ một chút.</p>
        : !isRecognized ? <p>{fallbackMessage || "Chưa nhận rõ ký hiệu. Hãy thử lại hoặc chọn bằng cách chạm."}</p>
        : translation ? <p className="text-xl font-semibold leading-relaxed">{translation}</p>
        : <p className="text-muted-foreground">Câu của bạn sẽ xuất hiện tại đây sau khi ký. Hãy kiểm tra nội dung trước khi gửi đến bàn tiếp nhận.</p>}
    </div>
    {translation && !receiving && isRecognized && <p className="text-sm text-muted-foreground">Kiểm tra nội dung trước khi xác nhận. Bạn có thể sửa hoặc quay lại.</p>}
    {showGlosses && <div className="flex flex-wrap gap-2" aria-live="off">
      {(receiving ? liveUpdate!.stable : glosses).map((word, i) => <Badge key={i} variant="secondary">{word}</Badge>)}
      {receiving && liveUpdate!.tentative.map((word, i) => <Badge variant="outline" key={"t"+i}>{word} · tạm</Badge>)}
    </div>}
    {showVslOrder && resolvedVsl && !receiving && <p className="text-sm"><strong>Thứ tự ký hiệu: </strong>{resolvedVsl}</p>}
    {hasResult && !receiving && <details className="border-t pt-3 text-sm">
      <summary className="cursor-pointer text-muted-foreground">Chi tiết xử lý</summary>
      <div className="mt-2 space-y-2 break-words text-muted-foreground">
        <p>{diagnostics?.confidence_kind === "ctc_probability_uncalibrated" ? "Điểm CTC" : "Điểm mô hình"}: {(confidence * 100).toFixed(1)}/100. Đây không phải tỷ lệ dịch đúng.</p>
        {diagnostics && <p>{diagnostics.model_ran ? "Đã chạy bộ nhận diện." : "Chưa đủ tín hiệu chạy nhận diện."} {diagnostics.duration_seconds}s · Khung hình có tay {diagnostics.hand_ratio}%</p>}
        {diagnostics?.candidate_translation && <p>Dự đoán chưa được chấp nhận: {diagnostics.candidate_translation}</p>}
        {diagnostics?.candidate_glosses?.length ? <p>{diagnostics.candidate_glosses.join(" → ")}</p> : null}
      </div>
    </details>}
  </Card>
}
