export const textSizeLimits = { min: 70, max: 140, step: 5 }
export const defaultTextSizes = { faculty: 100, room: 100, number: 100 }
export type TVTextSizes = typeof defaultTextSizes
export type TVTextLayout = TVTextSizes & { revision: number }

export function validTVText(value: unknown): value is TVTextLayout {
  if (typeof value !== 'object' || value === null) return false
  const { faculty, room, number, revision } = value as TVTextLayout
  const { min, max, step } = textSizeLimits
  return Number.isSafeInteger(revision) && revision > 0 &&
    [faculty, room, number].every(size => Number.isInteger(size) && size >= min && size <= max && size % step === 0)
}
