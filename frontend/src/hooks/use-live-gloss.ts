import * as React from "react"
import { captureStillQuiet } from "@/lib/live-endpoint"
import { api } from "@/lib/api"
import type { LiveGlossInput, LiveGlossUpdate, GlossPrefixResponse, CaptureStopReason } from "@/lib/types"

function sharedPrefix(a: string[], b: string[]) {
  let length = 0
  while (length < a.length && length < b.length && a[length] === b[length]) length++
  return b.slice(0, length)
}

export function useLiveGloss() {
  const [update, setUpdate] = React.useState<LiveGlossUpdate | null>(null)
  const state = React.useRef({
    agreements: 0, agreementSince: 0, lastObservedAt: -Infinity, locked: null as LiveGlossInput | null,
    epoch: 0, active: false, frames: [] as number[][], timestamps: [] as number[],
    busy: false, lastSent: -Infinity, previous: [] as string[], controller: null as AbortController | null,
  })
  const start = React.useCallback(() => {
    const s = state.current
    s.controller?.abort()
    state.current = { epoch: s.epoch + 1, active: true, frames: [], timestamps: [],
      agreements: 0, agreementSince: 0, lastObservedAt: -Infinity, locked: null,
      busy: false, lastSent: -Infinity, previous: [], controller: null }
    setUpdate({ phase: "recording", stable: [], tentative: [], message: "Đang chờ gloss đầu tiên…" })
  }, [])
  const append = React.useCallback((frame: number[], timestamp: number) => {
    const s = state.current
    if (!s.active || s.frames.length >= 450 ||
        (s.timestamps.length > 0 && timestamp <= s.timestamps[s.timestamps.length - 1])) return
    s.lastObservedAt = performance.now()
    s.frames.push(frame)
    s.timestamps.push(timestamp)
    if (s.frames.length < 8 || s.busy || performance.now() - s.lastSent < 400) return
    s.busy = true
    s.lastSent = performance.now()
    s.controller = new AbortController()
    const epoch = s.epoch
    const frames = s.frames.slice()
    const timestamps = s.timestamps.slice()
    api.glossPrefix({ frames, timestamps }, s.controller.signal)
      .then((result: GlossPrefixResponse) => {
        if (state.current.epoch !== epoch || !state.current.active) return
        if (!result.model_ran) {
          s.agreements = 0
          s.previous = []
          setUpdate((prev) => prev && ({ ...prev, message: result.fallback_message || "Đang chờ tín hiệu ký hiệu." }))
          return
        }
        const sequence = result.gloss_sequence
        const stable = sharedPrefix(s.previous, sequence)
        const same = sequence.length > 0 && JSON.stringify(s.previous) === JSON.stringify(sequence)
        s.agreements = same ? s.agreements + 1 : 1
        if (!same) s.agreementSince = timestamps[timestamps.length - 1]
        s.previous = sequence
        const canLock = result.endpoint_ready === true && result.candidate_complete === true &&
          result.tail_tracking_ok === true && result.lexical_evidence_ok === true &&
          s.agreements >= 3 && timestamps[timestamps.length - 1] - s.agreementSince >= .8 &&
          performance.now() - s.lastObservedAt < 300 &&
          captureStillQuiet(frames[frames.length - 1], s.frames.slice(frames.length),
            s.timestamps.slice(frames.length), timestamps[timestamps.length - 1])
        if (canLock) {
          s.locked = { frames, timestamps, auto_locked_glosses: sequence.slice() }
          s.active = false
        }
        setUpdate((prev) => {
          const before = prev ? [...prev.stable, ...prev.tentative] : []
          const history = prev?.history ?? []
          const revised = before.length > 0 && before.some((word, i) => sequence[i] !== word)
          const saved = revised && !history.some((words) => JSON.stringify(words) === JSON.stringify(before))
            ? [...history, before] : history
          return { phase: canLock ? "finalizing" : "recording", autoStop: canLock,
            stable: canLock ? sequence : stable, tentative: canLock ? [] : sequence.slice(stable.length), history: saved,
            message: canLock ? "Đã khóa đoạn ký và chuỗi gloss. Đang kiểm tra lại để tạo câu…"
              : result.fallback_message || (result.candidate_complete
                ? "Đã có chuỗi có thể tạo câu. Ký xong, nghỉ tay khoảng 1,2 giây trong khung để tự chốt."
                : "Đang nhận gloss. Bạn tiếp tục ký; chưa đủ điều kiện tự chốt.") }
        })
      })
      .catch((error: Error) => {
        if (state.current.epoch === epoch && error.name !== "AbortError") {
          s.agreements = 0
          s.previous = []
          setUpdate((prev) => prev && ({ ...prev, message: "Chưa nhận được cập nhật gloss. Đang thử tiếp…" }))
        }
      })
      .finally(() => { if (state.current.epoch === epoch) state.current.busy = false })
  }, [])
  const stop = React.useCallback((reason: CaptureStopReason = "manual"): LiveGlossInput => {
    const s = state.current
    s.active = false
    s.epoch++
    s.controller?.abort()
    setUpdate((prev) => prev && ({ ...prev, phase: "finalizing", message: "Đang hoàn tất gloss và tạo câu tiếng Việt…" }))
    return s.locked ? { ...s.locked, stop_reason: "auto" }
      : { frames: s.frames.slice(), timestamps: s.timestamps.slice(), stop_reason: reason }
  }, [])
  const finish = React.useCallback((sequence?: string[]) => {
    setUpdate((prev) => {
      if (!prev) return null
      const before = [...prev.stable, ...prev.tentative]
      const history = prev.history ?? []
      const changed = sequence && JSON.stringify(before) !== JSON.stringify(sequence)
      return { ...prev, phase: "finished",
        stable: sequence ?? prev.stable, tentative: sequence ? [] : prev.tentative,
        history: changed && before.length && !history.some((words) => JSON.stringify(words) === JSON.stringify(before))
          ? [...history, before] : history,
        message: sequence ? "Đã kết thúc lượt ghi. Kiểm tra chuỗi gloss cuối cùng bên dưới."
          : "Lỗi xử lý cuối lượt. Giữ lại gloss trực tiếp để bạn đối chiếu; chưa có câu được xác nhận." }
    })
  }, [])
  const clear = React.useCallback(() => {
    state.current.active = false
    state.current.epoch++
    state.current.controller?.abort()
    setUpdate(null)
  }, [])
  React.useEffect(() => () => {
    state.current.active = false
    state.current.epoch++
    state.current.controller?.abort()
  }, [])
  return { update, start, append, stop, finish, clear }
}
