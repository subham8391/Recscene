import { useState, type ReactNode } from 'react'

const KEY = 'recscene.disclosure.'

/**
 * Design system (InspectorSection): a named disclosure for the controls most
 * people do not change. The label says what is inside ("Camera delay and
 * hiding"), never "More" or "Advanced"; its state is remembered per id.
 */
export function Disclosure({ id, label, children, defaultOpen = false, flat = false }: { id: string; label: string; children: ReactNode; defaultOpen?: boolean; flat?: boolean }): React.JSX.Element {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem(KEY + id)
      return v === null ? defaultOpen : v === '1'
    } catch {
      return defaultOpen
    }
  })
  return (
    <details className={`disclosure${flat ? ' disclosure--flat' : ''}`} open={open} onToggle={(e) => { const next = (e.currentTarget as HTMLDetailsElement).open; setOpen(next); try { localStorage.setItem(KEY + id, next ? '1' : '0') } catch { /* private window */ } }}>
      <summary>{label}</summary>
      {children}
    </details>
  )
}
