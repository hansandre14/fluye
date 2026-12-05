// Relative microphone intensity, not calibrated decibels.
export function microphoneLevel(samples) {
  if (!samples.length) return 0;
  const rms = Math.sqrt(samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / samples.length);
  return Math.min(1, Math.max(0, (rms - 0.008) * 5));
}
