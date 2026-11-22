// Validate frames collected while a prefix request was in flight. A late response
// must never stop a new movement or turn a tracking failure into an endpoint.
export function captureStillQuiet(reference: number[], following: number[][], times: number[], referenceTime: number) {
  function relative(frame: number[]) {
    const scale = Math.hypot(frame[27] - frame[30], frame[28] - frame[31])
    if (scale <= .05 || !frame.slice(75, 285).some(v => v !== 0)) return null
    const center = [(frame[27] + frame[30])/2, (frame[28] + frame[31])/2]
    return { scale, center }
  }
  const origin = relative(reference)
  if (!origin) return false
  let last = referenceTime
  for (let i = 0; i < following.length; i++) {
    const frame = following[i]
    const current = relative(frame)
    if (!current || times[i] - last > .2) return false
    last = times[i]
    for (const offset of [285, 348]) {
      const wasPresent = reference.slice(offset, offset + 63).some(v => v !== 0)
      const present = frame.slice(offset, offset + 63).some(v => v !== 0)
      if (wasPresent !== present) return false
      if (!present) continue
      for (let j = offset; j < offset + 63; j += 3) {
        if (frame[j] === 0 && frame[j + 1] === 0) return false
        const dx = (frame[j] - current.center[0])/current.scale - (reference[j] - origin.center[0])/origin.scale
        const dy = (frame[j+1] - current.center[1])/current.scale - (reference[j+1] - origin.center[1])/origin.scale
        if (Math.hypot(dx, dy) > .08) return false
      }
    }
  }
  return true
}
