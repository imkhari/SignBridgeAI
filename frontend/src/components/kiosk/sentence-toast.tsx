import { useState } from "react"
import { X } from "lucide-react"
import { inferSentenceFromGlosses } from "./gloss-strip"
import type { LiveGlossUpdate } from "@/lib/types"

// Non-modal: it never takes keyboard focus or interrupts signing.
export function SentenceToast({ update }: { update: LiveGlossUpdate | null }) {
  const [dismissed, setDismissed] = useState<string | null>(null)
  if (!update || update.phase !== "recording") return null
  const sentence = inferSentenceFromGlosses([...update.stable, ...update.tentative])
  if (!sentence || sentence === dismissed) return null
  return <aside aria-label="Câu dự đoán tạm" className="fixed bottom-5 right-4 z-30 w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-emerald-200 bg-background/95 p-4 shadow-lg backdrop-blur-md sm:bottom-6 sm:right-6">
    <div className="flex items-center justify-between gap-3"><p className="text-sm font-medium text-muted-foreground">Câu dự đoán tạm</p>
      <button aria-label="Ẩn câu dự đoán tạm" className="rounded-lg p-2 text-muted-foreground hover:bg-muted" onClick={() => setDismissed(sentence)}><X className="size-4"/></button>
    </div>
    <p className="mt-1 text-xl font-semibold leading-snug">{sentence}</p>
    <p className="mt-2 text-xs text-muted-foreground">Bạn cứ tiếp tục ký. Câu này chưa được gửi.</p>
  </aside>
}
