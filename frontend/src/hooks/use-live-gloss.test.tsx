import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { api } from "@/lib/api"
import { useLiveGloss } from "./use-live-gloss"
import type { GlossPrefixResponse } from "@/lib/types"

const response = (glosses: string[]): GlossPrefixResponse => ({
  gloss_sequence: glosses, translation: "", recognition_status: "collecting",
  model_ran: true, fallback_message: null, frames_processed: 12,
})
const frame = Array(411).fill(.5) as number[]

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers() })

it("shows incremental glosses and marks repeated prefix agreement", async () => {
  const request = vi.spyOn(api, "glossPrefix")
    .mockResolvedValueOnce(response(["TÔI"]))
    .mockResolvedValueOnce(response(["TÔI", "BỤNG-ĐAU"]))
    .mockResolvedValueOnce(response(["TÔI", "BỤNG-ĐAU"]))
  const { result } = renderHook(() => useLiveGloss())
  act(() => result.current.start())
  await act(async () => { for (let i = 0; i < 8; i++) result.current.append(frame, i/20) })
  expect(result.current.update?.tentative).toEqual(["TÔI"])
  expect(result.current.update?.stable).toEqual([])
  act(() => vi.advanceTimersByTime(450))
  await act(async () => result.current.append(frame, .45))
  expect(result.current.update?.stable).toEqual(["TÔI"])
  expect(result.current.update?.tentative).toEqual(["BỤNG-ĐAU"])
  act(() => vi.advanceTimersByTime(450))
  await act(async () => result.current.append(frame, .9))
  expect(result.current.update?.stable).toEqual(["TÔI", "BỤNG-ĐAU"])
  expect(Object.keys(request.mock.calls[0][0])).toEqual(["frames", "timestamps"])
  act(() => {
    const final = result.current.stop()
    expect(final.frames.length).toBe(10)
    expect(final.timestamps.length).toBe(10)
  })
  expect(result.current.update?.phase).toBe("finalizing")
})

it("does not overwrite a newer session with a late reply", async () => {
  let resolve!: (value: GlossPrefixResponse) => void
  const request = vi.spyOn(api, "glossPrefix").mockReturnValue(new Promise((r) => { resolve = r }))
  const { result } = renderHook(() => useLiveGloss())
  act(() => result.current.start())
  act(() => { for (let i = 0; i < 8; i++) result.current.append(frame, i/20) })
  act(() => { result.current.stop(); result.current.start() })
  await act(async () => resolve(response(["SAI"])))
  expect(result.current.update?.tentative).toEqual([])
  expect(request.mock.calls[0][1]?.aborted).toBe(true)
})

it("does not queue concurrent prefix calls and preserves glosses when tracking drops", async () => {
  const request = vi.spyOn(api, "glossPrefix")
    .mockResolvedValueOnce(response(["TÔI"]))
    .mockResolvedValueOnce({ ...response([]), model_ran: false, fallback_message: "Chưa thấy tay" })
  const { result } = renderHook(() => useLiveGloss())
  act(() => result.current.start())
  await act(async () => { for (let i = 0; i < 10; i++) result.current.append(frame, i/20) })
  expect(request).toHaveBeenCalledTimes(1)
  act(() => vi.advanceTimersByTime(450))
  await act(async () => result.current.append(frame, .9))
  expect(result.current.update?.tentative).toEqual(["TÔI"])
  expect(result.current.update?.message).toBe("Chưa thấy tay")
})

it("keeps earlier words in history after a revision and final failure", async () => {
  vi.spyOn(api, "glossPrefix").mockResolvedValueOnce(response(["TÔI", "ĐAU"]))
    .mockResolvedValueOnce(response(["TÔI"]))
  const { result } = renderHook(() => useLiveGloss())
  act(() => result.current.start())
  await act(async () => { for (let i = 0; i < 8; i++) result.current.append(frame, i/20) })
  act(() => vi.advanceTimersByTime(450))
  await act(async () => result.current.append(frame, .9))
  expect(result.current.update?.history).toEqual([["TÔI", "ĐAU"]])
  act(() => { result.current.stop(); result.current.finish() })
  expect(result.current.update?.phase).toBe("finished")
  expect(result.current.update?.history).toEqual([["TÔI", "ĐAU"]])
  act(() => result.current.start())
  expect(result.current.update?.history).toBeUndefined()
})

it("keeps the live hypothesis for review when final inference returns no gloss", async () => {
  vi.spyOn(api, "glossPrefix").mockResolvedValue(response(["TÔI", "ĐAU"]))
  const { result } = renderHook(() => useLiveGloss())
  act(() => result.current.start())
  await act(async () => { for (let i = 0; i < 8; i++) result.current.append(frame, i/20) })
  act(() => { result.current.stop(); result.current.finish([]) })
  expect(result.current.update?.stable).toEqual([])
  expect(result.current.update?.history).toEqual([["TÔI", "ĐAU"]])
})

function trackedFrame(x = .6) {
  const row = Array(411).fill(.5) as number[]
  row[27] = .35; row[30] = .65
  row.fill(0, 285, 348)
  for (let j = 348; j < 411; j += 3) row[j] = x
  return row
}
const ready = () => ({ ...response(["TÔI", "BỤNG-ĐAU"]), endpoint_ready: true,
  candidate_complete: true, tail_tracking_ok: true, lexical_evidence_ok: true, idle_seconds: 1.2 })

it("freezes exactly the qualified prefix after three agreements, then ignores later movement", async () => {
  vi.spyOn(api, "glossPrefix").mockResolvedValue(ready())
  const { result } = renderHook(() => useLiveGloss())
  act(() => result.current.start())
  await act(async () => { for (let i=0; i<8; i++) result.current.append(trackedFrame(), i/20) })
  expect(result.current.update?.autoStop).not.toBe(true)
  act(() => vi.advanceTimersByTime(450))
  await act(async () => result.current.append(trackedFrame(), .8))
  expect(result.current.update?.autoStop).not.toBe(true)
  act(() => vi.advanceTimersByTime(450))
  await act(async () => result.current.append(trackedFrame(), 1.25))
  expect(result.current.update?.autoStop).toBe(true)
  act(() => result.current.append(trackedFrame(.9), 1.3))
  let captured!: ReturnType<typeof result.current.stop>
  act(() => { captured = result.current.stop() })
  expect(captured.timestamps.at(-1)).toBe(1.25)
  expect(captured.auto_locked_glosses).toEqual(["TÔI", "BỤNG-ĐAU"])
  expect(captured.stop_reason).toBe("auto")
})

it("does not auto-lock when movement resumes while a request is in flight", async () => {
  let resolve!: (value: GlossPrefixResponse) => void
  vi.spyOn(api, "glossPrefix").mockResolvedValueOnce(ready()).mockResolvedValueOnce(ready())
    .mockImplementationOnce(() => new Promise(r => { resolve = r }))
  const { result } = renderHook(() => useLiveGloss())
  act(() => result.current.start())
  await act(async () => { for (let i=0; i<8; i++) result.current.append(trackedFrame(), i/20) })
  act(() => vi.advanceTimersByTime(450))
  await act(async () => result.current.append(trackedFrame(), .8))
  act(() => vi.advanceTimersByTime(450))
  act(() => result.current.append(trackedFrame(), 1.25))
  act(() => result.current.append(trackedFrame(.9), 1.3))
  await act(async () => resolve(ready()))
  expect(result.current.update?.autoStop).not.toBe(true)
})

it("never locks an incomplete or low-evidence sequence even after repeated agreement", async () => {
  const mock = vi.spyOn(api, "glossPrefix").mockResolvedValue({ ...ready(), candidate_complete: false })
  const { result } = renderHook(() => useLiveGloss())
  act(() => result.current.start())
  await act(async () => { for (let i=0; i<8; i++) result.current.append(trackedFrame(), i/20) })
  for (const t of [.8, 1.25, 1.7]) {
    act(() => vi.advanceTimersByTime(450))
    await act(async () => result.current.append(trackedFrame(), t))
  }
  expect(result.current.update?.autoStop).not.toBe(true)
  mock.mockResolvedValue({ ...ready(), lexical_evidence_ok: false })
  act(() => vi.advanceTimersByTime(450))
  await act(async () => result.current.append(trackedFrame(), 2.2))
  expect(result.current.update?.autoStop).not.toBe(true)
})

it("does not lock a late response after hand loss or a stale camera", async () => {
  let resolve!: (value: GlossPrefixResponse) => void
  const mock = vi.spyOn(api, "glossPrefix").mockResolvedValueOnce(ready()).mockResolvedValueOnce(ready())
    .mockImplementationOnce(() => new Promise(r => { resolve = r }))
  const { result } = renderHook(() => useLiveGloss())
  act(() => result.current.start())
  await act(async () => { for (let i=0; i<8; i++) result.current.append(trackedFrame(), i/20) })
  act(() => vi.advanceTimersByTime(450))
  await act(async () => result.current.append(trackedFrame(), .8))
  act(() => vi.advanceTimersByTime(450))
  act(() => result.current.append(trackedFrame(), 1.25))
  const missing = trackedFrame(); missing.fill(0, 348)
  act(() => result.current.append(missing, 1.3))
  await act(async () => resolve(ready()))
  expect(result.current.update?.autoStop).not.toBe(true)
  mock.mockImplementationOnce(() => new Promise(r => { resolve = r }))
  act(() => vi.advanceTimersByTime(450))
  act(() => result.current.append(trackedFrame(), 1.8))
  act(() => vi.advanceTimersByTime(500))
  await act(async () => resolve(ready()))
  expect(result.current.update?.autoStop).not.toBe(true)
})
