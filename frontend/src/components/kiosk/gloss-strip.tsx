import { Badge } from "@/components/ui/badge"
import type { LiveGlossUpdate } from "@/lib/types"

export function GlossStrip({ update, glosses }: { update: LiveGlossUpdate | null; glosses: string[] }) {
  return <section aria-label="Chuỗi gloss dưới camera" className="space-y-2 rounded-xl border bg-accent/30 p-4">
    <h3 className="font-semibold">Chuỗi gloss dự đoán</h3>
    <div aria-live="polite" className="flex min-h-10 flex-wrap items-center gap-2">
      {(update ? update.stable : glosses).map((word, i) => <Badge variant="accent" key={"stable-" + i}>{word}</Badge>)}
      {update?.tentative.map((word, i) => <Badge variant="secondary" className="border-dashed" key={"pending-" + i}>{word} · tạm</Badge>)}
      {!(update ? update.stable.length + update.tentative.length : glosses.length) && <span className="text-sm text-muted-foreground">Chưa có gloss trong chuỗi hiện tại.</span>}
    </div>
    {update && <p role="status" className="text-sm">{update.message}</p>}
    {Boolean(update?.history?.length) && <div className="space-y-1 border-t pt-2 text-sm text-muted-foreground">
      <p>Đã xuất hiện trước đó (model đã sửa, chỉ để đối chiếu):</p>
      {update!.history!.map((words, i) => <p key={i}>{words.join(" → ")}</p>)}
    </div>}
    <p className="text-xs text-muted-foreground">Gloss “tạm” có thể đổi khi có thêm chuyển động. Lịch sử được giữ đến lượt ghi tiếp theo, không dùng để tự ghép câu.</p>
  </section>
}
