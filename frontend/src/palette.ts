import type { CSSProperties } from 'react'
import type { Status } from './api'

export const displayStates = ['idle', 'called', 'presenting', 'absent'] as const
export type StateColors = Record<Status, string>
export type Palette = StateColors & { revision: number }

export const defaultColors: StateColors = {
  idle: '#e3e8e5',
  called: '#b95b11',
  presenting: '#2d679c',
  absent: '#743b52',
}

export function validPalette(value: unknown): value is Palette {
  if (typeof value !== 'object' || value === null) return false
  const p = value as Palette
  return Number.isSafeInteger(p.revision) && p.revision > 0 &&
    displayStates.every(state => typeof p[state] === 'string' && /^#[0-9a-f]{6}$/.test(p[state]))
}

function luminance(color: string) {
  const [red, green, blue] = [1, 3, 5].map(offset => {
    const channel = Number.parseInt(color.slice(offset, offset + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return red * 0.2126 + green * 0.7152 + blue * 0.0722
}

export function numberStyle(color: string): CSSProperties {
  const light = luminance(color)
  const white = 1.05 / (light + 0.05) >= (light + 0.05) / 0.05
  return {
    '--number-field': color,
    '--number-ink': color === defaultColors.idle ? '#52616a' : white ? '#fff' : '#000',
    '--heartbeat-peak': white ? '#b83931' : '#eb876a',
  } as CSSProperties
}
