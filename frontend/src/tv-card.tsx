import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { roomText, type PublicFaculty } from './api'
import { NumberField, QueueCard } from './common'
import type { StateColors } from './palette'
import type { TVTextSizes } from './tv-text'
import './tv.css'

function fitLabel(label: HTMLElement | null) {
  const slot = label?.parentElement
  if (!label || !slot) return
  label.style.removeProperty('font-size')
  const ceiling = slot.getBoundingClientRect().height
  const text = document.createRange()
  text.selectNodeContents(label)
  if (ceiling === 0 || text.getBoundingClientRect().height <= ceiling) return

  // Fit the measured line breaks using the actual local font and label width.
  let low = 1
  let high = Number.parseFloat(getComputedStyle(label).fontSize)
  for (let step = 0; step < 8; step++) {
    const probe = (low + high) / 2
    label.style.fontSize = `${probe}px`
    if (text.getBoundingClientRect().height <= ceiling) low = probe
    else high = probe
  }
  label.style.fontSize = `${Math.floor(low * 4) / 4}px`
}

export function TVCard({ faculty, colors, heartbeat, sizes, grid }: {
  faculty: PublicFaculty
  colors: StateColors
  heartbeat?: boolean
  sizes: TVTextSizes
  grid?: CSSProperties
}) {
  const ticket = useRef<HTMLLIElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const room = useRef<HTMLParagraphElement>(null)
  const place = faculty.presentation_room && roomText(faculty.presentation_room)

  const { faculty: facultySize, room: roomSize, number: numberSize } = sizes
  useLayoutEffect(() => {
    const element = ticket.current
    if (!element) return
    const fit = () => {
      fitLabel(title.current)
      fitLabel(room.current)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    document.fonts.addEventListener('loadingdone', fit)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [faculty.name, place, facultySize, roomSize, grid])

  return <li ref={ticket} className={`ticket tv-ticket state-${faculty.status}`} style={{
    '--tv-faculty-scale': facultySize / 100,
    '--tv-room-scale': roomSize / 100,
    '--tv-number-scale': numberSize / 100,
  } as CSSProperties}>
    <QueueCard heartbeat={heartbeat}>
      <div className={`tv-info${place ? ' has-room' : ''}`}>
        <div className="tv-label"><h2 ref={title}><bdi>{faculty.name}</bdi></h2></div>
        {place && <div className="tv-label room-line"><p className="tv-room" ref={room}><bdi>{place}</bdi></p></div>}
      </div>
      <NumberField faculty={faculty} colors={colors} />
    </QueueCard>
  </li>
}
