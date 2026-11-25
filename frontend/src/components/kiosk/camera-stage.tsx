import * as React from "react"
import {
  Activity,
  Camera,
  CameraOff,
  CircleDot,
  Eye,
  FlaskConical,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Upload,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import type { SampleKeypointsResponse, LiveGlossInput, CaptureStopReason } from "@/lib/types"

interface CameraStageProps {
  minimal?: boolean
  showTechnicalDetails?: boolean
  autoStopRequested?: boolean
  glossContent?: React.ReactNode
  onLiveCancel?: () => void
  onLiveStart?: () => void
  onLiveFrame?: (frame: number[], timestamp: number) => void
  onLiveStop?: (reason?: CaptureStopReason) => LiveGlossInput
  showCameraControls?: boolean
  captureBlocked?: boolean
  onCaptureBusyChange?: (busy: boolean) => void
  isAnalyzing: boolean
  activeVideoName: string | null
  samplePlaybackData?: SampleKeypointsResponse | null
  isLoadingSample?: boolean
  onUploadVideo: (file: File, live?: LiveGlossInput) => void
  onCameraActivated: () => void
  onSimulateUnknownSign?: () => void
}

interface LandmarkPoint {
  x: number
  y: number
  z?: number
  visibility?: number
}

interface HolisticResults {
  poseLandmarks?: LandmarkPoint[]
  faceLandmarks?: LandmarkPoint[]
  leftHandLandmarks?: LandmarkPoint[]
  rightHandLandmarks?: LandmarkPoint[]
}

declare global {
  interface Window {
    Holistic?: new (config: { locateFile: (file: string) => string }) => {
      setOptions: (opts: Record<string, unknown>) => void
      onResults: (cb: (results: HolisticResults) => void) => void
      send: (input: { image: HTMLVideoElement | HTMLCanvasElement }) => Promise<void>
      close: () => Promise<void>
    }
  }
}

// 70 điểm khuôn mặt chuẩn trong pipeline 411/822 chiều của VSL
const FACE_LANDMARKS_70 = [
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 308, 324, 318, 402, 317,
  14, 87, 178, 88, 33, 7, 163, 144, 145, 153, 362, 382, 381, 380, 374, 373,
  46, 53, 52, 65, 55, 285, 295, 282, 283, 276, 168, 6, 197, 195, 5, 4, 1, 19,
  94, 10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379,
  378, 400, 377, 152,
]

// Khớp nối bàn tay (21 landmarks)
const HAND_EDGES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Ngón cái
  [0, 5], [5, 6], [6, 7], [7, 8],       // Ngón trỏ
  [0, 9], [9, 10], [10, 11], [11, 12],  // Ngón giữa
  [0, 13], [13, 14], [14, 15], [15, 16],// Ngón áp út
  [0, 17], [17, 18], [18, 19], [19, 20],// Ngón út
  [5, 9], [9, 13], [13, 17],            // Lòng bàn tay
]

// Khớp nối cơ thể (MediaPipe Pose 33-landmark indices cho Live Webcam)
const POSE_EDGES_33: [number, number][] = [
  [11, 12],                 // Hai vai
  [11, 13], [13, 15],       // Cánh tay trái
  [12, 14], [14, 16],       // Cánh tay phải
  [11, 23], [12, 24], [23, 24], // Thân trên
  [0, 11], [0, 12],         // Cổ - Đầu
]

// Khớp nối cơ thể trong file .npy (25-landmark subset của VSL-GH dataset)
const POSE_EDGES_25: [number, number][] = [
  [9, 10],                  // Hai vai
  [9, 11], [11, 13],        // Cánh tay trái
  [10, 12], [12, 14],       // Cánh tay phải
  [9, 19], [10, 20], [19, 20], // Thân trên
  [0, 9], [0, 10],          // Cổ - Đầu
]

const POSE_KEY_JOINTS_33 = [0, 11, 12, 13, 14, 15, 16, 23, 24]
const POSE_KEY_JOINTS_25 = [0, 9, 10, 11, 12, 13, 14, 19, 20]
const FINGERTIPS = new Set([4, 8, 12, 16, 20])

export function CameraStage({
  minimal = false,
  showTechnicalDetails = false,
  autoStopRequested = false,
  glossContent,
  onLiveCancel,
  onLiveStart,
  onLiveFrame,
  onLiveStop,
  showCameraControls = true,
  captureBlocked = false,
  onCaptureBusyChange,
  isAnalyzing,
  activeVideoName,
  samplePlaybackData,
  isLoadingSample = false,
  onUploadVideo,
  onCameraActivated,
  onSimulateUnknownSign,
}: CameraStageProps) {
  const liveCallbacks = React.useRef({ onLiveStart, onLiveFrame, onLiveStop, onLiveCancel })
  React.useEffect(() => {
    liveCallbacks.current = { onLiveStart, onLiveFrame, onLiveStop, onLiveCancel }
  }, [onLiveStart, onLiveFrame, onLiveStop, onLiveCancel])
  const [startingCamera, setStartingCamera] = React.useState(false)
  const cameraRequest = React.useRef(0)
  const cameraStream = React.useRef<MediaStream | null>(null)
  const [countdown, setCountdown] = React.useState<number | null>(null)
  const [readyForCapture, setReadyForCapture] = React.useState(false)
  const readinessSince = React.useRef<number | null>(null)
  const discardRecording = React.useRef(false)
  const uploadVideoRef = React.useRef(onUploadVideo)
  React.useEffect(() => { uploadVideoRef.current = onUploadVideo }, [onUploadVideo])
  const videoRef = React.useRef<HTMLVideoElement | null>(null)
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const sampleCanvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)
  const stopReasonRef = React.useRef<CaptureStopReason>("manual")
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null)
  const chunksRef = React.useRef<Blob[]>([])
  const timerRef = React.useRef<number | null>(null)
  const darkSkeletonRef = React.useRef<boolean>(false)

  const [isCameraOn, setIsCameraOn] = React.useState(false)
  const [cameraError, setCameraError] = React.useState<string | null>(null)
  const [isRecording, setIsRecording] = React.useState(false)
  const [recordDuration, setRecordDuration] = React.useState(0)
  const [darkSkeletonMode, setDarkSkeletonMode] = React.useState(false)
  const [isTrackerReady, setIsTrackerReady] = React.useState(false)
  const [trackerError, setTrackerError] = React.useState<string | null>(null)
  const [handDetailWarning, setHandDetailWarning] = React.useState<string | null>(null)
  const [cameraResolution, setCameraResolution] = React.useState("")
  const [trackedStats, setTrackedStats] = React.useState({
    pose: false,
    shoulders: false,
    face: false,
    leftHand: false,
    rightHand: false,
    totalPoints: 0,
  })

  // State cho trình phát khung xương mẫu (.npy)
  const [sampleFrameIdx, setSampleFrameIdx] = React.useState(0)
  const [isSamplePlaying, setIsSamplePlaying] = React.useState(true)

  React.useEffect(() => {
    darkSkeletonRef.current = darkSkeletonMode
  }, [darkSkeletonMode])

  // Khi có samplePlaybackData mới -> phát từ frame 0
  React.useEffect(() => {
    if (samplePlaybackData) {
      setSampleFrameIdx(0)
      setIsSamplePlaying(true)
    }
  }, [samplePlaybackData])

  // Vòng lặp phát khung xương mẫu (.npy) ở tốc độ 25 FPS khi không bật webcam
  React.useEffect(() => {
    if (isCameraOn || !samplePlaybackData || !isSamplePlaying) return
    const total = samplePlaybackData.frames.length
    if (total === 0) return

    const interval = window.setInterval(() => {
      setSampleFrameIdx((prev) => (prev + 1) % total)
    }, 1000 / (samplePlaybackData.fps || 25))

    return () => window.clearInterval(interval)
  }, [isCameraOn, samplePlaybackData, isSamplePlaying])

  // Vẽ frame hiện tại của file .npy lên sampleCanvasRef (giống hệt visualize_skeleton.py)
  React.useEffect(() => {
    if (isCameraOn || !samplePlaybackData) return
    const canvas = sampleCanvasRef.current
    if (!canvas) return
    const frameVec = samplePlaybackData.frames[sampleFrameIdx]
    if (!frameVec || frameVec.length < 411) return

    const w = 640
    const h = 360
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    // Nền tối chuẩn visualize_skeleton.py
    ctx.fillStyle = "rgb(18, 22, 32)"
    ctx.fillRect(0, 0, w, h)

    const getPt = (offset: number, idx: number): [number, number] | null => {
      const x = frameVec[offset + idx * 3]
      const y = frameVec[offset + idx * 3 + 1]
      if (!x && !y) return null
      return [x * w, y * h]
    }

    // 1. Vẽ 70 điểm mặt (offset 75..285)
    ctx.fillStyle = "rgb(140, 160, 190)"
    for (let i = 0; i < 70; i++) {
      const pt = getPt(75, i)
      if (pt) {
        ctx.beginPath()
        ctx.arc(pt[0], pt[1], 1.6, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // 2. Vẽ 25 điểm cơ thể Pose (offset 0..75)
    ctx.strokeStyle = "#00c8dc"
    ctx.lineWidth = 3.5
    ctx.lineCap = "round"
    for (const [i1, i2] of POSE_EDGES_25) {
      const p1 = getPt(0, i1)
      const p2 = getPt(0, i2)
      if (p1 && p2) {
        ctx.beginPath()
        ctx.moveTo(p1[0], p1[1])
        ctx.lineTo(p2[0], p2[1])
        ctx.stroke()
      }
    }
    for (const idx of POSE_KEY_JOINTS_25) {
      const pt = getPt(0, idx)
      if (pt) {
        ctx.beginPath()
        ctx.arc(pt[0], pt[1], 4, 0, Math.PI * 2)
        ctx.fillStyle = "#ffffff"
        ctx.fill()
        ctx.lineWidth = 2
        ctx.strokeStyle = "#00c8dc"
        ctx.stroke()
      }
    }

    // 3. Vẽ Bàn tay trái (offset 285..348, màu Xanh lá #00e68c)
    ctx.strokeStyle = "#00e68c"
    ctx.lineWidth = 3
    const wristL = getPt(0, 13)
    const rootL = getPt(285, 0)
    if (wristL && rootL) {
      ctx.beginPath()
      ctx.moveTo(wristL[0], wristL[1])
      ctx.lineTo(rootL[0], rootL[1])
      ctx.stroke()
    }
    for (const [i1, i2] of HAND_EDGES) {
      const p1 = getPt(285, i1)
      const p2 = getPt(285, i2)
      if (p1 && p2) {
        ctx.beginPath()
        ctx.moveTo(p1[0], p1[1])
        ctx.lineTo(p2[0], p2[1])
        ctx.stroke()
      }
    }
    for (let i = 0; i < 21; i++) {
      const pt = getPt(285, i)
      if (pt) {
        ctx.beginPath()
        ctx.arc(pt[0], pt[1], FINGERTIPS.has(i) ? 3.5 : 2.3, 0, Math.PI * 2)
        ctx.fillStyle = "#ffff64"
        ctx.fill()
      }
    }

    // 4. Vẽ Bàn tay phải (offset 348..411, màu Cam #ff783c)
    ctx.strokeStyle = "#ff783c"
    ctx.lineWidth = 3
    const wristR = getPt(0, 14)
    const rootR = getPt(348, 0)
    if (wristR && rootR) {
      ctx.beginPath()
      ctx.moveTo(wristR[0], wristR[1])
      ctx.lineTo(rootR[0], rootR[1])
      ctx.stroke()
    }
    for (const [i1, i2] of HAND_EDGES) {
      const p1 = getPt(348, i1)
      const p2 = getPt(348, i2)
      if (p1 && p2) {
        ctx.beginPath()
        ctx.moveTo(p1[0], p1[1])
        ctx.lineTo(p2[0], p2[1])
        ctx.stroke()
      }
    }
    for (let i = 0; i < 21; i++) {
      const pt = getPt(348, i)
      if (pt) {
        ctx.beginPath()
        ctx.arc(pt[0], pt[1], FINGERTIPS.has(i) ? 3.5 : 2.3, 0, Math.PI * 2)
        ctx.fillStyle = "#ffff64"
        ctx.fill()
      }
    }
  }, [isCameraOn, samplePlaybackData, sampleFrameIdx])

  // Tìm Gloss hiện tại theo frame trong samplePlaybackData
  const currentSampleGloss = React.useMemo(() => {
    if (!samplePlaybackData) return "---"
    const bounds = samplePlaybackData.gloss_frame_boundaries || []
    for (const b of bounds) {
      if (sampleFrameIdx >= b.start && sampleFrameIdx <= b.end) {
        return b.gloss
      }
    }
    // Nếu không có boundary chi tiết, chia đều theo tổng số frame
    const glosses = samplePlaybackData.recognition.gloss_sequence
    if (glosses.length > 0 && samplePlaybackData.num_frames > 0) {
      const idx = Math.min(
        glosses.length - 1,
        Math.floor((sampleFrameIdx / samplePlaybackData.num_frames) * glosses.length),
      )
      return glosses[idx]
    }
    return "---"
  }, [samplePlaybackData, sampleFrameIdx])

  // Vẽ khung xương 137 điểm Live Webcam lên Canvas
  const drawHolisticSkeleton = React.useCallback((results: HolisticResults) => {
    const canvas = canvasRef.current
    const video = videoRef.current
    if (!canvas || !video) return

    const w = video.videoWidth || 640
    const h = video.videoHeight || 360
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    ctx.clearRect(0, 0, w, h)

    if (darkSkeletonRef.current) {
      ctx.fillStyle = "rgb(18, 22, 32)"
      ctx.fillRect(0, 0, w, h)
    }

    const toXY = (pt?: LandmarkPoint): [number, number] | null => {
      if (!pt || (pt.x === 0 && pt.y === 0)) return null
      return [pt.x * w, pt.y * h]
    }

    // 1. Vẽ 70 điểm Khuôn mặt
    if (results.faceLandmarks) {
      ctx.fillStyle = "rgba(170, 190, 215, 0.85)"
      for (const idx of FACE_LANDMARKS_70) {
        const pt = toXY(results.faceLandmarks[idx])
        if (pt) {
          ctx.beginPath()
          ctx.arc(pt[0], pt[1], 1.8, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }

    // 2. Vẽ Khung cơ thể Pose
    if (results.poseLandmarks) {
      ctx.strokeStyle = "#00c8dc"
      ctx.lineWidth = 3.5
      ctx.lineCap = "round"
      for (const [i1, i2] of POSE_EDGES_33) {
        const p1 = toXY(results.poseLandmarks[i1])
        const p2 = toXY(results.poseLandmarks[i2])
        if (p1 && p2) {
          ctx.beginPath()
          ctx.moveTo(p1[0], p1[1])
          ctx.lineTo(p2[0], p2[1])
          ctx.stroke()
        }
      }

      for (const idx of POSE_KEY_JOINTS_33) {
        const pt = toXY(results.poseLandmarks[idx])
        if (pt) {
          ctx.beginPath()
          ctx.arc(pt[0], pt[1], 4.5, 0, Math.PI * 2)
          ctx.fillStyle = "#ffffff"
          ctx.fill()
          ctx.lineWidth = 2
          ctx.strokeStyle = "#00c8dc"
          ctx.stroke()
        }
      }
    }

    // 3. Vẽ Bàn tay trái
    if (results.leftHandLandmarks) {
      ctx.strokeStyle = "#00e68c"
      ctx.lineWidth = 3
      const wristL = toXY(results.poseLandmarks?.[15])
      const rootL = toXY(results.leftHandLandmarks[0])
      if (wristL && rootL) {
        ctx.beginPath()
        ctx.moveTo(wristL[0], wristL[1])
        ctx.lineTo(rootL[0], rootL[1])
        ctx.stroke()
      }

      for (const [i1, i2] of HAND_EDGES) {
        const p1 = toXY(results.leftHandLandmarks[i1])
        const p2 = toXY(results.leftHandLandmarks[i2])
        if (p1 && p2) {
          ctx.beginPath()
          ctx.moveTo(p1[0], p1[1])
          ctx.lineTo(p2[0], p2[1])
          ctx.stroke()
        }
      }

      for (let i = 0; i < results.leftHandLandmarks.length; i++) {
        const pt = toXY(results.leftHandLandmarks[i])
        if (pt) {
          ctx.beginPath()
          ctx.arc(pt[0], pt[1], FINGERTIPS.has(i) ? 3.8 : 2.6, 0, Math.PI * 2)
          ctx.fillStyle = "#ffff64"
          ctx.fill()
        }
      }
    }

    // 4. Vẽ Bàn tay phải
    if (results.rightHandLandmarks) {
      ctx.strokeStyle = "#ff783c"
      ctx.lineWidth = 3
      const wristR = toXY(results.poseLandmarks?.[16])
      const rootR = toXY(results.rightHandLandmarks[0])
      if (wristR && rootR) {
        ctx.beginPath()
        ctx.moveTo(wristR[0], wristR[1])
        ctx.lineTo(rootR[0], rootR[1])
        ctx.stroke()
      }

      for (const [i1, i2] of HAND_EDGES) {
        const p1 = toXY(results.rightHandLandmarks[i1])
        const p2 = toXY(results.rightHandLandmarks[i2])
        if (p1 && p2) {
          ctx.beginPath()
          ctx.moveTo(p1[0], p1[1])
          ctx.lineTo(p2[0], p2[1])
          ctx.stroke()
        }
      }

      for (let i = 0; i < results.rightHandLandmarks.length; i++) {
        const pt = toXY(results.rightHandLandmarks[i])
        if (pt) {
          ctx.beginPath()
          ctx.arc(pt[0], pt[1], FINGERTIPS.has(i) ? 3.8 : 2.6, 0, Math.PI * 2)
          ctx.fillStyle = "#ffff64"
          ctx.fill()
        }
      }
    }

    if (mediaRecorderRef.current?.state === "recording") {
      const poseIndices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27, 28]
      const frame: number[] = []
      for (const [points, indices] of [
        [results.poseLandmarks, poseIndices],
        [results.faceLandmarks, FACE_LANDMARKS_70],
        [results.leftHandLandmarks, Array.from({ length: 21 }, (_, i) => i)],
        [results.rightHandLandmarks, Array.from({ length: 21 }, (_, i) => i)],
      ] as [LandmarkPoint[] | undefined, number[]][]) {
        for (const index of indices) {
          const point = points?.[index]
          frame.push(point?.x ?? 0, point?.y ?? 0, point?.z ?? 0)
        }
      }
      liveCallbacks.current.onLiveFrame?.(frame, video.currentTime)
    }

    const leftShoulder = results.poseLandmarks?.[11]
    const rightShoulder = results.poseLandmarks?.[12]
    const shoulders = Boolean(leftShoulder && rightShoulder &&
      (leftShoulder.visibility ?? 0) >= 0.5 && (rightShoulder.visibility ?? 0) >= 0.5 &&
      Math.hypot(leftShoulder.x - rightShoulder.x, leftShoulder.y - rightShoulder.y) > 0.05)
    const hasPose = Boolean(results.poseLandmarks)
    const hasFace = Boolean(results.faceLandmarks)
    const hasL = results.leftHandLandmarks?.length === 21
    const hasR = results.rightHandLandmarks?.length === 21
    const pts = (hasPose ? 25 : 0) + (hasFace ? 70 : 0) + (hasL ? 21 : 0) + (hasR ? 21 : 0)

    const hands = [results.leftHandLandmarks, results.rightHandLandmarks].filter(
      (points): points is LandmarkPoint[] => points?.length === 21)
    const handWidths = hands.map((points) => (Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x))) * w)
    setCameraResolution(String(w) + " × " + String(h))
    setHandDetailWarning(!hands.length ? "Chưa thấy rõ bàn tay. Đưa tay vào khung, tránh che tay vào người và giữ đủ ánh sáng."
      : handWidths.every(width => width < 60) ? "Bàn tay đang nhỏ trong ảnh. Tiến gần camera hơn để ngón tay rõ hơn; không cần lấy toàn thân." : null)
    const ready = shoulders && hasFace && (hasL || hasR)
    if (!ready) readinessSince.current = null
    else if (readinessSince.current === null) readinessSince.current = performance.now()
    setReadyForCapture(ready && readinessSince.current !== null &&
      performance.now() - readinessSince.current >= 700)
    setTrackedStats({
      shoulders,
      pose: hasPose,
      face: hasFace,
      leftHand: hasL,
      rightHand: hasR,
      totalPoints: pts,
    })
  }, [])

  // Chạy vòng lặp MediaPipe Holistic (từ assets local /mediapipe/holistic/) khi Camera bật
  React.useEffect(() => {
    if (!isCameraOn) {
      setIsTrackerReady(false)
      setTrackerError(null)
      setReadyForCapture(false)
      readinessSince.current = null
      setTrackedStats({ shoulders: false, pose: false, face: false, leftHand: false, rightHand: false, totalPoints: 0 })
      const canvas = canvasRef.current
      if (canvas) {
        const ctx = canvas.getContext("2d")
        ctx?.clearRect(0, 0, canvas.width, canvas.height)
      }
      return
    }

    let active = true
    let rafId = 0
    let gotFirstResult = false
    let holisticInstance: InstanceType<NonNullable<Window["Holistic"]>> | null = null

    const initTimeoutId = window.setTimeout(() => {
      if (active && !gotFirstResult) {
        setTrackerError("Khung xương preview chưa sẵn sàng (vẫn ghi hình gửi AI bình thường)")
      }
    }, 10000)

    const initAndRun = async () => {
      if (!window.Holistic) {
        const ok = await new Promise<boolean>((resolve) => {
          const existing = document.querySelector<HTMLScriptElement>(
            'script[data-mediapipe-holistic="local"]',
          )
          if (existing) {
            existing.addEventListener("load", () => resolve(true), { once: true })
            existing.addEventListener("error", () => resolve(false), { once: true })
            return
          }
          const script = document.createElement("script")
          script.src = "/mediapipe/holistic/holistic.js"
          script.dataset.mediapipeHolistic = "local"
          script.onload = () => resolve(true)
          script.onerror = () => {
            script.remove()
            resolve(false)
          }
          document.head.appendChild(script)
        })
        if (!ok && active) {
          setTrackerError("Không tải được bộ vẽ khung xương cục bộ (vẫn ghi hình bình thường)")
          return
        }
      }

      if (!active || !window.Holistic) return

      try {
        holisticInstance = new window.Holistic({
          locateFile: (file: string) => `/mediapipe/holistic/${file}`,
        })

        holisticInstance.setOptions({
          modelComplexity: 1,
          smoothLandmarks: true,
          enableSegmentation: false,
          refineFaceLandmarks: false,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        })

        holisticInstance.onResults((res: HolisticResults) => {
          if (!active) return
          gotFirstResult = true
          window.clearTimeout(initTimeoutId)
          setTrackerError(null)
          setIsTrackerReady(true)
          drawHolisticSkeleton(res)
        })
      } catch {
        if (active) {
          setTrackerError("Không khởi tạo được khung xương preview (vẫn ghi hình bình thường)")
        }
        return
      }

      // Hand crops retain source detail when Holistic receives the native video.
      let lastVideoTime = -1
      let lastProcessedAt = -Infinity
      let busy = false
      const tick = async () => {
        if (!active) return
        const video = videoRef.current
        if (video && video.readyState >= 2 && !busy && holisticInstance &&
            video.currentTime !== lastVideoTime && performance.now() - lastProcessedAt >= 50) {
          lastVideoTime = video.currentTime
          lastProcessedAt = performance.now()
          busy = true
          try {
            await holisticInstance.send({ image: video })
          } catch {
            setReadyForCapture(false)
            readinessSince.current = null
            setTrackerError("Không xử lý được khung hình camera. Hãy tắt rồi bật lại camera.")
          }
          busy = false
        }
        if (active) {
          rafId = window.requestAnimationFrame(tick)
        }
      }

      rafId = window.requestAnimationFrame(tick)
    }

    initAndRun()

    return () => {
      active = false
      window.clearTimeout(initTimeoutId)
      if (rafId) window.cancelAnimationFrame(rafId)
      if (holisticInstance) {
        holisticInstance.close().catch(() => {})
      }
    }
  }, [isCameraOn, drawHolisticSkeleton])

  const stopRecording = React.useCallback((reason: CaptureStopReason = "manual") => {
    stopReasonRef.current = reason
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop()
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    setIsRecording(false)
  }, [])

  React.useEffect(() => {
    if (autoStopRequested && isRecording) stopRecording("auto")
  }, [autoStopRequested, isRecording, stopRecording])

  const stopCamera = React.useCallback(() => {
    cameraRequest.current += 1
    setCountdown(null)
    stopRecording()
    setRecordDuration(0)
    const stream = cameraStream.current
    cameraStream.current = null
    stream?.getTracks().forEach((track) => track.stop())
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setIsCameraOn(false)
  }, [stopRecording])

  React.useEffect(() => {
    discardRecording.current = false
    return () => {
      discardRecording.current = true
      liveCallbacks.current.onLiveCancel?.()
      stopCamera()
    }
  }, [stopCamera])

  const handleToggleCamera = async () => {
    setCameraError(null)
    if (isCameraOn) {
      stopCamera()
      return
    }
    setStartingCamera(true)
    const requestId = ++cameraRequest.current
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
        audio: false,
      })
      if (cameraRequest.current !== requestId || discardRecording.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      cameraStream.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
      }
      setIsCameraOn(true)
      onCameraActivated()
    } catch (error) {
      const name = error instanceof DOMException ? error.name : ""
      setCameraError(name === "NotAllowedError"
        ? "Chưa được phép dùng camera. Hãy cấp quyền cho trang trong trình duyệt, rồi thử lại."
        : name === "NotReadableError"
          ? "Camera đang bận hoặc không đọc được. Hãy đóng ứng dụng khác đang dùng camera."
          : "Chưa tìm thấy camera khả dụng. Bạn có thể chọn mẫu có sẵn hoặc bảng chạm.")
      onCameraActivated()
    } finally {
      setStartingCamera(false)
    }
  }

  const handleStartRecording = React.useCallback(() => {
    const stream = videoRef.current?.srcObject as MediaStream | null
    if (!stream) return

    const upload = uploadVideoRef.current
    chunksRef.current = []
    let mimeType = "video/webm"
    if (typeof MediaRecorder !== "undefined") {
      if (MediaRecorder.isTypeSupported("video/webm;codecs=vp9")) {
        mimeType = "video/webm;codecs=vp9"
      } else if (MediaRecorder.isTypeSupported("video/webm")) {
        mimeType = "video/webm"
      } else if (MediaRecorder.isTypeSupported("video/mp4")) {
        mimeType = "video/mp4"
      }
    }

    try {
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data)
        }
      }
      recorder.onstop = () => {
        if (!discardRecording.current && chunksRef.current.length > 0) {
          const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "video/webm" })
          const ext = blob.type.includes("mp4") ? "mp4" : "webm"
          const file = new File([blob], `live_gesture_${Date.now()}.${ext}`, { type: blob.type })
          upload(file, liveCallbacks.current.onLiveStop?.(stopReasonRef.current))
        } else if (!discardRecording.current) {
          liveCallbacks.current.onLiveCancel?.()
          setCameraError("Chưa ghi được video. Hãy thử lại.")
        }
      }

      stopReasonRef.current = "manual"
      liveCallbacks.current.onLiveStart?.()
      recorder.start(100)
      mediaRecorderRef.current = recorder
      setIsRecording(true)
      setRecordDuration(0)

      if (timerRef.current) window.clearInterval(timerRef.current)
      const startTime = Date.now()
      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startTime) / 1000)
        setRecordDuration(elapsed)
        if (elapsed >= 15) {
          stopReasonRef.current = "timeout"
          setCameraError("Đã đạt giới hạn 15 giây mà chưa tự chốt được. Gloss được giữ lại để kiểm tra; hãy quay lại nếu cần.")
          if (recorder.state !== "inactive") {
            recorder.stop()
          }
          if (timerRef.current) {
            window.clearInterval(timerRef.current)
            timerRef.current = null
          }
          setIsRecording(false)
        }
      }, 500)
    } catch (err) {
      liveCallbacks.current.onLiveCancel?.()
      setCameraError("Trình duyệt không ghi được video. Hãy thử Chrome hoặc dùng bảng chạm.")
      console.error("Lỗi khi khởi động MediaRecorder:", err)
    }
  }, [])

  React.useEffect(() => {
    onCaptureBusyChange?.(isRecording || countdown !== null)
    return () => onCaptureBusyChange?.(false)
  }, [isRecording, countdown, onCaptureBusyChange])

  React.useEffect(() => {
    if (countdown === null) return
    const timeout = window.setTimeout(() => {
      if (countdown === 1) {
        setCountdown(null)
        setCameraError(null)
        handleStartRecording()
      } else {
        setCountdown(countdown - 1)
      }
    }, 1000)
    return () => window.clearTimeout(timeout)
  }, [countdown, handleStartRecording])

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      uploadVideoRef.current(file)
      e.target.value = ""
    }
  }

  return (
    <Card className={minimal ? "flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl p-2 sm:p-3 shadow-sm" : "flex min-w-0 flex-col gap-3 p-4 sm:p-5"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="size-5 text-primary" aria-hidden />
          <h2 className="text-lg font-semibold">Camera ký hiệu</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCameraOn && (!minimal || showTechnicalDetails) && (
            <Button
              size="sm"
              variant={darkSkeletonMode ? "default" : "outline"}
              onClick={() => setDarkSkeletonMode((v) => !v)}
              className="h-7 px-2.5 text-xs"
            >
              {darkSkeletonMode ? <Eye className="size-3.5" /> : <Sparkles className="size-3.5" />}
              {darkSkeletonMode ? "Hiện Camera thật" : "Chỉ hiện khung xương"}
            </Button>
          )}

          <Badge variant={isRecording ? "destructive" : isCameraOn || isAnalyzing ? "accent" : "secondary"}>
            {isRecording
              ? `Đang ghi ${recordDuration}s · Tự chốt khi ký xong`
              : isAnalyzing || isLoadingSample
                ? "Đang nhận diện ký hiệu…"
                : isCameraOn
                  ? "Camera đang bật"
                  : samplePlaybackData
                    ? `Đang phát mẫu: ${samplePlaybackData.video_id}`
                    : "Sẵn sàng"}
          </Badge>
        </div>
      </div>

      <div className={minimal ? "relative aspect-video max-h-[calc(100dvh-19rem)] min-h-44 w-full overflow-hidden rounded-xl bg-[#101820]" : "relative aspect-video w-full overflow-hidden rounded-xl border bg-[#121620]"}>
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={isCameraOn ? "size-full object-contain" : "hidden"}
        />

        {/* Canvas vẽ trực tiếp 137 điểm Khung xương MediaPipe Holistic từ Webcam */}
        <canvas
          ref={canvasRef}
          className={
            isCameraOn
              ? "pointer-events-none absolute inset-0 size-full object-contain"
              : "hidden"
          }
        />

        {/* Canvas phát mẫu chuyển động 137 điểm từ file .npy trong Dataset khi chưa bật Webcam */}
        <canvas
          ref={sampleCanvasRef}
          className={
            !isCameraOn && samplePlaybackData
              ? "size-full object-contain"
              : "hidden"
          }
        />

        {/* HUD hiển thị thông tin Frame + Gloss + Câu dịch giống hệt visualize_skeleton.py */}
        {!isCameraOn && samplePlaybackData && (
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1 rounded-xl bg-slate-950/85 px-3.5 py-2 text-xs text-slate-200 backdrop-blur-md border border-slate-800">
                <p className="font-mono text-[11px] text-slate-400">
                  {samplePlaybackData.sentence_id === "USER_INPUT" ? "Video vừa quay" : "Mẫu tham chiếu"}: {samplePlaybackData.video_id} (Frame {sampleFrameIdx + 1}/{samplePlaybackData.num_frames})
                </p>
                <p className="text-sm font-bold text-amber-400">
                  Động tác tham chiếu:{" "}
                  <span className="font-mono text-emerald-400">{samplePlaybackData.sentence_id === "USER_INPUT" ? "Chưa có chú thích thủ công" : "[" + currentSampleGloss + "]"}</span>
                </p>
                <p className="text-xs font-medium text-white">
                  Dịch (AI): {samplePlaybackData.recognition.translation || "Chưa nhận diện được"}
                </p>
              </div>

              <div className="pointer-events-auto flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setIsSamplePlaying((p) => !p)}
                >
                  {isSamplePlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                  {isSamplePlaying ? "Tạm dừng" : "Tiếp tục"}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => {
                    setSampleFrameIdx(0)
                    setIsSamplePlaying(true)
                  }}
                >
                  <RotateCcw className="size-3.5" />
                  Xem lại từ đầu
                </Button>
              </div>
            </div>

            <div className="hidden sm:flex flex-wrap items-center justify-center gap-4 self-center rounded-full bg-slate-950/85 px-4 py-1 text-xs font-medium text-white border border-slate-800">
              <span className="flex items-center gap-1.5 text-[#00e68c]">
                <span className="size-2.5 rounded-full bg-[#00e68c]" />
                Xanh lá: Tay trái
              </span>
              <span className="flex items-center gap-1.5 text-[#ff783c]">
                <span className="size-2.5 rounded-full bg-[#ff783c]" />
                Cam: Tay phải
              </span>
              <span className="flex items-center gap-1.5 text-[#00c8dc]">
                <span className="size-2.5 rounded-full bg-[#00c8dc]" />
                Xanh dương: Cơ thể
              </span>
            </div>
          </div>
        )}

        {!isCameraOn && !samplePlaybackData && (
          <div className="flex size-full flex-col items-center justify-center gap-3 p-6 text-center text-white">
            <Camera className="size-10 text-primary" aria-hidden />
            <div className="max-w-md space-y-1">
              <p className="text-base font-semibold">
                {isAnalyzing
                  ? `Đang phân tích video: ${activeVideoName ?? "mẫu"}`
                  : showCameraControls ? "Sẵn sàng nhận ký hiệu" : "Chọn câu và bấm Chạy model trên mẫu"}
              </p>
              <p className="text-sm text-slate-400">
                {cameraError ??
                  (showCameraControls ? minimal ? "Đưa thân trên và tay vào khung rồi bắt đầu ký." : "Đứng chính diện trước Camera để thực hiện ký hiệu hoặc tải lên video MP4." : "Mẫu dùng tọa độ đã trích xuất, kết quả model được đối chiếu với chú thích gốc.")}
              </p>
            </div>
          </div>
        )}

        {isCameraOn && (
          <>
            <div className="pointer-events-none absolute inset-2 rounded-lg border border-dashed border-emerald-400/60" />

            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex max-w-full items-center gap-2 rounded-lg bg-background/85 px-3 py-1.5 text-xs font-medium backdrop-blur-md shadow-sm">
                {isRecording ? (
                  <>
                    <span className="size-2.5 rounded-full bg-red-600" />
                    <span className="font-semibold text-red-600 dark:text-red-400">
                      Đang ghi: {recordDuration}s · Tự chốt khi ký xong
                    </span>
                  </>
                ) : trackerError ? (
                  <>
                    <span className="size-2.5 rounded-full bg-amber-500" />
                    <span className="text-amber-700 dark:text-amber-300">{trackerError}</span>
                  </>
                ) : !isTrackerReady ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin text-primary" />
                    <span>Đang chuẩn bị theo dõi tay…</span>
                  </>
                ) : minimal && !showTechnicalDetails ? (
                  <>
                    <span className={`size-2 rounded-full ${readyForCapture ? "bg-success" : "bg-amber-500"}`} />
                    <span>
                      {readyForCapture
                        ? "Đã thấy rõ tay và mặt"
                        : "Đưa tay và mặt vào giữa khung"}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="size-2 rounded-full bg-success" />
                    <span>
                      Vai: {trackedStats.shoulders ? "✓" : "Chưa rõ"} • Mặt: {trackedStats.face ? "✓" : "—"} • Tay trái:{" "}
                      <strong className={trackedStats.leftHand ? "text-emerald-500" : "text-muted-foreground"}>
                        {trackedStats.leftHand ? "✓" : "Chưa thấy"}
                      </strong>{" "}
                      • Tay phải:{" "}
                      <strong className={trackedStats.rightHand ? "text-orange-500" : "text-muted-foreground"}>
                        {trackedStats.rightHand ? "✓" : "Chưa thấy"}
                      </strong>
                    </span>
                  </>
                )}
              </div>
            </div>

            {(!minimal || showTechnicalDetails) && (
            <div className="flex flex-wrap items-center justify-center gap-4 self-center rounded-full bg-slate-950/80 px-4 py-1 text-xs font-medium text-white backdrop-blur-md">
              <span className="flex items-center gap-1.5 text-[#00e68c]">
                <span className="size-2.5 rounded-full bg-[#00e68c]" />
                Xanh lá: Tay trái (21 điểm)
              </span>
              <span className="flex items-center gap-1.5 text-[#ff783c]">
                <span className="size-2.5 rounded-full bg-[#ff783c]" />
                Cam: Tay phải (21 điểm)
              </span>
              <span className="flex items-center gap-1.5 text-[#00c8dc]">
                <span className="size-2.5 rounded-full bg-[#00c8dc]" />
                Xanh dương: Cơ thể (25 điểm)
              </span>
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="size-2 rounded-full bg-slate-300" />
                Chấm xám: Mặt (70 điểm)
              </span>
            </div>
            )}
          </div>
          </>
        )}
      </div>


      {showCameraControls && (
        <div className="flex flex-wrap items-center justify-center gap-2.5 py-1">
          {!isCameraOn ? (
            <Button
              size="lg"
              variant="default"
              className="w-full max-w-md sm:w-80 font-semibold"
              disabled={startingCamera || isAnalyzing}
              onClick={handleToggleCamera}
            >
              <Camera />
              Bật Camera Tập Ký Hiệu
            </Button>
          ) : (
            <>
              {isRecording ? (
                <Button
                  size="lg"
                  variant="destructive"
                  className="w-full max-w-md flex-none sm:w-80 font-semibold shadow-md"
                  onClick={() => stopRecording()}
                >
                  <Square className="size-4 fill-current mr-1.5" />
                  Dừng và tạo câu
                </Button>
              ) : (
                <Button
                  size="lg"
                  className="w-full max-w-md flex-none sm:w-80 font-semibold bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs"
                  disabled={isAnalyzing || captureBlocked}
                  onClick={() => { if (countdown !== null) setCountdown(null); else setCountdown(3) }}
                >
                  <CircleDot className="size-5" />
                  {countdown !== null ? "Hủy đếm ngược (" + countdown + ")" : activeVideoName ? "Ghi câu tiếp" : "Bắt đầu ghi"}
                </Button>
              )}

              <Button
                size="lg"
                variant="secondary"
                disabled={isRecording}
                onClick={handleToggleCamera}
              >
                <CameraOff />
                Tắt Camera
              </Button>
            </>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={handleFileChange}
          />
          {(!minimal || showTechnicalDetails) && <Button
            size="lg"
            className="w-full sm:w-auto"
            variant="outline"
            loading={isAnalyzing}
            disabled={isRecording || countdown !== null || captureBlocked}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload />
            Tải Video MP4
          </Button>}

          {onSimulateUnknownSign && (
            <Button
              size="lg"
              variant="outline"
              disabled={isRecording}
              onClick={onSimulateUnknownSign}
              className="border-warning/60 text-warning-foreground hover:bg-warning/10"
              title="Công cụ thử nghiệm tình huống chưa nhận rõ ký hiệu"
            >
              <FlaskConical className="size-4" />
              Kiểm thử không nhận diện
            </Button>
          )}
        </div>
      )}

      {isRecording && !minimal && <div role="timer" aria-label="Thời gian đang ghi" className="flex items-center justify-between rounded-xl border border-red-300 bg-red-50 p-4 text-red-900 dark:bg-red-950 dark:text-red-100">
        <div><p className="font-semibold">Đang ghi — tự chốt khi chuỗi ổn định</p><p className="text-sm">Ký xong, nghỉ tay khoảng 1,2 giây và giữ tay trong khung. Mất dấu tay sẽ không tự chốt.</p></div>
        <strong className="shrink-0 pl-3 text-3xl tabular-nums">{recordDuration}s</strong>
      </div>}
      {isRecording && minimal && (
        <p role="timer" aria-label="Thời gian đang ghi" className="text-center text-sm font-medium text-muted-foreground">
          Đang ghi <strong className="tabular-nums text-foreground">{recordDuration}s</strong> — Ký xong, giữ tay yên trong khung khoảng 1,2 giây để tự chốt (hoặc bấm Dừng).
        </p>
      )}

      {showCameraControls && <>
      {isCameraOn && !isRecording && !minimal && <p role="status" className="text-sm font-medium">
        {isAnalyzing ? "Đang phân tích video…"
          : countdown !== null ? "Chuẩn bị — " + countdown
          : isRecording ? "Đang ghi một câu ký hiệu"
          : !isCameraOn ? "Bật camera để chuẩn bị ghi"
          : readyForCapture ? "Đang thấy rõ mặt, vai và bàn tay."
          : "Bạn vẫn có thể ghi. Hãy đưa phần thân trên và tay thực hiện ký hiệu vào khung để dễ nhận diện hơn."}
      </p>}
      {captureBlocked && <p role="alert" className="text-sm text-warning-foreground">Hãy nhập mã người ký trong Công cụ trình diễn, hoặc bỏ chọn lưu lượt thử để tiếp tục.</p>}
      {cameraError && <p role="alert" className="text-sm font-medium text-warning-foreground">{cameraError}</p>}

      {isCameraOn && !minimal && <p className="text-sm text-muted-foreground">Để rõ mặt, thân trên và tay. Ký xong, giữ tay trong khung và nghỉ một chút để tự chốt; bạn vẫn có thể bấm Dừng &amp; Tạo Câu.</p>}
      </>}
      {isCameraOn && handDetailWarning && <p role="status" className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning-foreground">{handDetailWarning}</p>}
      {glossContent}

      {(!minimal || showTechnicalDetails) && <details className="text-sm text-muted-foreground"><summary className="cursor-pointer">Thông tin camera</summary>      {isCameraOn && (
        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground/70">
          <p>Ảnh camera: {cameraResolution || "Đang đọc độ phân giải…"} · {trackedStats.totalPoints}/137 điểm</p>

        </div>
      )}
</details>}


    </Card>
  )
}
