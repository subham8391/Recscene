import { useEffect, useMemo, useRef, useState } from 'react'
import { sceneAtOutput, sceneChip, type SceneCard } from '@core/editor/story'
import { formatClock } from '@core/recordingPicker'

interface Props {
  cards: SceneCard[]
  /** The screen recording, for the first-frame thumbnails. */
  screenUrl: string | null
  timeMs: number
  selectedClipId: string | null
  onSelect: (card: SceneCard) => void
  /** Double-click or Enter: open the Tracks view at the card's start. */
  onOpenTracks: (card: SceneCard) => void
  onRestore: (card: SceneCard) => void
  posterMs: number | null
}

const THUMB_W = 336
const THUMB_H = 168
/** Thumbnails are keyed to the nearest 200 ms so a small trim keeps the frame. */
const thumbKey = (ms: number): string => String(Math.round(ms / 200))

/** Seeks a hidden video to each scene's first frame, one at a time, and keeps the frames as JPEG data URLs. */
function useSceneThumbs(screenUrl: string | null, times: number[]): Record<string, string> {
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const cache = useRef(new Map<string, string>())
  const video = useRef<HTMLVideoElement | null>(null)
  // Keys carry the recording's URL, so another project never shows this one's frames.
  const keys = useMemo(() => [...new Set(times.map((t) => `${screenUrl}|${thumbKey(t)}`))], [times, screenUrl])
  useEffect(() => {
    const wanted = keys.filter((k) => !cache.current.has(k))
    if (!screenUrl || !wanted.length) return
    let cancelled = false
    const v = video.current ?? Object.assign(document.createElement('video'), { muted: true, preload: 'auto', playsInline: true, crossOrigin: 'anonymous' })
    video.current = v
    if (v.src !== screenUrl) v.src = screenUrl
    const canvas = document.createElement('canvas')
    canvas.width = THUMB_W
    canvas.height = THUMB_H
    const ctx = canvas.getContext('2d')
    const once = (ev: string): Promise<void> => new Promise((r) => v.addEventListener(ev, () => r(), { once: true }))
    void (async () => {
      if (v.readyState < 1) await once('loadedmetadata')
      for (const key of wanted) {
        if (cancelled) return
        const slot = Number(key.slice(key.lastIndexOf('|') + 1))
        v.currentTime = Math.min(Math.max(0, (slot * 200) / 1000 + 0.04), Math.max(0, v.duration - 0.05))
        await once('seeked')
        if (cancelled || !ctx) return
        const vw = v.videoWidth || 16
        const vh = v.videoHeight || 9
        const scale = Math.max(THUMB_W / vw, THUMB_H / vh)
        const w = vw * scale
        const h = vh * scale
        ctx.drawImage(v, (THUMB_W - w) / 2, (THUMB_H - h) / 2, w, h)
        const url = canvas.toDataURL('image/jpeg', 0.72)
        cache.current.set(key, url)
        setThumbs((t) => ({ ...t, [key]: url }))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [screenUrl, keys])
  return thumbs
}

const TRACK_VAR: Record<SceneCard['badges'][number]['track'], string> = { zoom: 'var(--track-zoom)', layout: 'var(--track-layout)', mask: 'var(--track-mask)', shortcut: 'var(--track-shortcut)', caption: 'var(--track-caption)', voice: 'var(--track-voice)', clip: 'var(--track-clip)' }

/** The Story strip (design system, SceneCard): one card per clip, removed spans faded with Restore, the playing card marked. */
export function StoryStrip({ cards, screenUrl, timeMs, selectedClipId, onSelect, onOpenTracks, onRestore, posterMs }: Props): React.JSX.Element {
  const times = useMemo(() => cards.filter((c) => c.kind === 'clip').map((c) => c.sourceStartMs), [cards])
  const thumbs = useSceneThumbs(screenUrl, times)
  const now = sceneAtOutput(cards, timeMs)
  const nowKey = now ? `${now.kind}-${now.clipId}` : null
  const strip = useRef<HTMLDivElement>(null)
  // Keep the playing card in view while playback runs past the edge.
  useEffect(() => {
    if (!nowKey || !strip.current) return
    const el = strip.current.querySelector<HTMLElement>(`[data-card="${nowKey}"]`)
    if (!el) return
    const box = strip.current.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    if (r.left < box.left || r.right > box.right) el.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' })
  }, [nowKey])
  return (
    <div ref={strip} className="story" role="listbox" aria-label="Scenes" aria-orientation="horizontal">
      {cards.map((c) => {
        const selected = c.kind === 'clip' && c.clipId === selectedClipId
        const playing = c.kind === 'clip' && now?.clipId === c.clipId
        const thumb = c.kind === 'clip' ? thumbs[`${screenUrl}|${thumbKey(c.sourceStartMs)}`] : undefined
        const poster = c.kind === 'clip' && posterMs !== null && posterMs >= c.outputStartMs && posterMs < c.outputStartMs + c.durationMs
        return (
          <div
            key={`${c.kind}-${c.clipId}-${c.restoreEdge ?? ''}`}
            data-card={`${c.kind}-${c.clipId}`}
            role="option"
            tabIndex={0}
            aria-selected={selected}
            className={`scene${c.kind === 'cut' ? ' scene--cut' : ''}${selected ? ' scene--on' : ''}${playing ? ' scene--now' : ''}`}
            title={c.kind === 'cut' ? `Removed ${formatClock(c.durationMs)} of the recording · Restore brings it back` : `Scene ${c.index} · ${formatClock(c.durationMs)} · double-click for the tracks`}
            onClick={() => onSelect(c)}
            onDoubleClick={() => onOpenTracks(c)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onOpenTracks(c) } }}
          >
            <div className="scene__frame">
              {thumb ? <img src={thumb} alt="" draggable={false} /> : <i aria-hidden="true" />}
              <em>{sceneChip(c, formatClock)}</em>
              {poster && <span className="scene__poster" title="The poster frame: the still that stands for the project">★ Poster</span>}
            </div>
            <div className="scene__meta">
              <b className={c.spoken ? '' : 'muted'}>{c.title}</b>
              <div className="scene__badges">
                {c.kind === 'cut' ? (
                  <button type="button" className="scene__restore" onClick={(e) => { e.stopPropagation(); onRestore(c) }}>Restore</button>
                ) : (
                  c.badges.map((b, i) => <span key={i} style={{ background: TRACK_VAR[b.track] }}>{b.label}</span>)
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
