// Sampling instants and display positions are distinct. Keep the current loop
// convention here so capture and character framing use the same time grid.
export function sampleTime(index, count, duration = 1) {
  return (duration * index) / count
}

export function frameAt(seconds, duration, count) {
  return Math.floor((seconds / duration) * count) % count
}

export function frameRate(count, duration) {
  return count / duration
}
