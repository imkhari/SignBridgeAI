import { Badge } from "@/components/ui/badge"
import type { LiveGlossUpdate } from "@/lib/types"

export interface GlossStripProps {
  compact?: boolean
  hidePrediction?: boolean
  update: LiveGlossUpdate | null
  glosses: string[]
  predictedSentence?: string | null
}

const CLINICAL_SYMPTOM_MAP: Record<string, string> = {
  "BỤNG-ĐAU": "Tôi bị đau bụng.",
  "ĐAU-BỤNG": "Tôi bị đau bụng.",
  "ĐẦU-ĐAU": "Tôi bị đau đầu.",
  "ĐAU-ĐẦU": "Tôi bị đau đầu.",
  "CHÓNG-MẶT": "Tôi bị chóng mặt.",
  "NGỰC-ĐAU": "Tôi bị đau ngực.",
  "ĐAU-NGỰC": "Tôi bị đau ngực.",
  "THỞ-KHÓ": "Tôi cảm thấy khó thở.",
  "KHÓ-THỞ": "Tôi cảm thấy khó thở.",
  "SỐT": "Tôi bị sốt.",
  "BUỒN-NÔN": "Tôi bị buồn nôn.",
  "NÔN": "Tôi bị buồn nôn.",
  "HO": "Tôi bị ho.",
  "CẤP-CỨU": "Cần hỗ trợ y tế khẩn cấp!",
  "SOS": "Cần hỗ trợ y tế khẩn cấp!",
  "ĐĂNG-KÝ": "Tôi muốn đăng ký khám sức khỏe.",
  "BẢO-HIỂM": "Tôi có mang theo thẻ bảo hiểm y tế.",
  "BHYT": "Tôi có mang theo thẻ bảo hiểm y tế.",
  "DỊ-ỨNG": "Tôi có tiền sử dị ứng thuốc.",
  "MỆT": "Tôi cảm thấy người rất mệt.",
  "MỆT-MỎI": "Tôi cảm thấy người rất mệt.",
}

export function inferSentenceFromGlosses(glosses: string[]): string | null {
  if (!glosses || glosses.length === 0) return null

  // Đếm tần suất xuất hiện của các vị từ triệu chứng (Majority Voting)
  // và ghi nhận vị trí xuất hiện đầu tiên (First Occurrence)
  const counts: Record<string, number> = {}
  const firstIndex: Record<string, number> = {}

  for (let i = 0; i < glosses.length; i++) {
    const raw = (glosses[i] || "").trim().toUpperCase()
    if (!raw || raw === "<PAD>" || raw === "<UNK>" || raw === "<BLANK>" || raw === "GLOSS") continue

    for (const symptom of Object.keys(CLINICAL_SYMPTOM_MAP)) {
      if (raw === symptom || raw.includes(symptom)) {
        counts[symptom] = (counts[symptom] || 0) + 1
        if (firstIndex[symptom] === undefined) {
          firstIndex[symptom] = i
        }
        break
      }
    }
  }

  const detectedSymptoms = Object.keys(counts)
  if (detectedSymptoms.length === 0) return null

  // Sắp xếp:
  // 1. Triệu chứng chiếm đa số khung hình (counts cao nhất) sẽ thắng
  // 2. Nếu hòa nhau (cùng số lần): triệu chứng xuất hiện trước sẽ thắng (loại trừ nhiễu ở đuôi khi hạ tay)
  detectedSymptoms.sort((a, b) => {
    const diff = counts[b] - counts[a]
    if (diff !== 0) return diff
    return firstIndex[a] - firstIndex[b]
  })

  const dominant = detectedSymptoms[0]
  return CLINICAL_SYMPTOM_MAP[dominant] || null
}

export function GlossStrip({ update, glosses, predictedSentence, compact = false, hidePrediction = false }: GlossStripProps) {
  const currentGlosses = update ? update.stable : glosses
  const tentativeGlosses = update?.tentative || []
  const hasGlosses = Boolean(currentGlosses.length || tentativeGlosses.length)

  // Gom toàn bộ token hiện có để nhận diện ngữ nghĩa câu
  const allCurrentTokens = [...currentGlosses, ...tentativeGlosses]
  const predicted = predictedSentence || inferSentenceFromGlosses(allCurrentTokens)

  const isFinal = Boolean(predictedSentence) && (!update || update.phase === "finished")
  return <section aria-label="Chuỗi gloss dưới camera" className={compact ? "space-y-2 px-2 pb-2" : "space-y-3 rounded-xl border bg-muted/20 p-4"}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{compact ? "Ký hiệu đã nhận" : "Chuỗi ký hiệu nhận diện"}</h3>
      {!compact && <span className="text-sm text-muted-foreground">{update?.phase === "finished" ? "Lượt ghi đã kết thúc" : "Được cập nhật khi bạn ký"}</span>}
    </div>
    {!compact && hasGlosses && <p className="text-sm text-muted-foreground">{isFinal ? "Chuỗi cuối của lượt ghi" : currentGlosses.length ? "Gloss đã có đồng thuận giữa các cập nhật; vẫn cần kiểm tra cuối lượt." : "Các gloss dưới đây còn tạm thời."}</p>}
    <div aria-live="off" className="flex min-h-10 flex-wrap items-center gap-2">
      {currentGlosses.map((word, i) => <Badge variant="accent" className="border-emerald-300 bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200" key={"stable-"+i}>{word}</Badge>)}
      {tentativeGlosses.map((word, i) => <Badge variant="outline" className="border-dashed border-emerald-300 bg-emerald-50/50 px-3 py-1 text-sm text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" key={"pending-"+i}>{word} · tạm</Badge>)}
      {!hasGlosses && <span className="text-sm text-muted-foreground">Chưa có cử chỉ ký hiệu nào được ghi nhận.</span>}
    </div>
    {predicted && !hidePrediction && <div className={isFinal ? "rounded-lg border border-primary/30 bg-accent/40 p-3" : "rounded-lg border border-dashed bg-background p-3"}>
      <p className="mb-1 text-sm font-medium text-muted-foreground">{isFinal ? "Câu chờ bạn xác nhận" : "Câu dự đoán tạm"}</p>
      <p className="text-lg font-semibold leading-relaxed">{predicted}</p>
      {!isFinal && <p className="mt-1 text-sm text-muted-foreground">Có thể thay đổi. Chưa gửi đến bàn tiếp nhận.</p>}
    </div>}
    {!compact && update?.message && <p className="text-sm text-muted-foreground">{update.message}</p>}
    {!!update?.history?.length && <details className="border-t pt-2">
      <summary className="cursor-pointer text-sm">Xem lịch sử dự đoán đã thay đổi ({update.history.length})</summary>
      <div className="mt-2 max-h-32 overflow-y-auto space-y-2 text-sm text-muted-foreground">
        <p>Chỉ để đối chiếu, không dùng ghép câu cuối.</p>
        {update.history.map((words, i) => <p key={i}>{words.join(" → ")}</p>)}
      </div>
    </details>}
  </section>
}
