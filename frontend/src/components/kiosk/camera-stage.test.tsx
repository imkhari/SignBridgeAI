import type { ComponentProps } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"
import { CameraStage } from "./camera-stage"

let nextFrame: FrameRequestCallback | undefined
let sendTracker: Mock<(input: { image: HTMLVideoElement | HTMLCanvasElement }) => void>
let deliver: ((results: unknown) => void) | undefined
let sendFile: Mock<(file: File, live?: { frames: number[][]; timestamps: number[] }) => void>
let stopTrack: Mock<() => void>
let startRecorder: Mock<() => void>

function goodFrame() {
  const pose = Array.from({ length: 33 }, () => ({ x: .5, y: .5, z: 0, visibility: 1 }))
  pose[11].x = .35
  pose[12].x = .65
  return { poseLandmarks: pose, faceLandmarks: Array(468).fill({ x: .5, y: .3 }),
    rightHandLandmarks: Array(21).fill({ x: .4, y: .6 }) }
}

beforeEach(() => {
  vi.useFakeTimers()
  deliver = undefined
  nextFrame = undefined
  sendTracker = vi.fn()
  sendFile = vi.fn()
  stopTrack = vi.fn()
  startRecorder = vi.fn()
  vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => { nextFrame = callback; return 1 }))
  vi.stubGlobal("cancelAnimationFrame", vi.fn())
  Object.defineProperty(navigator, "mediaDevices", { configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue({
      getTracks: () => [{ stop: stopTrack }], getVideoTracks: () => [{ stop: stopTrack }],
    }) } })
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, {
    get: () => vi.fn(),
  }) as CanvasRenderingContext2D)
  window.Holistic = class {
    setOptions() {}
    onResults(callback: (results: unknown) => void) { deliver = callback }
    async send(input: { image: HTMLVideoElement | HTMLCanvasElement }) { sendTracker(input) }
    async close() {}
  } as unknown as NonNullable<Window["Holistic"]>
  vi.stubGlobal("MediaRecorder", class {
    static isTypeSupported() { return true }
    state = "inactive"
    mimeType = "video/webm"
    ondataavailable?: (event: { data: Blob }) => void
    onstop?: () => void
    start() { this.state = "recording"; startRecorder() }
    stop() { this.state = "inactive"; this.ondataavailable?.({ data: new Blob(["test"]) }); this.onstop?.() }
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete window.Holistic
  vi.useRealTimers()
})

async function prepare(props: Partial<ComponentProps<typeof CameraStage>> = {}) {
  const view = render(<CameraStage isAnalyzing={false} activeVideoName={null} onUploadVideo={sendFile} onCameraActivated={() => {}} {...props} />)
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Bật Camera Tập Ký Hiệu" })) })
  act(() => deliver?.(goodFrame()))
  act(() => vi.advanceTimersByTime(800))
  act(() => deliver?.(goodFrame()))
  return view
}

describe("camera capture lifecycle", () => {
  it("waits three seconds and uploads only on explicit stop", async () => {
    await prepare()
    fireEvent.click(screen.getByRole("button", { name: /Bắt đầu ghi/ }))
    expect(startRecorder).not.toHaveBeenCalled()
    for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(1000))
    expect(startRecorder).toHaveBeenCalledOnce()
    expect(sendFile).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: /Dừng và tạo câu/ }))
    expect(sendFile).toHaveBeenCalledOnce()
  })

  it("allows recording when preview tracking is lost", async () => {
    await prepare()
    fireEvent.click(screen.getByRole("button", { name: /Bắt đầu ghi/ }))
    act(() => deliver?.({}))
    for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(1000))
    expect(startRecorder).toHaveBeenCalledOnce()
    expect(sendFile).not.toHaveBeenCalled()
  })

  it("discards unfinished recording on unmount", async () => {
    await prepare()
    fireEvent.click(screen.getByRole("button", { name: /Bắt đầu ghi/ }))
    for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(1000))
    cleanup()
    expect(stopTrack).toHaveBeenCalled()
    expect(sendFile).not.toHaveBeenCalled()
  })
})

it("lets the user cancel a countdown before any recording", async () => {
  await prepare()
  fireEvent.click(screen.getByRole("button", { name: /Bắt đầu ghi/ }))
  fireEvent.click(screen.getByRole("button", { name: /Hủy đếm ngược/ }))
  act(() => vi.advanceTimersByTime(4000))
  expect(startRecorder).not.toHaveBeenCalled()
  expect(sendFile).not.toHaveBeenCalled()
})

it("reports a denied camera and can retry afterwards", async () => {
  const getUserMedia = vi.mocked(navigator.mediaDevices.getUserMedia)
  getUserMedia.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"))
  render(<CameraStage isAnalyzing={false} activeVideoName={null} onUploadVideo={sendFile} onCameraActivated={() => {}} />)
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Bật Camera Tập Ký Hiệu" })) })
  expect(screen.getAllByText(/Chưa được phép dùng camera/).length).toBeGreaterThan(0)
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Bật Camera Tập Ký Hiệu" })) })
  expect(deliver).toBeDefined()
  expect(sendFile).not.toHaveBeenCalled()
})

it("uses fifteen seconds only as a safety limit", async () => {
  await prepare()
  fireEvent.click(screen.getByRole("button", { name: /Bắt đầu ghi/ }))
  for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(1000))
  act(() => vi.advanceTimersByTime(9000))
  expect(sendFile).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(6000))
  expect(sendFile).toHaveBeenCalledOnce()
  expect(screen.getByRole("alert").textContent).toContain("15 giây")
})


it("tracks the native video and skips duplicate frames", async () => {
  await prepare()
  const video = document.querySelector("video")!
  Object.defineProperty(video, "readyState", { configurable: true, value: 2 })
  video.currentTime = 1
  await act(async () => { nextFrame?.(0) })
  expect(sendTracker).toHaveBeenCalledOnce()
  expect(sendTracker.mock.calls[0][0].image).toBe(video)
  act(() => vi.advanceTimersByTime(60))
  await act(async () => { nextFrame?.(0) })
  expect(sendTracker).toHaveBeenCalledOnce()
  video.currentTime = 2
  act(() => vi.advanceTimersByTime(60))
  await act(async () => { nextFrame?.(0) })
  expect(sendTracker).toHaveBeenCalledTimes(2)
})

it("does not count empty hand arrays as detected hands", async () => {
  await prepare()
  act(() => deliver?.({ ...goodFrame(), leftHandLandmarks: [], rightHandLandmarks: [] }))
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /Bắt đầu ghi/ }).disabled).toBe(false)
  expect(screen.getByText(/Bạn vẫn có thể ghi/)).toBeTruthy()
})


it("forwards observed 411-point frames during recording and attaches them at stop", async () => {
  const liveStart = vi.fn()
  const liveFrame = vi.fn()
  const packet = { frames: [frameForTest()], timestamps: [1.25] }
  const liveStop = vi.fn(() => packet)
  await prepare({ onLiveStart: liveStart, onLiveFrame: liveFrame, onLiveStop: liveStop })
  expect(liveFrame).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: /Bắt đầu ghi/ }))
  for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(1000))
  const video = document.querySelector("video")!
  video.currentTime = 1.25
  act(() => deliver?.(goodFrame()))
  expect(liveStart).toHaveBeenCalledOnce()
  const [frame, timestamp] = liveFrame.mock.calls[0]
  expect(frame).toHaveLength(411)
  expect(frame[27]).toBe(.35)
  expect(frame[30]).toBe(.65)
  expect(frame[285]).toBe(0)
  expect(frame[348]).toBe(.4)
  expect(timestamp).toBe(1.25)
  fireEvent.click(screen.getByRole("button", { name: /Dừng và tạo câu/ }))
  expect(liveStop).toHaveBeenCalledOnce()
  expect(sendFile.mock.calls[0][1]).toEqual(packet)
})

function frameForTest() { return Array(411).fill(.5) as number[] }

it("shows elapsed capture time and small-hand guidance without blocking recording", async () => {
  await prepare({ glossContent: <div>Gloss ngay dưới camera</div> })
  expect(screen.getByText("Gloss ngay dưới camera")).toBeTruthy()
  expect(screen.getByText(/Bàn tay đang nhỏ/)).toBeTruthy()
  expect(screen.getByText(/Ảnh camera:/).textContent).toContain("640 × 360")
  fireEvent.click(screen.getByRole("button", { name: /Bắt đầu ghi/ }))
  for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(1000))
  expect(screen.getByRole("timer").textContent).toContain("0s")
  act(() => vi.advanceTimersByTime(8000))
  expect(screen.getByRole("timer").textContent).toContain("8s")
  expect(sendFile).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(7000))
  expect(sendFile).toHaveBeenCalledOnce()
  expect(screen.queryByRole("timer")).toBeNull()
})


it("stops immediately on a qualified gloss lock and forwards the reason once", async () => {
  const stop = vi.fn(() => ({ frames: [], timestamps: [] }))
  const view = await prepare({ onLiveStop: stop })
  fireEvent.click(screen.getByRole("button", { name: /Bắt đầu ghi/ }))
  for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(1000))
  act(() => vi.advanceTimersByTime(4000))
  view.rerender(<CameraStage isAnalyzing={false} activeVideoName={null} onUploadVideo={sendFile}
    onCameraActivated={() => {}} onLiveStop={stop} autoStopRequested />)
  expect(stop).toHaveBeenCalledExactlyOnceWith("auto")
  expect(sendFile).toHaveBeenCalledOnce()
  act(() => vi.advanceTimersByTime(15000))
  expect(sendFile).toHaveBeenCalledOnce()
})

it("shows hand-loss guidance without opening technical details and has no stale nine-second instruction", async () => {
  await prepare()
  act(() => deliver?.({ ...goodFrame(), leftHandLandmarks: [], rightHandLandmarks: [] }))
  const hint = screen.getByText(/Chưa thấy rõ bàn tay/)
  expect(hint.closest("details")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: /Bắt đầu ghi/ }))
  for(let i=0;i<3;i++) act(()=>vi.advanceTimersByTime(1000))
  expect(screen.queryByText(/tối đa 9 giây/)).toBeNull()
  expect(screen.getByRole("timer").textContent).toContain("tự chốt")
})

it('puts the recording controls directly after the camera and before glosses in minimal mode', async()=>{
  await prepare({minimal:true,glossContent:<section aria-label="test gloss">TÔI</section>})
  const button=screen.getByRole('button',{name:/Bắt đầu ghi/})
  const video=document.querySelector('video')!
  const preview=video.parentElement!
  expect(preview.nextElementSibling?.contains(button)).toBe(true)
  expect(button.compareDocumentPosition(screen.getByRole('region',{name:'test gloss'})) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.queryByRole('button',{name:'Tải Video MP4'})).toBeNull()
  expect(screen.queryByText(/70 điểm/)).toBeNull()
  fireEvent.click(button)
  for(let i=0;i<3;i++) act(()=>vi.advanceTimersByTime(1000))
  expect(screen.getByRole('timer').textContent).toContain('1,2 giây')
})
