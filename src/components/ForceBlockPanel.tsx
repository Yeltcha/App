import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { byId, useExercises } from '../lib/queries'
import { BLOCK_GOALS, BLOCK_GOAL_LABELS } from '../lib/blocks'
import { blockSessions, forcePlanLines, previousForcePlan, sessionInBlocks, type ForcePlan } from '../lib/forceBlock'
import { sessionsDoneByWorkout } from '../lib/sessions'
import { plannedSets } from '../lib/setPlan'
import { formatShortDateYear, todayISO } from '../lib/dates'
import type { ReferenceMax } from '../lib/oneRepMax'
import type { BlockGoal, Program, ProgramBlock } from '../lib/types'
import type { WorkoutWithExercises } from '../lib/planning'
import { reorder } from '../lib/planning'
import { ConfirmDialog, Dialog } from './Dialog'
import { parseRows, resizeRows, toRow, type RowState } from '../lib/setRows'
import { SetPlanEditor } from './WorkoutPlan'

type Check = (result: PromiseLike<{ error: { message: string } | null }>) => Promise<boolean>

/** Une case de la grille : un exercice Force, une séance d'un bloc (`week` : nom de la colonne en base) */
interface Cell {
  block: ProgramBlock
  week: number
  exerciseId: string
  title: string
}

/**
 * Bloc Force d'un programme à séances fixes : les blocs à la suite, et pour chaque
 * exercice Force des séances fixes, ses séries séance par séance : il avance d'une
 * étape à chaque séance faite qui le contient.
 */
export function ForceBlockPanel({ program, blocks, workouts, plans, maxes, check, onChanged }: {
  program: Program
  blocks: ProgramBlock[]
  /** Séances fixes (hors bloc) */
  workouts: WorkoutWithExercises[]
  plans: ForcePlan[]
  maxes: Map<string, ReferenceMax> | undefined
  check: Check
  onChanged: () => unknown
}) {
  const exerciseNames = byId(useExercises().data)
  const [editingBlock, setEditingBlock] = useState<{ block: ProgramBlock | null } | null>(null)
  const [cell, setCell] = useState<Cell | null>(null)
  const [removing, setRemoving] = useState<ProgramBlock | null>(null)
  const athleteId = program.athlete_id
  const rows = workouts.flatMap((w) => w.exercises.filter((e) => e.specialty === 'force').map((e) => ({ workout: w, exercise: e })))
  // Séances qui contiennent au moins un exercice Force
  const forceWorkouts = workouts.filter((w) => w.exercises.some((e) => e.specialty === 'force'))

  // Où en est l'athlète : séances faites de chaque séance fixe depuis la date de début
  const progress = useQuery({
    queryKey: ['force-progress', program.id, athleteId, program.start_date, forceWorkouts.map((w) => w.id).join()],
    enabled: Boolean(athleteId) && blocks.length > 0,
    queryFn: () => sessionsDoneByWorkout(athleteId!, forceWorkouts.map((w) => w.id), program.start_date),
  })
  const currentOf = (workoutId: string) => progress.data ? sessionInBlocks(blocks, progress.data.get(workoutId) ?? 0) : null
  const totalSessions = blockSessions(blocks).length
  const planFor = (blockId: string, week: number, exerciseId: string) =>
    plans.find((p) => p.block_id === blockId && p.week === week && p.workout_exercise_id === exerciseId)

  async function setStart(date: string | null) {
    if (await check(supabase.from('programs').update({ start_date: date }).eq('id', program.id))) await onChanged()
  }

  return (
    <section className="stack" aria-labelledby="force-title">
      <div className="row between wrap">
        <h2 id="force-title">Bloc Force</h2>
        <button type="button" onClick={() => setEditingBlock({ block: null })}>+ Ajouter un bloc</button>
      </div>
      <p className="hint">
        Les séances fixes se répètent. Chaque exercice en spécialité Force avance d’une étape à chaque séance faite qui le
        contient (séance 1, 2, 3…). Sans séries pour une séance, ou après le dernier bloc, il reprend son réglage de base.
      </p>

      {blocks.length === 0 ? (
        <p className="muted small">Aucun bloc. Ajoute par exemple « Force 1 » sur 4 séances, puis une décharge.</p>
      ) : (
        <>
          <div className="card stack force-progress">
            {!athleteId ? (
              <p className="small">Programme non attribué : les séances se compteront à partir de celles de l’athlète.</p>
            ) : progress.isPending ? (
              <p className="small muted">Calcul de la séance en cours…</p>
            ) : forceWorkouts.length === 0 ? (
              <p className="small">{totalSessions} séance{totalSessions > 1 ? 's' : ''} de bloc au total.</p>
            ) : (
              <ul className="plain-list small force-progress-list">
                {forceWorkouts.map((w) => {
                  const done = progress.data?.get(w.id) ?? 0
                  const at = currentOf(w.id)
                  return (
                    <li key={w.id}>
                      <strong>{w.name}</strong> : {done} faite{done > 1 ? 's' : ''}
                      {program.start_date ? ` depuis le ${formatShortDateYear(program.start_date)}` : ''}
                      {' → '}{at ? `prochaine : ${at.block.name}, séance ${at.week}` : 'blocs terminés, réglage de base'}
                    </li>
                  )
                })}
              </ul>
            )}
            <div className="row wrap">
              <label className="field inline">
                <span>Début du comptage</span>
                <input type="date" defaultValue={program.start_date ?? ''} key={program.start_date ?? ''}
                  onChange={(e) => setStart(e.target.value || null)} />
              </label>
              <button type="button" onClick={() => setStart(todayISO())}>Repartir de la séance 1 aujourd’hui</button>
            </div>
          </div>

          <ol className="plain-list stack">
            {blocks.map((b, bi) => (
              <li key={b.id} className="card stack">
                <div className="row between wrap">
                  <h3>
                    {b.name}
                    <span className="muted small"> · {b.weeks} séance{b.weeks > 1 ? 's' : ''} · {BLOCK_GOAL_LABELS[b.goal]}</span>
                  </h3>
                  <div className="row">
                    <button type="button" className="icon-button" aria-label={`Monter ${b.name}`} disabled={bi === 0}
                      onClick={async () => { if (await check(reorderBlocks(blocks, bi, -1))) await onChanged() }}>↑</button>
                    <button type="button" className="icon-button" aria-label={`Descendre ${b.name}`} disabled={bi === blocks.length - 1}
                      onClick={async () => { if (await check(reorderBlocks(blocks, bi, 1))) await onChanged() }}>↓</button>
                    <button type="button" aria-label={`Modifier ${b.name}`} onClick={() => setEditingBlock({ block: b })}>Modifier</button>
                    <button type="button" className="icon-button" aria-label={`Supprimer ${b.name}`} onClick={() => setRemoving(b)}>✕</button>
                  </div>
                </div>
                {rows.length === 0 ? (
                  <p className="muted small">
                    Aucun exercice Force dans les séances fixes : choisis la spécialité Force sur un exercice pour le programmer ici.
                  </p>
                ) : (
                  <div className="table-scroll force-grid">
                    <table>
                      <caption className="visually-hidden">Séries des exercices Force, {b.name}</caption>
                      <thead>
                        <tr>
                          <th scope="col">Exercice</th>
                          {Array.from({ length: b.weeks }, (_, i) => (
                            <th key={i} scope="col">Séance {i + 1}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map(({ workout, exercise }) => {
                          const name = exerciseNames.get(exercise.exercise_id)?.name ?? 'Exercice'
                          const current = currentOf(workout.id)
                          return (
                            <tr key={exercise.id}>
                              <th scope="row">
                                <span className="force-grid-name">{name}</span>
                                <span className="muted small">{workout.name}</span>
                              </th>
                              {Array.from({ length: b.weeks }, (_, i) => {
                                const week = i + 1
                                const plan = planFor(b.id, week, exercise.id)
                                const isCurrent = current?.block.id === b.id && current.week === week
                                const summary = plan ? forcePlanLines(plan.set_plan).join(', ') : 'réglage de base'
                                return (
                                  <td key={week} className={isCurrent ? 'current' : undefined}>
                                    <button type="button" className={plan ? 'force-cell' : 'force-cell empty'}
                                      aria-label={`${name}, ${b.name} séance ${week}${isCurrent ? ' (prochaine)' : ''} : ${summary}. Modifier`}
                                      onClick={() => setCell({ block: b, week, exerciseId: exercise.id, title: `${name} · ${b.name}, séance ${week}` })}>
                                      {plan
                                        ? forcePlanLines(plan.set_plan).map((line, li) => <span key={li}>{line}</span>)
                                        : <span className="muted">Base</span>}
                                      {plan?.notes && <span className="muted small force-cell-note">{plan.notes}</span>}
                                    </button>
                                  </td>
                                )
                              })}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </>
      )}

      <Dialog open={editingBlock !== null} onClose={() => setEditingBlock(null)} title={editingBlock?.block ? `Modifier ${editingBlock.block.name}` : 'Nouveau bloc Force'}>
        {editingBlock && (
          <BlockForm program={program} block={editingBlock.block} blocks={blocks} sessionsPerWeek={Math.max(1, workouts.filter((w) => !w.is_bonus).length)} check={check}
            onDone={async () => { setEditingBlock(null); await onChanged() }} />
        )}
      </Dialog>

      <Dialog open={cell !== null} onClose={() => setCell(null)} title={cell?.title ?? ''} lightDismiss={false}>
        {cell && (() => {
          const exercise = rows.find((r) => r.exercise.id === cell.exerciseId)!.exercise
          return (
            <WeekForm key={`${cell.block.id}-${cell.week}-${cell.exerciseId}`} program={program} cell={cell}
              base={exercise} plan={planFor(cell.block.id, cell.week, cell.exerciseId) ?? null}
              previous={previousForcePlan(blocks, plans, cell.exerciseId, cell.block.id, cell.week)}
              max={maxes?.get(exercise.exercise_id)} check={check}
              onDone={async () => { setCell(null); await onChanged() }} />
          )
        })()}
      </Dialog>

      <ConfirmDialog open={removing !== null} title="Supprimer le bloc ?" confirmLabel="Supprimer"
        message={`« ${removing?.name ?? ''} » et les séries programmées dans ce bloc seront supprimés. Les séances fixes ne changent pas.`}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const b = removing
          setRemoving(null)
          if (b && await check(supabase.from('program_blocks').delete().eq('id', b.id))) await onChanged()
        }} />
    </section>
  )
}

/** Monte ou descend un bloc ; même forme de résultat qu'une requête Supabase. */
async function reorderBlocks(blocks: ProgramBlock[], index: number, delta: -1 | 1) {
  const message = await reorder('program_blocks', blocks, index, delta)
  return { error: message ? { message } : null }
}

function BlockForm({ program, block, blocks, sessionsPerWeek, check, onDone }: {
  program: Program; block: ProgramBlock | null; blocks: ProgramBlock[]; sessionsPerWeek: number
  check: Check; onDone: () => unknown
}) {
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const weeks = Number(f.get('fb_weeks'))
    const values = {
      name: String(f.get('fb_name')).trim(),
      weeks,
      goal: String(f.get('fb_goal')) as BlockGoal,
      sessions_per_week: Math.min(14, sessionsPerWeek),
    }
    if (block) {
      if (!(await check(supabase.from('program_blocks').update(values).eq('id', block.id)))) return
      // Séances retirées : leurs séries n'ont plus de place
      if (weeks < block.weeks && !(await check(supabase.from('force_plans').delete().eq('block_id', block.id).gt('week', weeks)))) return
    } else {
      const position = blocks.length ? Math.max(...blocks.map((b) => b.position)) + 1 : 0
      if (!(await check(supabase.from('program_blocks').insert({ ...values, program_id: program.id, position })))) return
    }
    await onDone()
  }

  return (
    <form onSubmit={onSubmit} className="stack">
      <div className="field">
        <label htmlFor="fb_name">Nom du bloc</label>
        <input id="fb_name" name="fb_name" required maxLength={80} autoFocus defaultValue={block?.name ?? `Force ${blocks.length + 1}`} />
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="fb_weeks">Séances</label>
          <input id="fb_weeks" name="fb_weeks" type="number" min={1} max={26} required defaultValue={block?.weeks ?? 4} />
        </div>
        <div className="field">
          <label htmlFor="fb_goal">Objectif</label>
          <select id="fb_goal" name="fb_goal" defaultValue={block?.goal ?? 'force'}>
            {BLOCK_GOALS.map((g) => <option key={g} value={g}>{BLOCK_GOAL_LABELS[g]}</option>)}
          </select>
        </div>
      </div>
      {block && <p className="hint">Réduire le nombre de séances supprime les séries programmées des séances retirées.</p>}
      <button type="submit" className="primary">{block ? 'Enregistrer' : 'Ajouter le bloc'}</button>
    </form>
  )
}

/** Séries d'un exercice Force pour une séance d'un bloc. */
function WeekForm({ program, cell, base, plan, previous, max, check, onDone }: {
  program: Program; cell: Cell
  base: WorkoutWithExercises['exercises'][number]
  plan: ForcePlan | null; previous: ForcePlan | null
  max: ReferenceMax | undefined
  check: Check; onDone: () => unknown
}) {
  const baseRows = () => plannedSets(base).map((s) => toRow(s))
  const [rows, setRows] = useState<RowState[]>(() => (plan ?? previous)?.set_plan.map((s) => toRow(s)) ?? baseRows())
  const [count, setCount] = useState(String(rows.length))
  const [notes, setNotes] = useState((plan ?? previous)?.notes ?? '')
  const [error, setError] = useState<string | null>(null)

  function load(list: RowState[], note: string | null) {
    setRows(list)
    setCount(String(list.length))
    setNotes(note ?? '')
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const parsed = parseRows(rows, false)
    if (typeof parsed === 'string') return setError(parsed)
    const ok = await check(supabase.from('force_plans').upsert({
      program_id: program.id, block_id: cell.block.id, workout_exercise_id: cell.exerciseId, week: cell.week,
      set_plan: parsed, notes: notes.trim() || null,
    }, { onConflict: 'block_id,workout_exercise_id,week' }))
    if (ok) await onDone()
  }

  return (
    <form onSubmit={onSubmit} className="stack">
      <p className="hint">
        {plan
          ? 'Séries de cette séance. L’athlète les suit à la place du réglage de base de l’exercice.'
          : previous
            ? 'Pas encore de séries pour cette séance : on part de la séance précédente.'
            : 'Pas encore de séries pour cette séance : on part du réglage de base de l’exercice.'}
      </p>
      <div className="row wrap">
        {previous && <button type="button" onClick={() => load(previous.set_plan.map((s) => toRow(s)), previous.notes)}>Reprendre la séance précédente</button>}
        <button type="button" onClick={() => load(baseRows(), base.notes)}>Reprendre le réglage de base</button>
      </div>
      <div className="field inline">
        <label htmlFor="fw-sets">Séries</label>
        <input id="fw-sets" type="number" min={1} max={20} required value={count}
          onChange={(e) => {
            setCount(e.target.value)
            setRows((list) => resizeRows(list, Number(e.target.value), list[0]))
          }} />
      </div>
      <SetPlanEditor rows={rows} cardio={false} specialty="force" max={max} assigned={Boolean(program.athlete_id)} legend="Séries de la séance"
        onPatch={(index, patch) => setRows((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)))}
        onRows={(change) => setRows(change)} />
      <div className="field">
        <label htmlFor="fw-notes">Consignes de la séance (facultatif)</label>
        <input id="fw-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex. : pause de 2 s sur la poitrine" />
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row wrap">
        <button type="submit" className="primary">Enregistrer</button>
        {plan && (
          <button type="button" className="danger-link" onClick={async () => {
            if (await check(supabase.from('force_plans').delete().eq('id', plan.id))) await onDone()
          }}>Revenir au réglage de base</button>
        )}
      </div>
    </form>
  )
}
