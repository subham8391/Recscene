import { useEffect, useRef, useState } from 'react'
import type { Summary } from '@core/editor/summary'

export interface PlainToast {
  text: string
  action?: { label: string; run: () => void }
}

interface Props {
  /** A short notice in the past tense; leaves after 2 s unless hovered. */
  toast: PlainToast | null
  onToastDone: () => void
  /** The summary card: what automation did, with Review and Undo all; stays until dismissed. */
  summary: Summary | null
  onSummaryAction: (id: Summary['actions'][number]['id']) => void
  onSummaryClose: () => void
}

const TOAST_MS = 2000

/** Toasts at the bottom of the stage (design system, Toast). */
export function Toasts({ toast, onToastDone, summary, onSummaryAction, onSummaryClose }: Props): React.JSX.Element | null {
  const [hover, setHover] = useState(false)
  const timer = useRef<number | null>(null)
  useEffect(() => {
    if (!toast || hover) return
    timer.current = window.setTimeout(onToastDone, TOAST_MS)
    return () => { if (timer.current) window.clearTimeout(timer.current) }
  }, [toast, hover, onToastDone])
  if (!toast && !summary) return null
  return (
    <div className="toasts" aria-live="polite">
      {summary && (
        <div className="toast toast--summary" role="status">
          <span className="toast__text">{summary.lead && <b>{summary.lead} </b>}{summary.text}</span>
          {summary.actions.map((a) => <button key={a.id} type="button" className="btn btn--ghost btn--sm" onClick={() => onSummaryAction(a.id)}>{a.label}</button>)}
          <button type="button" className="toast__close" aria-label="Dismiss" onClick={onSummaryClose}>×</button>
        </div>
      )}
      {toast && (
        <div className="toast" role="status" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
          <i className="toast__dot" aria-hidden="true" />
          <span className="toast__text">{toast.text}</span>
          {toast.action && <button type="button" className="btn btn--ghost btn--sm" onClick={toast.action.run}>{toast.action.label}</button>}
        </div>
      )}
    </div>
  )
}
