import { useState, type CSSProperties, type DragEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, unwrap } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { byId, useExercises, useGyms, useProfiles } from '../lib/queries'
import { referenceMaxes } from '../lib/oneRepMax'
import { formatShortDate, formatShortDateYear } from '../lib/dates'
import { parseDecimal } from '../lib/numbers'
import { formatRpe } from '../lib/rpe'
import {
  BLOCK_GOAL_HINTS, BLOCK_GOAL_LABELS, BLOCK_GOALS, blockColumns, blockOffsets, defaultBlockName, weekStartDate,
  type Progression,
} from '../lib/blocks'
import { copyBlock, copyWorkout, shiftBlocks, useProgramData, type Slot, type WorkoutWithExercises } from '../lib/planning'
import type { BlockGoal, ProgramBlock, Session } from '../lib/types'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { ErrorMessage, Loading } from '../components/Feedback'
import { WorkoutBody, WorkoutNameForm } from '../components/WorkoutPlan'

const DRAG_TYPE = 'application/x-praug-workout'
const RPE_STEPS = [-1, -0.5, 0, 0.5, 1]

/** Copier plutôt que déplacer : Ctrl, Alt ou Cmd maintenu pendant le glisser-déposer */
const wantsCopy = (e: { ctrlKey: boolean; altKey: boolean; metaKey: boolean }) => e.ctrlKey || e.altKey || e.metaKey

type BlockFormState = { block: ProgramBlock | null }
type WeekDialog = { block: ProgramBlock; week: number }
type NewWorkout = { block: ProgramBlock; week: number; position: number }

/**
 * Programmation par blocs, pensée pour un écran d'ordinateur : frise des blocs,
 * grille semaines × séances, glisser-déposer, duplication avec progression et
 * panneau de détail de la séance choisie.
 */
export default function ProgramPlannerPage() {
  const { id } = useParams()
  const queryClient = useQueryClient()
  const { mode } = useAuth()
  const coachView = mode === 'coach'
  const profiles = useProfiles(coachView)
  const gyms = useGyms()
  const exerciseNames = byId(useExercises().data)
  const data = useProgramData(id)
  const [chosenBlock, setChosenBlock] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [blockForm, setBlockForm] = useState<BlockFormState | null>(null)
  const [weekDialog, setWeekDialog] = useState<WeekDialog | null>(null)
  const [newWorkout, setNewWorkout] = useState<NewWorkout | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; message: string; label?: string; action: () => Promise<void> } | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const athleteId = data.data?.program.athlete_id ?? null
  const maxes = useQuery({
    queryKey: ['reference-max', athleteId],
    enabled: Boolean(athleteId),
    queryFn: () => referenceMaxes(athleteId!),
  })
  const workoutIds = data.data?.workouts.map((w) => w.id) ?? []
  // Séances déjà faites par l'athlète, et prochaine séance conseillée
  const done = useQuery({
    queryKey: ['planner-done', id, athleteId, workoutIds.length],
    enabled: Boolean(athleteId) && workoutIds.length > 0,
    queryFn: async () => {
      const rows = unwrap(await supabase.from('sessions').select('workout_id, ended_at').eq('athlete_id', athleteId!)
        .in('workout_id', workoutIds).not('ended_at', 'is', null)) as Pick<Session, 'workout_id' | 'ended_at'>[]
      const last = new Map<string, string>()
      for (const r of rows) if (r.workout_id && r.ended_at && (last.get(r.workout_id) ?? '') < r.ended_at) last.set(r.workout_id, r.ended_at)
      return last
    },
  })
  const next = useQuery({
    queryKey: ['next-workout', athleteId],
    enabled: Boolean(athleteId),
    queryFn: async () => (unwrap(await supabase.rpc('next_workout', { p_athlete: athleteId })) as { id: string }[])[0] ?? null,
  })

  if (data.isPending) return <Loading />
  if (data.error) return <ErrorMessage error={data.error} />
  const { program, blocks, workouts } = data.data
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['program', id] })
    await queryClient.invalidateQueries({ queryKey: ['next-workout'] })
  }

  const block = blocks.find((b) => b.id === chosenBlock) ?? blocks[0] ?? null
  const blockIndex = block ? blocks.indexOf(block) : -1
  const offsets = blockOffsets(blocks)
  const totalWeeks = blocks.reduce((sum, b) => sum + b.weeks, 0)
  const loose = workouts.filter((w) => !w.block_id)
  const inBlock = (b: ProgramBlock) => workouts.filter((w) => w.block_id === b.id)
  const blockWorkouts = block ? inBlock(block) : []
  const columns = block ? blockColumns(block, blockWorkouts) : 0
  const at = (b: ProgramBlock, week: number, position: number) =>
    workouts.find((w) => w.block_id === b.id && w.week === week && w.position === position)
  const current = workouts.find((w) => w.id === selected) ?? null
  const athlete = athleteId ? profiles.data?.find((p) => p.id === athleteId)?.full_name : null
  const lastDate = program.start_date && totalWeeks ? weekStartDate(program.start_date, totalWeeks) : null

  async function run(task: () => Promise<string | null>, success = '') {
    setBusy(true)
    setNotice('')
    const err = await task()
    setError(err)
    if (!err && success) setNotice(success)
    await refresh()
    setBusy(false)
    return !err
  }

  const q = async (result: PromiseLike<{ error: { message: string } | null }>) => (await result).error?.message ?? null

  // ---------------------------------------------------------------- Séances
  /** Pose une séance sur une case : déplacement (échange avec la séance déjà là) ou copie (case vide seulement). */
  async function place(w: WorkoutWithExercises, target: Slot, copy: boolean) {
    const occupant = workouts.find((x) => x.id !== w.id && x.block_id === target.block_id && x.week === target.week
      && (target.block_id ? x.position === target.position : false))
    if (copy) {
      if (occupant) return setError('Cette case contient déjà une séance : choisis une case vide pour y copier la séance.')
      return run(() => copyWorkout(w, target), `« ${w.name} » copiée.`)
    }
    if (w.block_id === target.block_id && w.week === target.week && w.position === target.position) return
    await run(async () => {
      if (occupant) {
        const err = await q(supabase.from('workouts').update({ block_id: w.block_id, week: w.week, position: w.position }).eq('id', occupant.id))
        if (err) return err
      }
      return q(supabase.from('workouts').update({ block_id: target.block_id, week: target.week, position: target.position }).eq('id', w.id))
    })
  }

  function onDragStart(e: DragEvent, w: WorkoutWithExercises) {
    e.dataTransfer.setData(DRAG_TYPE, w.id)
    e.dataTransfer.setData('text/plain', w.name)
    e.dataTransfer.effectAllowed = 'copyMove'
  }

  function dropHandlers(key: string, target: Slot) {
    return {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = wantsCopy(e) ? 'copy' : 'move'
        if (dropTarget !== key) setDropTarget(key)
      },
      onDragLeave: () => setDropTarget((k) => (k === key ? null : k)),
      onDrop: (e: DragEvent) => {
        e.preventDefault()
        setDropTarget(null)
        const w = workouts.find((x) => x.id === e.dataTransfer.getData(DRAG_TYPE))
        if (w) void place(w, target, wantsCopy(e))
      },
    }
  }

  async function createWorkout(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!newWorkout) return
    const f = new FormData(e.currentTarget)
    const { block: b, week, position } = newWorkout
    const { data: row, error: err } = await supabase.from('workouts').insert({
      program_id: program.id, block_id: b.id, week, position,
      name: String(f.get('name')).trim(), gym_id: String(f.get('gym')) || null,
    }).select('id').single()
    if (err) return setError(err.message)
    setNewWorkout(null)
    setError(null)
    await refresh()
    setSelected((row as { id: string }).id)
  }

  // ---------------------------------------------------------------- Semaines
  const weekWorkouts = (b: ProgramBlock, week: number) => workouts.filter((w) => w.block_id === b.id && w.week === week)

  async function duplicateWeek(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!weekDialog) return
    const { block: b, week } = weekDialog
    const f = new FormData(e.currentTarget)
    const kg = String(f.get('kg')).trim() ? parseDecimal(String(f.get('kg'))) : 0
    if (kg === null) return setError('Charge à ajouter invalide : écris par exemple 2,5 ou -5.')
    const step: Progression = { kg, rpe: Number(f.get('rpe')) }
    const targets = f.get('scope') === 'all'
      ? Array.from({ length: b.weeks - week }, (_, i) => week + 1 + i)
      : [week + 1]
    const replace = f.get('replace') === 'on'
    const source = weekWorkouts(b, week)
    setWeekDialog(null)
    let skipped = 0
    await run(async () => {
      for (const target of targets) {
        const existing = weekWorkouts(b, target)
        if (existing.length && !replace) { skipped++; continue }
        if (existing.length) {
          const err = await q(supabase.from('workouts').delete().in('id', existing.map((x) => x.id)))
          if (err) return err
        }
        for (const w of source) {
          const err = await copyWorkout(w, { program_id: program.id, block_id: b.id, week: target, position: w.position }, step, target - week)
          if (err) return err
        }
      }
      return null
    }, targets.length === skipped
      ? 'Rien n’a été copié : les semaines visées ont déjà des séances. Coche « Remplacer » pour les écraser.'
      : `Semaine ${week} copiée sur ${targets.length - skipped} semaine${targets.length - skipped > 1 ? 's' : ''}.`
        + (skipped ? ` ${skipped} semaine${skipped > 1 ? 's' : ''} déjà remplie${skipped > 1 ? 's' : ''} n’${skipped > 1 ? 'ont' : 'a'} pas été touchée${skipped > 1 ? 's' : ''}.` : ''))
  }

  function clearWeek(b: ProgramBlock, week: number) {
    const list = weekWorkouts(b, week)
    setConfirm({
      title: `Vider la semaine ${week} ?`, message: `Les ${list.length} séance${list.length > 1 ? 's' : ''} de la semaine ${week} du bloc « ${b.name} » seront supprimées.`,
      label: 'Vider',
      action: async () => { await run(() => q(supabase.from('workouts').delete().in('id', list.map((x) => x.id)))) },
    })
  }

  // ---------------------------------------------------------------- Blocs
  async function saveBlock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!blockForm) return
    const f = new FormData(e.currentTarget)
    const values = {
      name: String(f.get('name')).trim(),
      goal: String(f.get('goal')) as BlockGoal,
      weeks: Number(f.get('weeks')),
      sessions_per_week: Number(f.get('spw')),
      notes: String(f.get('notes')).trim() || null,
    }
    const editing = blockForm.block
    if (editing) {
      const dropped = inBlock(editing).filter((w) => (w.week ?? 0) > values.weeks)
      const save = async () => {
        setBlockForm(null)
        await run(async () => {
          if (dropped.length) {
            const err = await q(supabase.from('workouts').delete().in('id', dropped.map((w) => w.id)))
            if (err) return err
          }
          return q(supabase.from('program_blocks').update(values).eq('id', editing.id))
        })
      }
      if (dropped.length) {
        return setConfirm({
          title: 'Raccourcir le bloc ?', label: 'Raccourcir',
          message: `Le bloc passe à ${values.weeks} semaine${values.weeks > 1 ? 's' : ''} : ${dropped.length} séance${dropped.length > 1 ? 's' : ''} des semaines suivantes ser${dropped.length > 1 ? 'ont' : 'a'} supprimée${dropped.length > 1 ? 's' : ''}.`,
          action: save,
        })
      }
      return save()
    }
    // Nouveau bloc, à la fin ; il peut reprendre la dernière semaine du bloc précédent
    const previous = blocks.at(-1)
    const start = f.get('start') === 'previous' && previous ? weekWorkouts(previous, previous.weeks) : []
    const position = previous ? previous.position + 1 : 0
    setBlockForm(null)
    let createdId: string | null = null
    await run(async () => {
      const { data: row, error: err } = await supabase.from('program_blocks')
        .insert({ ...values, program_id: program.id, position }).select('id').single()
      if (err) return err.message
      createdId = (row as { id: string }).id
      for (const w of start) {
        const e2 = await copyWorkout(w, { program_id: program.id, block_id: createdId, week: 1, position: w.position })
        if (e2) return e2
      }
      return null
    })
    if (createdId) setChosenBlock(createdId)
  }

  async function moveBlock(b: ProgramBlock, delta: -1 | 1) {
    const order = [...blocks]
    const i = order.indexOf(b)
    order.splice(i, 1)
    order.splice(i + delta, 0, b)
    await run(async () => {
      const results = await Promise.all(order.map((x, pos) => x.position === pos ? null : supabase.from('program_blocks').update({ position: pos }).eq('id', x.id)))
      return results.find((r) => r?.error)?.error?.message ?? null
    })
  }

  async function duplicateBlock(b: ProgramBlock) {
    await run(async () => {
      const err = await shiftBlocks(blocks, b.position + 1)
      if (err) return err
      return copyBlock(b, workouts, program.id, b.position + 1, `${b.name} (copie)`)
    }, `Bloc « ${b.name} » dupliqué.`)
  }

  function deleteBlock(b: ProgramBlock) {
    const count = inBlock(b).length
    setConfirm({
      title: 'Supprimer le bloc ?', label: 'Supprimer',
      message: `Le bloc « ${b.name} »${count ? ` et ses ${count} séance${count > 1 ? 's' : ''}` : ''} seront supprimés. L’historique de l’athlète est conservé.`,
      action: async () => {
        if (await run(() => q(supabase.from('program_blocks').delete().eq('id', b.id)))) {
          setChosenBlock(null)
          setSelected(null)
        }
      },
    })
  }

  async function saveStartDate(value: string) {
    await run(() => q(supabase.from('programs').update({ start_date: value || null }).eq('id', program.id)))
    await queryClient.invalidateQueries({ queryKey: ['programs'] })
  }

  // ---------------------------------------------------------------- Rendu
  const weekDate = (b: ProgramBlock, week: number) => weekStartDate(program.start_date, (offsets.get(b.id) ?? 0) + week - 1)

  function card(w: WorkoutWithExercises) {
    const gym = w.gym_id ? gyms.data?.find((g) => g.id === w.gym_id)?.name : null
    const doneAt = done.data?.get(w.id)
    const names = w.exercises.map((x) => exerciseNames.get(x.exercise_id)?.name ?? 'Exercice')
    const classes = ['plan-card', selected === w.id && 'selected', doneAt && 'done', next.data?.id === w.id && 'next'].filter(Boolean).join(' ')
    const toggle = () => { setSelected(selected === w.id ? null : w.id); setRenaming(false) }
    return (
      // Un div plutôt qu'un bouton : Firefox ne laisse pas glisser un <button>
      <div className={classes} draggable onDragStart={(e) => onDragStart(e, w)}
        role="button" tabIndex={0} aria-pressed={selected === w.id}
        onClick={toggle} onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle() } }}>
        <span className="plan-card-main">
          <span className="plan-card-name">{w.is_bonus && <span className="bonus-tag">Bonus</span>}{w.name}</span>
          <span className="plan-card-meta">
            {w.exercises.length} exercice{w.exercises.length > 1 ? 's' : ''}{gym ? ` · ${gym}` : ''}
          </span>
          {names.length > 0 && (
            <span className="plan-card-list">{names.slice(0, 4).join(', ')}{names.length > 4 ? `, +${names.length - 4}` : ''}</span>
          )}
          {doneAt && <span className="plan-card-state">Faite le {formatShortDate(doneAt.slice(0, 10))}</span>}
          {!doneAt && next.data?.id === w.id && <span className="plan-card-state next">Prochaine séance</span>}
        </span>
      </div>
    )
  }

  return (
    <div className="planner">
      <header className="planner-head">
        <div className="stack-sm">
          <p className="today-label">Programmation par blocs</p>
          <h1>{program.name}</h1>
          <p className="muted">
            {coachView ? (athlete ? `Pour ${athlete}` : 'Modèle non attribué') : 'Ma programmation'}
            {totalWeeks > 0 && ` · ${blocks.length} bloc${blocks.length > 1 ? 's' : ''}, ${totalWeeks} semaine${totalWeeks > 1 ? 's' : ''}`}
            {program.start_date && lastDate && ` · du ${formatShortDateYear(program.start_date)} au ${formatShortDateYear(Temporal.PlainDate.from(lastDate).subtract({ days: 1 }).toString())}`}
          </p>
        </div>
        <div className="planner-head-actions">
          <div className="field">
            <label htmlFor="start-date">Début du programme</label>
            <input id="start-date" type="date" defaultValue={program.start_date ?? ''} key={program.start_date ?? ''}
              onChange={(e) => saveStartDate(e.target.value)} />
          </div>
          <Link to={`/programmes/${program.id}`} className="button">Vue liste et réglages</Link>
        </div>
      </header>

      {error && <p role="alert" className="error">{error}</p>}
      <p role="status" className="success">{busy ? 'Enregistrement…' : notice}</p>

      <section aria-labelledby="timeline-title" className="stack-sm">
        <h2 id="timeline-title" className="visually-hidden">Blocs du programme</h2>
        <ol className="timeline">
          {blocks.map((b) => {
            const start = weekDate(b, 1)
            return (
              <li key={b.id} style={{ flexGrow: b.weeks }} className={`timeline-item goal-${b.goal}`}>
                <button type="button" aria-pressed={block?.id === b.id} onClick={() => { setChosenBlock(b.id); setSelected(null) }}>
                  <span className="timeline-name">{b.name}</span>
                  <span className="timeline-meta">
                    {b.name !== BLOCK_GOAL_LABELS[b.goal] && `${BLOCK_GOAL_LABELS[b.goal]} · `}{b.weeks} sem.
                    {start ? ` · ${formatShortDate(start)}` : ''}
                  </span>
                </button>
              </li>
            )
          })}
          <li className="timeline-add">
            <button type="button" className={blocks.length ? '' : 'primary'} onClick={() => setBlockForm({ block: null })}>+ Bloc</button>
          </li>
        </ol>
        {blocks.length === 0 && (
          <p className="hint">
            Un bloc, c’est une période de quelques semaines avec un objectif (hypertrophie, force, décharge…). Crée le premier bloc,
            prépare sa semaine 1, puis duplique-la sur les semaines suivantes avec une progression.
          </p>
        )}
      </section>

      {loose.length > 0 && (
        <section className="loose-strip" aria-labelledby="loose-title">
          <h2 id="loose-title" className="small-title">Séances hors bloc</h2>
          <p className="hint">L’athlète les fait avant les blocs. Glisse-les dans la grille pour les ranger dans une semaine.</p>
          <ul className="plain-list loose-list">
            {loose.map((w) => <li key={w.id}>{card(w)}</li>)}
          </ul>
        </section>
      )}

      {block && (
        <div className="planner-body">
          <section className={`block-board goal-${block.goal}`} aria-labelledby="block-title">
            <div className="block-toolbar">
              <div className="stack-sm">
                <h2 id="block-title">{block.name}</h2>
                <p className="muted small">
                  <span className="goal-chip">{BLOCK_GOAL_LABELS[block.goal]}</span>
                  {block.weeks} semaine{block.weeks > 1 ? 's' : ''} · {block.sessions_per_week} séance{block.sessions_per_week > 1 ? 's' : ''} par semaine
                </p>
                {block.notes && <p className="block-notes">{block.notes}</p>}
              </div>
              <div className="row wrap">
                <button type="button" onClick={() => setBlockForm({ block })}>Modifier le bloc</button>
                <button type="button" onClick={() => duplicateBlock(block)} disabled={busy}>Dupliquer</button>
                <button type="button" className="icon-button" aria-label="Avancer le bloc" title="Avancer le bloc"
                  disabled={blockIndex <= 0 || busy} onClick={() => moveBlock(block, -1)}>←</button>
                <button type="button" className="icon-button" aria-label="Reculer le bloc" title="Reculer le bloc"
                  disabled={blockIndex === blocks.length - 1 || busy} onClick={() => moveBlock(block, 1)}>→</button>
                <button type="button" className="danger-link" onClick={() => deleteBlock(block)}>Supprimer</button>
              </div>
            </div>

            <div className="grid-scroll">
              <table className="week-grid" style={{ '--cols': columns } as CSSProperties}>
                <thead>
                  <tr>
                    <th scope="col"><span className="visually-hidden">Semaine</span></th>
                    {Array.from({ length: columns }, (_, c) => <th key={c} scope="col">Séance {c + 1}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: block.weeks }, (_, i) => i + 1).map((week) => {
                    const date = weekDate(block, week)
                    const count = weekWorkouts(block, week).length
                    return (
                      <tr key={week}>
                        <th scope="row">
                          <span className="week-label">Semaine {week}</span>
                          {date && <span className="muted small">{formatShortDate(date)}</span>}
                          <span className="week-actions">
                            {count > 0 && week < block.weeks && (
                              <button type="button" className="link" onClick={() => setWeekDialog({ block, week })}>Dupliquer</button>
                            )}
                            {count > 0 && <button type="button" className="danger-link" onClick={() => clearWeek(block, week)}>Vider</button>}
                          </span>
                        </th>
                        {Array.from({ length: columns }, (_, position) => {
                          const w = at(block, week, position)
                          const key = `${block.id}:${week}:${position}`
                          return (
                            <td key={position} className={dropTarget === key ? 'drop-target' : undefined}
                              {...dropHandlers(key, { program_id: program.id, block_id: block.id, week, position })}>
                              {w ? card(w) : (
                                <button type="button" className="plan-cell-add"
                                  aria-label={`Ajouter une séance, semaine ${week}, séance ${position + 1}`}
                                  onClick={() => setNewWorkout({ block, week, position })}>+</button>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="hint">
              Glisse une séance sur une autre case pour la déplacer (deux séances s’échangent) ; maintiens Ctrl ou Alt en la lâchant pour la copier.
              « Dupliquer » recopie une semaine sur la suivante ou sur tout le bloc, avec une progression si tu veux.
            </p>
          </section>

          <aside className="planner-panel card stack" aria-label="Détail">
            {current ? (
              <WorkoutPanel key={current.id} workout={current} blocks={blocks} workouts={workouts} programId={program.id}
                renaming={renaming} setRenaming={setRenaming}
                gyms={gyms.data ?? []} maxes={maxes.data} assigned={Boolean(athleteId)}
                onRename={async (name) => { if (await run(() => q(supabase.from('workouts').update({ name }).eq('id', current.id)))) setRenaming(false) }}
                onPlace={(slot, copy) => place(current, slot, copy)}
                onDelete={() => setConfirm({
                  title: 'Supprimer la séance ?', label: 'Supprimer', message: `« ${current.name} » et ses exercices seront supprimés.`,
                  action: async () => { if (await run(() => q(supabase.from('workouts').delete().eq('id', current.id)))) setSelected(null) },
                })}
                onClose={() => setSelected(null)} onChanged={refresh} onError={setError} />
            ) : (
              <>
                <h2 className="small-title">Objectif : {BLOCK_GOAL_LABELS[block.goal]}</h2>
                {BLOCK_GOAL_HINTS[block.goal] && <p className="muted">{BLOCK_GOAL_HINTS[block.goal]}</p>}
                <dl className="block-facts">
                  <div><dt>Séances prévues</dt><dd>{blockWorkouts.length} / {block.weeks * block.sessions_per_week}</dd></div>
                  <div><dt>Exercices</dt><dd>{blockWorkouts.reduce((n, w) => n + w.exercises.length, 0)}</dd></div>
                  {done.data && <div><dt>Séances faites</dt><dd>{blockWorkouts.filter((w) => done.data!.has(w.id)).length}</dd></div>}
                </dl>
                <p className="hint">Choisis une séance dans la grille pour voir et régler ses exercices ici.</p>
              </>
            )}
          </aside>
        </div>
      )}

      <Dialog open={blockForm !== null} onClose={() => setBlockForm(null)} title={blockForm?.block ? 'Modifier le bloc' : 'Nouveau bloc'}>
        {blockForm && <BlockForm key={blockForm.block?.id ?? 'new'} block={blockForm.block} index={blocks.length}
          previous={blockForm.block ? null : blocks.at(-1) ?? null} onSubmit={saveBlock} />}
      </Dialog>

      <Dialog open={weekDialog !== null} onClose={() => setWeekDialog(null)} title={`Dupliquer la semaine ${weekDialog?.week ?? ''}`}>
        {weekDialog && (
          <form onSubmit={duplicateWeek} className="stack">
            <fieldset className="stack-sm">
              <legend>Vers</legend>
              <label className="check-row"><input type="radio" name="scope" value="next" defaultChecked /> La semaine {weekDialog.week + 1}</label>
              {weekDialog.block.weeks - weekDialog.week > 1 && (
                <label className="check-row"><input type="radio" name="scope" value="all" /> Toutes les semaines suivantes (semaines {weekDialog.week + 1} à {weekDialog.block.weeks})</label>
              )}
            </fieldset>
            <fieldset className="stack">
              <legend>Progression par semaine (facultatif)</legend>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="dw-kg">Charge cible (kg)</label>
                  <input id="dw-kg" name="kg" type="text" inputMode="decimal" placeholder="0" defaultValue="" aria-describedby="dw-help" />
                </div>
                <div className="field">
                  <label htmlFor="dw-rpe">RPE cible</label>
                  <select id="dw-rpe" name="rpe" defaultValue="0">
                    {RPE_STEPS.map((r) => <option key={r} value={r}>{r === 0 ? 'Inchangé' : `${r > 0 ? '+' : '−'}${formatRpe(Math.abs(r))}`}</option>)}
                  </select>
                </div>
              </div>
              <p className="hint" id="dw-help">
                Ajouté à chaque semaine : avec +2,5 kg, la semaine suivante prend +2,5 kg, celle d’après +5 kg… Négatif pour alléger (décharge).
                Seules les charges et RPE déjà renseignés changent ; les échauffements ne bougent pas.
              </p>
            </fieldset>
            <label className="check-row"><input type="checkbox" name="replace" /> Remplacer les séances déjà prévues dans ces semaines</label>
            <button type="submit" className="primary">Dupliquer</button>
          </form>
        )}
      </Dialog>

      <Dialog open={newWorkout !== null} onClose={() => setNewWorkout(null)} title="Nouvelle séance">
        {newWorkout && (
          <form onSubmit={createWorkout} className="stack">
            <p className="muted">{newWorkout.block.name} · semaine {newWorkout.week} · séance {newWorkout.position + 1}</p>
            <div className="field">
              <label htmlFor="nw-name">Nom de la séance</label>
              <input id="nw-name" name="name" required autoFocus placeholder="Haut du corps" maxLength={80} />
            </div>
            <div className="field">
              <label htmlFor="nw-gym">Salle de la séance</label>
              <select id="nw-gym" name="gym" defaultValue="">
                <option value="">Aucune salle (sans machine)</option>
                {gyms.data?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
            <button type="submit" className="primary">Créer et ajouter les exercices</button>
          </form>
        )}
      </Dialog>

      <ConfirmDialog open={confirm !== null} title={confirm?.title ?? ''} message={confirm?.message ?? ''} confirmLabel={confirm?.label ?? 'Confirmer'}
        onConfirm={async () => { const c = confirm; setConfirm(null); await c?.action() }} onCancel={() => setConfirm(null)} />
    </div>
  )
}

function BlockForm({ block, index, previous, onSubmit }: {
  block: ProgramBlock | null; index: number; previous: ProgramBlock | null
  onSubmit: (e: FormEvent<HTMLFormElement>) => void
}) {
  const [goal, setGoal] = useState<BlockGoal>(block?.goal ?? 'hypertrophie')
  const [name, setName] = useState(block?.name ?? defaultBlockName('hypertrophie', index))
  const [named, setNamed] = useState(Boolean(block))
  return (
    <form onSubmit={onSubmit} className="stack">
      <div className="field">
        <label htmlFor="bf-goal">Objectif</label>
        <select id="bf-goal" name="goal" value={goal} autoFocus onChange={(e) => {
          const g = e.target.value as BlockGoal
          setGoal(g)
          if (!named) setName(defaultBlockName(g, index))
        }}>
          {BLOCK_GOALS.map((g) => <option key={g} value={g}>{BLOCK_GOAL_LABELS[g]}</option>)}
        </select>
        {BLOCK_GOAL_HINTS[goal] && <span className="hint">{BLOCK_GOAL_HINTS[goal]}</span>}
      </div>
      <div className="field">
        <label htmlFor="bf-name">Nom du bloc</label>
        <input id="bf-name" name="name" required maxLength={60} value={name} onChange={(e) => { setName(e.target.value); setNamed(true) }} />
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="bf-weeks">Durée (semaines)</label>
          <input id="bf-weeks" name="weeks" type="number" min={1} max={26} defaultValue={block?.weeks ?? (goal === 'decharge' ? 1 : 4)} required />
        </div>
        <div className="field">
          <label htmlFor="bf-spw">Séances par semaine</label>
          <input id="bf-spw" name="spw" type="number" min={1} max={14} defaultValue={block?.sessions_per_week ?? previous?.sessions_per_week ?? 3} required />
        </div>
      </div>
      <div className="field">
        <label htmlFor="bf-notes">Contenu et consignes du bloc (facultatif)</label>
        <textarea id="bf-notes" name="notes" rows={3} defaultValue={block?.notes ?? ''}
          placeholder="Ex. : priorité aux mouvements de base, progression de +2,5 kg par semaine, test de 1RM en fin de bloc." />
      </div>
      {!block && previous && (
        <fieldset className="stack-sm">
          <legend>Pour commencer</legend>
          <label className="check-row"><input type="radio" name="start" value="empty" defaultChecked /> Semaine 1 vide</label>
          <label className="check-row"><input type="radio" name="start" value="previous" /> Reprendre la dernière semaine de « {previous.name} » en semaine 1</label>
        </fieldset>
      )}
      <button type="submit" className="primary">{block ? 'Enregistrer' : 'Créer le bloc'}</button>
    </form>
  )
}

/** Panneau de la séance choisie : nom, exercices, copie ou déplacement, suppression. */
function WorkoutPanel({ workout, blocks, workouts, programId, renaming, setRenaming, gyms, maxes, assigned, onRename, onPlace, onDelete, onClose, onChanged, onError }: {
  workout: WorkoutWithExercises; blocks: ProgramBlock[]; workouts: WorkoutWithExercises[]; programId: string
  renaming: boolean; setRenaming: (v: boolean) => void
  gyms: Parameters<typeof WorkoutBody>[0]['gyms']; maxes: Parameters<typeof WorkoutBody>[0]['maxes']; assigned: boolean
  onRename: (name: string) => void
  onPlace: (slot: Slot, copy: boolean) => void
  onDelete: () => void; onClose: () => void
  onChanged: () => unknown; onError: (m: string | null) => void
}) {
  const own = blocks.find((b) => b.id === workout.block_id)
  const [targetBlock, setTargetBlock] = useState(own?.id ?? blocks[0]?.id ?? '')
  const tb = blocks.find((b) => b.id === targetBlock)
  const [week, setWeek] = useState(String(Math.min(tb?.weeks ?? 1, (workout.week ?? 0) + 1)))
  const cols = tb ? blockColumns(tb, workouts.filter((w) => w.block_id === tb.id)) + 1 : 1
  const firstFree = (b: ProgramBlock | undefined, wk: number) => {
    if (!b) return 0
    for (let p = 0; p < cols; p++) if (!workouts.some((w) => w.block_id === b.id && w.week === wk && w.position === p)) return p
    return cols - 1
  }
  const [position, setPosition] = useState(String(firstFree(tb, Number(week))))
  const slot = (): Slot | null => tb ? { program_id: programId, block_id: tb.id, week: Number(week), position: Number(position) } : null

  return (
    <>
      <div className="row between">
        <p className="today-label">{own ? `${own.name} · semaine ${workout.week} · séance ${workout.position + 1}` : 'Séance hors bloc'}</p>
        <button type="button" className="icon-button" aria-label="Fermer le détail" onClick={onClose}>✕</button>
      </div>
      {renaming ? (
        <WorkoutNameForm workout={workout} onCancel={() => setRenaming(false)} onSave={onRename} />
      ) : (
        <div className="row between">
          <h2>{workout.name}</h2>
          <button type="button" className="icon-button" aria-label={`Renommer ${workout.name}`} title="Renommer la séance"
            onClick={() => setRenaming(true)}><span aria-hidden="true">✎</span></button>
        </div>
      )}
      <WorkoutBody workout={workout} gyms={gyms} maxes={maxes} assigned={assigned} onChanged={onChanged} onError={onError} />

      {blocks.length > 0 && (
        <details className="panel-move">
          <summary>Copier ou déplacer vers…</summary>
          <div className="stack">
            <div className="field">
              <label htmlFor="mv-block">Bloc</label>
              <select id="mv-block" value={targetBlock} onChange={(e) => {
                setTargetBlock(e.target.value)
                const b = blocks.find((x) => x.id === e.target.value)
                setWeek('1')
                setPosition(String(firstFree(b, 1)))
              }}>
                {blocks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="mv-week">Semaine</label>
                <select id="mv-week" value={week} onChange={(e) => { setWeek(e.target.value); setPosition(String(firstFree(tb, Number(e.target.value)))) }}>
                  {Array.from({ length: tb?.weeks ?? 0 }, (_, i) => <option key={i} value={i + 1}>Semaine {i + 1}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="mv-pos">Place</label>
                <select id="mv-pos" value={position} onChange={(e) => setPosition(e.target.value)}>
                  {Array.from({ length: cols }, (_, p) => {
                    const taken = workouts.find((w) => w.block_id === tb?.id && w.week === Number(week) && w.position === p)
                    return <option key={p} value={p}>Séance {p + 1}{taken ? ` (${taken.name})` : ''}</option>
                  })}
                </select>
              </div>
            </div>
            <div className="row wrap">
              <button type="button" onClick={() => { const s = slot(); if (s) onPlace(s, true) }}>Copier</button>
              <button type="button" onClick={() => { const s = slot(); if (s) onPlace(s, false) }}>Déplacer</button>
            </div>
          </div>
        </details>
      )}
      <button type="button" className="danger-link" onClick={onDelete}>Supprimer la séance</button>
    </>
  )
}
