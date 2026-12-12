import { useEffect, useState } from 'react'
import { filterActions, formatShortcut, groupActions, type ActionDef } from '@core/editor/actions'
import { applyRecipe, parsePartialPlan, type DirectorReply, type PlanRow, type PlanStep, type Recipe } from '@core/editor/director'

/** What the Director needs from the editor (design system, DirectorBar). */
export interface DirectorProps {
  /** "in this clip" when something is selected, else null. */
  scope: string | null
  /** The footer's promise: one undo, and what leaves the Mac. */
  promise: string
  ask: (request: string) => Promise<DirectorReply>
  describe: (step: PlanStep) => PlanRow
  formatTime: (sourceMs: number) => string
  onApply: (steps: PlanStep[]) => void
  onEdit: (steps: PlanStep[]) => void
  onPreview: (steps: PlanStep[] | null) => void
  /** Spec S6: recipes kept from earlier plans, rebased onto this recording when run. */
  recipes: Recipe[]
  durationMs: number
}

interface Props {
  mode: 'command' | 'guide'
  /** The registry with the user's shortcut overrides applied (spec 66). */
  actions: readonly ActionDef[]
  director?: DirectorProps
  onRun: (id: string) => void
  onClose: () => void
}

const TRACK_VAR: Record<PlanRow['track'], string> = { zoom: 'var(--track-zoom)', layout: 'var(--track-layout)', mask: 'var(--track-mask)', shortcut: 'var(--track-shortcut)', caption: 'var(--track-caption)', voice: 'var(--track-voice)', clip: 'var(--track-clip)', cut: 'var(--line2)', project: 'var(--line2)' }

type Row = { ask: true } | { recipe: Recipe } | ActionDef

/** ⌘K: the command menu, the shortcuts guide (specs 64–65), and the Director: a sentence that is not a command becomes a plan. */
export function CommandMenu({ mode, actions, director, onRun, onClose }: Props): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [plan, setPlan] = useState<{ request: string; steps: PlanStep[]; answer: string | null; errors: string[] } | null>(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)
  /** Spec S7: the rows that have closed while the model is still writing. */
  const [partial, setPartial] = useState<PlanStep[]>([])
  useEffect(() => {
    if (!asking) return
    return window.recscene.director.onProgress((text) => setPartial(parsePartialPlan(text)))
  }, [asking])
  const results = filterActions(query, actions)
  const groups = groupActions(results)
  // Two or more words read as a sentence for the Director; one word is a command search.
  const sentence = mode === 'command' && !!director && /\S\s+\S/.test(query.trim())
  const q = query.trim().toLowerCase()
  const recipeRows: Row[] = mode === 'command' && director ? director.recipes.filter((r) => !q || r.name.toLowerCase().includes(q) || r.request.toLowerCase().includes(q)).map((recipe) => ({ recipe })) : []
  const rows: Row[] = sentence ? [{ ask: true }, ...recipeRows, ...results] : [...recipeRows, ...results]
  const current = rows[index]

  const runRecipe = (recipe: Recipe): void => {
    if (!director) return
    setError(null)
    setPlan({ request: `Recipe · ${recipe.name}`, steps: applyRecipe(recipe, director.durationMs), answer: null, errors: [] })
  }
  const ask = (text: string): void => {
    if (!director || !text.trim()) return
    setAsking(true)
    setPartial([])
    setError(null)
    director
      .ask(text)
      .then((r) => setPlan({ request: text, steps: r.steps, answer: r.answer, errors: r.errors }))
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)))
      .finally(() => { setAsking(false); setPartial([]) })
  }
  const leave = (): void => {
    if (previewing) director?.onPreview(null)
    onClose()
  }
  const preview = (on: boolean): void => {
    if (!plan || !director) return
    setPreviewing(on)
    director.onPreview(on ? plan.steps : null)
  }
  const dropStep = (i: number): void => {
    if (!plan) return
    const steps = plan.steps.filter((_, j) => j !== i)
    setPlan({ ...plan, steps })
    if (previewing) director?.onPreview(steps)
  }
  const apply = (edit: boolean): void => {
    if (!plan || !director) return
    if (previewing) director.onPreview(null)
    if (edit) director.onEdit(plan.steps)
    else director.onApply(plan.steps)
    onClose()
  }

  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      if (plan) { if (previewing) preview(false); setPlan(null) } else leave()
    } else if (plan && e.key === 'Enter' && plan.steps.length) apply(false)
    else if (plan) return
    else if (e.key === 'ArrowDown') setIndex((i) => Math.min(rows.length - 1, i + 1))
    else if (e.key === 'ArrowUp') setIndex((i) => Math.max(0, i - 1))
    else if (e.key === 'Enter' && mode === 'command') {
      if (!current) { if (director && query.trim()) ask(query); else return }
      else if ('ask' in current) ask(query)
      else if ('recipe' in current) runRecipe(current.recipe)
      else onRun(current.id)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  const row = (a: ActionDef): React.JSX.Element => (
    <button key={a.id} type="button" role="option" aria-selected={current === a} className={`cmd__row${current === a ? ' cmd__row--on' : ''}`} onClick={() => (mode === 'command' ? onRun(a.id) : undefined)} onMouseEnter={() => setIndex(rows.indexOf(a))}>
      <span>{a.label}</span>
      {a.shortcut && <kbd>{formatShortcut(a.shortcut)}</kbd>}
    </button>
  )

  const planRows = plan?.steps.map((s, i) => {
    const d = director!.describe(s)
    return (
      <div key={i} className="plan__row">
        <span className="plan__time">{d.timeMs === null ? '—' : director!.formatTime(d.timeMs)}</span>
        <span className="plan__chip" style={{ background: TRACK_VAR[d.track], color: d.track === 'cut' || d.track === 'project' ? 'var(--text)' : 'var(--text-on-accent)' }}>{d.chip}</span>
        <span className="plan__text">{d.text}</span>
        <button type="button" className="plan__x" aria-label="Leave this change out" title="Leave this change out" onClick={() => dropStep(i)}>×</button>
      </div>
    )
  })

  return (
    <div className="cmd__backdrop" onMouseDown={leave}>
      <div role="dialog" aria-label={mode === 'command' ? 'Director' : 'Shortcuts Guide'} className={`cmd${mode === 'guide' ? ' cmd--guide' : ''}`} onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <div className="cmd__head">
          {mode === 'guide' && <span className="cmd__title">⌨ Shortcuts Guide</span>}
          {mode === 'command' && director?.scope && <span className="cmd__scope" title="The Director works inside the selection">{director.scope}</span>}
          <input autoFocus className="cmd__input" placeholder={mode === 'command' ? (director ? 'Type a command, or tell the Director what to change…' : 'Type a command…') : 'Filter shortcuts...'} value={query} disabled={asking} onChange={(e) => { setQuery(e.target.value); setIndex(0); setPlan(null); setError(null) }} />
          {asking && <span className="cmd__thinking muted">Planning…</span>}
        </div>
        {asking && director ? (
          <div className="plan" role="list" aria-label="Plan, arriving">
            <div className="plan__head muted">{partial.length ? `Planning · ${partial.length} change${partial.length === 1 ? '' : 's'} so far` : 'Planning…'}</div>
            {partial.map((s, i) => { const d = director.describe(s); return (
              <div key={i} className="plan__row">
                <span className="plan__time">{d.timeMs === null ? '—' : director.formatTime(d.timeMs)}</span>
                <span className="plan__chip" style={{ background: TRACK_VAR[d.track], color: d.track === 'cut' || d.track === 'project' ? 'var(--text)' : 'var(--text-on-accent)' }}>{d.chip}</span>
                <span className="plan__text">{d.text}</span>
                <span />
              </div>
            ) })}
            <div className="plan__row plan__row--shimmer" aria-hidden="true"><span className="plan__time">··</span><span className="plan__shimmer" /><span /><span /></div>
          </div>
        ) : plan ? (
          <div className="plan" role="list" aria-label="Plan">
            <div className="plan__head muted">{plan.request.startsWith('Recipe · ') ? `Plan from “${plan.request.slice(9)}” · ` : 'Plan · '}{plan.steps.length ? `${plan.steps.length} change${plan.steps.length === 1 ? '' : 's'} · nothing applied yet` : 'no changes'}{director?.scope ? ` · ${director.scope}` : ''}</div>
            {plan.answer && <p className="plan__answer">{plan.answer}</p>}
            {planRows}
            {plan.errors.length > 0 && <p className="plan__errors muted">{plan.errors.length} row{plan.errors.length === 1 ? '' : 's'} could not be read: {plan.errors.slice(0, 2).join('; ')}</p>}
          </div>
        ) : (
          <div className="cmd__list" role="listbox">
            {error && <p className="plan__error" role="alert">{error}</p>}
            {sentence && (
              <button type="button" role="option" aria-selected={current !== undefined && 'ask' in current} className={`cmd__row cmd__row--ask${current !== undefined && 'ask' in current ? ' cmd__row--on' : ''}`} onClick={() => ask(query)} onMouseEnter={() => setIndex(0)}>
                <span>Ask the Director · “{query.trim()}”</span>
                <kbd>↩</kbd>
              </button>
            )}
            {recipeRows.length > 0 && (
              <div className="cmd__group">
                <h3>Recipes</h3>
                {recipeRows.map((r) => 'recipe' in r && (
                  <button key={r.recipe.name} type="button" role="option" aria-selected={current === r} className={`cmd__row cmd__row--recipe${current === r ? ' cmd__row--on' : ''}`} onClick={() => runRecipe(r.recipe)} onMouseEnter={() => setIndex(rows.indexOf(r))} title={r.recipe.request || r.recipe.name}>
                    <span><span className="plan__chip plan__chip--recipe">Recipe</span>{r.recipe.name} <span className="muted">· {r.recipe.steps.length} change{r.recipe.steps.length === 1 ? '' : 's'}</span></span>
                    <kbd>↩</kbd>
                  </button>
                ))}
              </div>
            )}
            {results.length === 0 && !sentence && recipeRows.length === 0 && <p className="muted cmd__empty">{mode === 'command' ? (director && query.trim() ? 'No matching command · ↩ asks the Director' : 'No matching commands') : 'No shortcuts found'}</p>}
            {groups.map((g) => (
              <div key={g.group} className="cmd__group">
                <h3>{g.group}</h3>
                {g.actions.map(row)}
              </div>
            ))}
          </div>
        )}
        {plan && director ? (
          <div className="cmd__foot cmd__foot--plan">
            <button type="button" className="btn btn--accent btn--sm" disabled={!plan.steps.length} onClick={() => apply(false)}>Apply all <kbd>↩</kbd></button>
            <button type="button" className={`btn btn--ghost btn--sm${previewing ? ' btn--on' : ''}`} aria-pressed={previewing} disabled={!plan.steps.length} onClick={() => preview(!previewing)}>Preview</button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={!plan.steps.length} onClick={() => apply(true)}>Edit plan</button>
            <span className="muted cmd__promise">{plan.request.startsWith('Recipe · ') ? 'One undo · times rebased to this recording' : director.promise}</span>
          </div>
        ) : (
          <div className="cmd__foot muted">{mode === 'command' ? (director ? `↑↓ to choose · ↩ to run or ask · ⎋ to close · ${director.promise}` : '↑↓ to choose · ↩ to run · ⎋ to close') : '⎋ closes · shortcuts can be remapped in Settings › Shortcuts (coming with spec 66)'}</div>
        )}
      </div>
    </div>
  )
}
