// Source poses and presentation time are independent. Boundaries are integer
// microseconds. Rounding the cumulative position keeps the total exact.
function display(frames, seconds, durationsUs) {
  const total = Math.round(seconds * 1e6)
  if (durationsUs !== undefined && (!Array.isArray(durationsUs) || durationsUs.length !== frames))
    throw Error('durationsUs 须逐帧填写显示微秒数')
  if (!durationsUs && (!Number.isSafeInteger(total) || total < frames))
    throw Error('动作时长无法分配给这些帧')
  let durationUs = 0
  const endsUs = Array.from({ length: frames }, (_, i) => {
    if (durationsUs && !Number.isSafeInteger(durationsUs[i])) throw Error('durationsUs 需要整数微秒')
    const next = durationsUs ? durationUs + durationsUs[i] : Math.round((total * (i + 1)) / frames)
    if (!Number.isSafeInteger(next) || next <= durationUs)
      throw Error('每帧时长须为正整数微秒，总时长不能溢出')
    durationUs = next
    return next
  })
  return { durationUs, endsUs }
}

export function timeline(duration, { frames, loop = null, includeEnd = false, sourceSeconds, durationsUs }) {
  if (!Number.isSafeInteger(frames) || frames < 1) throw Error('frames 应为正整数')
  if (!Number.isFinite(duration) || duration <= 0) throw Error('源时长无效')
  if (loop !== null && typeof loop !== 'boolean') throw Error('loop 应为布尔值')
  if (typeof includeEnd !== 'boolean' || (includeEnd && (loop !== false || sourceSeconds !== undefined)))
    throw Error('includeEnd 仅用于未给出源时刻的单次动作')
  if (sourceSeconds !== undefined && (!Array.isArray(sourceSeconds) || sourceSeconds.length !== frames))
    throw Error('sourceSeconds 须逐帧填写源时刻')
  const times = Array.from({ length: frames }, (_, i) => {
    const t = sourceSeconds
      ? sourceSeconds[i]
      : includeEnd && i === frames - 1
        ? duration
        : (duration * i) / (frames - Number(includeEnd))
    if (
      !Number.isFinite(t) ||
      t < 0 ||
      t > duration ||
      (loop !== false && t === duration) ||
      (sourceSeconds && i && t <= sourceSeconds[i - 1])
    )
      throw Error('源时刻应严格递增且在动作内，只有单次动作可采到终点')
    return t
  })
  return { loop, sourceSeconds: times, ...display(frames, duration, durationsUs) }
}

export function startUs(plan, frame) {
  return frame === 0 ? 0 : plan.endsUs[frame - 1]
}

export function frameDuration(plan, frame) {
  return plan.endsUs[frame] - startUs(plan, frame)
}

export function previewRate(plan, fps) {
  if (!Number.isFinite(fps) || fps <= 0) throw Error('预览帧率无效')
  const count = plan.endsUs.length
  return { ...plan, ...display(count, count / fps) }
}

export function frameAt(plan, elapsedUs, repeat = plan.loop) {
  const time = repeat ? elapsedUs % plan.durationUs : elapsedUs
  let lo = 0,
    hi = plan.endsUs.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (time < plan.endsUs[mid]) hi = mid
    else lo = mid + 1
  }
  return lo
}

export function timingFields(plan) {
  return {
    loop: plan.loop,
    sourceSeconds: plan.sourceSeconds,
    durationUs: plan.durationUs,
    durationsUs: plan.endsUs.map((_, i) => frameDuration(plan, i)),
  }
}

export function frameRate(count, duration) {
  return count / duration
}

// Only a confirmed loop has a seam. No frame is adjacent to itself.
export function neighbor(i, step, count, loop) {
  if (count < 2) return null
  const next = i + step
  if (next >= 0 && next < count) return next
  return loop ? (next + count) % count : null
}

// Advance by the elapsed time since an anchor, never the number of paints.
// The caller freezes the anchor while a dialog is open or the tab is hidden.
export function playhead(plan, repeat = plan.loop === true) {
  let at = 0,
    anchor = null
  function time(now) {
    const elapsed = at + (anchor === null ? 0 : Math.max(0, Math.round((now - anchor) * 1000)))
    return repeat ? elapsed % plan.durationUs : Math.min(elapsed, plan.durationUs)
  }
  function move(us, now) {
    at = us
    if (anchor !== null) anchor = now
  }
  return {
    read(now) {
      const us = time(now)
      return { frame: frameAt(plan, us, repeat), ended: us === plan.durationUs }
    },
    run(active, now) {
      if (active === (anchor !== null)) return
      at = time(now)
      anchor = active ? now : null
    },
    seek(frame, now) {
      move(startUs(plan, frame), now)
    },
    repeat(value, now) {
      move(Math.min(time(now), plan.durationUs - 1), now)
      repeat = value
    },
    rate(next, now) {
      const us = time(now)
      const frame = frameAt(plan, us, repeat)
      const fraction = (us - startUs(plan, frame)) / frameDuration(plan, frame)
      plan = next
      move(startUs(plan, frame) + Math.floor(fraction * frameDuration(plan, frame)), now)
    },
  }
}

// Read the published integer delays verbatim. The source clip can be absent.
export function playbackTimeline({ loop, durationUs, frames }) {
  const times = display(
    frames.length,
    0,
    frames.map((f) => f.durationUs),
  )
  if (typeof loop !== 'boolean' || times.durationUs !== durationUs) throw Error('交付时间表无效')
  return { loop, ...times }
}
