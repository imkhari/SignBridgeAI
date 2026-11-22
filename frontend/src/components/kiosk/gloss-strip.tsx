import { ArrowRight, Sparkles } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { LiveGlossUpdate } from "@/lib/types"

export interface GlossStripProps {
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

export function GlossStrip({ update, glosses, predictedSentence }: GlossStripProps) {
  const currentGlosses = update ? update.stable : glosses
  const tentativeGlosses = update?.tentative || []
  const hasGlosses = Boolean(currentGlosses.length || tentativeGlosses.length)

  // Gom toàn bộ token hiện có để nhận diện ngữ nghĩa câu
  const allCurrentTokens = [...currentGlosses, ...tentativeGlosses]
  const predicted = predictedSentence || inferSentenceFromGlosses(allCurrentTokens)

  return (
    <section aria-label="Chuỗi gloss dưới camera" className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-sm text-foreground flex items-center gap-1.5">
          <span>Chuỗi ký hiệu nhận diện:</span>
        </h3>
        {update?.message && (
          <span className="text-xs text-muted-foreground">{update.message}</span>
        )}
      </div>

      <div aria-live="polite" className="flex min-h-9 flex-wrap items-center gap-2">
        {currentGlosses.map((word, i) => (
          <Badge variant="accent" key={"stable-" + i} className="text-sm px-3 py-1 font-semibold">
            {word}
          </Badge>
        ))}
        {tentativeGlosses.map((word, i) => (
          <Badge variant="secondary" className="border-dashed text-xs opacity-75" key={"pending-" + i}>
            {word} · tạm
          </Badge>
        ))}

        {predicted && (
          <div className="inline-flex items-center gap-1.5 animate-in fade-in zoom-in-95 duration-200">
            <span className="text-muted-foreground font-bold text-base flex items-center px-1">
              <ArrowRight className="size-4 text-emerald-600 dark:text-emerald-400 stroke-[2.5]" />
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-1 text-sm font-bold text-emerald-800 dark:text-emerald-300 shadow-xs">
              <Sparkles className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>&ldquo;{predicted}&rdquo;</span>
            </span>
          </div>
        )}

        {!hasGlosses && (
          <span className="text-sm text-muted-foreground italic">
            Chưa có cử chỉ ký hiệu nào được ghi nhận.
          </span>
        )}
      </div>
    </section>
  )
}
