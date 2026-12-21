import { asciiDigits, fa } from './api'

const zone = 'Asia/Tehran'
const iso = new Intl.DateTimeFormat('en-CA', { timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit' })
const persian = new Intl.DateTimeFormat('fa-IR', { timeZone: zone, calendar: 'persian', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit' })
export const dayTitle = new Intl.DateTimeFormat('fa-IR', { timeZone: zone, calendar: 'persian', dateStyle: 'full' })
export const clock = new Intl.DateTimeFormat('fa-IR', { timeZone: zone, numberingSystem: 'arabext', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

function parts(format: Intl.DateTimeFormat, at: Date) {
  const values = format.formatToParts(at)
  return ['year', 'month', 'day'].map(type => values.find(part => part.type === type)!.value.padStart(type === 'year' ? 4 : 2, '0')).join('-')
}

export const todayKey = (at = new Date()) => parts(iso, at)
export const dayInstant = (day: string) => new Date(day + 'T12:00:00Z')
export const showDay = (day: string) => parts(persian, dayInstant(day)).replaceAll('-', '/').replace(/[0-9]/g, digit => fa(Number(digit)))

export function shiftDay(day: string, delta: number) {
  const value = dayInstant(day)
  value.setUTCDate(value.getUTCDate() + delta)
  return value.toISOString().slice(0, 10)
}

export function parsePersianDay(value: string) {
  const input = asciiDigits(value.trim()).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/)
  if (!input) return
  const year = Number(input[1])
  if (year < 1 || year > 9377) return
  const target = [input[1], input[2].padStart(2, '0'), input[3].padStart(2, '0')].join('-')
  const day = 86_400_000
  let low = Date.UTC(year + 621, 0, 1, 12) / day - .5
  let high = Date.UTC(year + 622, 11, 31, 12) / day - .5
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    const at = new Date((mid + .5) * day)
    const current = parts(persian, at)
    if (current === target) return at.toISOString().slice(0, 10)
    if (current < target) low = mid + 1
    else high = mid - 1
  }
}
