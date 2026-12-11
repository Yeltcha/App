import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../lib/useAuth'
import { supabase, unwrap } from '../lib/supabase'
import { byId, useExercises } from '../lib/queries'
import { ACTIVE_SESSION_KEY, lastSessionSets, sessionSetsKey, useActiveSession, useSessionSets } from '../lib/sessions'
import { bestSuccessfulBar, isTestStep, loadBlockSteps, nextAttemptWeight, readSteps, type ForceBlock } from '../lib/forceBlocks'
import { historyBrand, historyKey, refillUpdates, type PreviousSet } from '../lib/lastSession'
import { MUSCLE_LABELS, MUSCLE_ZONES, POSITION_LABELS, type Exercise, type MachinePosition, type OneRepMax, type Session, type SessionExerciseNote, type SessionSet, type WorkoutExercise } from '../lib/types'
import { decimalText, formatKg, formatNumber, parseDecimal } from '../lib/numbers'
import { formatDuration, formatShortDate, todayISO } from '../lib/dates'
import { groupByExercise } from '../lib/sessionSets'
import { musclesLabel, POSITION_ORDER, searchKey, searchLibrary, sessionLibrary, setupLabel } from '../lib/machines'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { StartSessionPicker } from '../components/StartSessionPicker'
import { WorkoutNameForm } from '../components/WorkoutPlan'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'
import { RestTimer } from '../components/RestTimer'
import { BarLoad } from '../components/BarLoad'
import { CollapseButton, DeleteButton, Icon } from '../components/Icon'
import { useCollapsed } from '../lib/collapsed'
import { ProgressRing } from '../components/ProgressRing'
import { showsBarLoad } from '../lib/plates'
import { readRestEnd, restEndIn, writeRestEnd } from '../lib/restStorage'
import { groupLabel, joinSuperset, restsAfter, sessionSupersets, slotLabel, splitSuperset } from '../lib/superset'
import { GRIP_HINTS, GRIP_LABELS, GRIP_WIDTH_LABELS, GRIP_WIDTHS, GRIPS, gripKey, gripLabel, gripOf, hasGrip, type GripChoice } from '../lib/grips'
import { formatRpe, percentOf1RM, RPE_VALUES, rirFor } from '../lib/rpe'
import { backoffReference, backoffWeight, followingLoadUpdates, isPrepKind, SET_KIND_LABELS, workPctWeight, workReference } from '../lib/setPlan'
import { dropStepLabel, dropStepWeight, planDropSet, setLabels, withDropChains, type SetLabel } from '../lib/dropSet'
import { compactTempo, describeTempo, parseTempo } from '../lib/tempo'
import { CARDIO_SHORT, copySessionCardio, describeCardio, fieldText, formatMetric, metricsOf, parseMetric, sessionMetrics, sessionTarget, type CardioMetric } from '../lib/cardio'

export default function ActiveSessionPage() {
  const { profile } = useAuth()
  const active = useActiveSession(profile?.id)

  if (active.isPending) return <Loading />
  if (active.error) return <ErrorMessage error={active.error} />
  if (!active.data) {
    return (
      <div className="stack">
        <h1>Démarrer une séance</h1>
        {profile && <StartSessionPicker athleteId={profile.id} />}
        {/* Le programme en cours en entier (et, pour l'athlète autonome, sa programmation) */}
        <Link to="/mes-seances" className="start-all-sessions">Voir toutes mes séances</Link>
      </div>
    )
  }
  return <SessionRunner session={active.data} />
}

function SessionRunner({ session }: { session: Session }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const exercises = useExercises()
  const exerciseMap = byId(exercises.data)
  const [error, setError] = useState<unknown>(null)
  const [picking, setPicking] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [abandoning, setAbandoning] = useState(false)
  // Séance libre : renommer la séance en cours
  const [renaming, setRenaming] = useState(false)
  const [restEndsAt, setRestEndsAtState] = useState<number | null>(readRestEnd)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])

  const setRestEndsAt = useCallback((value: number | null) => {
    writeRestEnd(value)
    setRestEndsAtState(value)
  }, [])

  const setsKey = sessionSetsKey(session.id)
  const sets = useSessionSets(session.id)

  // Consignes de la séance programmée, dans l'ordre des exercices
  const plan = useQuery({
    queryKey: ['session-plan', session.workout_id],
    enabled: Boolean(session.workout_id),
    queryFn: async () => {
      const exercises = unwrap(
        await supabase.from('workout_exercises').select('*').eq('workout_id', session.workout_id!).order('position'),
      ) as WorkoutExercise[]
      // Blocs Force : consignes de la séance du bloc en cours
      const { exercises: planned, steps } = await loadBlockSteps(exercises, session.athlete_id)
      const blocks = [...new Map([...steps.values()].map((s) => [s.block.id, s])).values()]
      return {
        exercises: planned,
        force: blocks.length ? blocks.map((s) => `${s.block.name} · séance ${s.step}/${s.total}`).join(', ') : null,
      }
    },
  })
  // Consignes par exercice et par prise (l'ordre peut changer pendant la séance ;
  // un triset sur un même exercice a une ligne par prise), sinon par exercice
  const planByExercise = useMemo(() => {
    const map = new Map<string, Pick<WorkoutExercise, 'notes' | 'notes_visible'>>()
    for (const p of plan.data?.exercises ?? []) {
      const withGrip = `${p.exercise_id}#${gripKey(p)}`
      if (!map.has(withGrip)) map.set(withGrip, p)
      if (!map.has(p.exercise_id)) map.set(p.exercise_id, p)
    }
    return map
  }, [plan.data])

  // Commentaires de l'athlète, par exercice de la séance
  const notesKey = ['session-notes', session.id]
  const notes = useQuery({
    queryKey: notesKey,
    queryFn: async () => new Map((unwrap(await supabase.from('session_exercise_notes').select('*')
      .eq('session_id', session.id)) as SessionExerciseNote[]).map((n) => [n.exercise_position, n.note])),
  })
  const [reordering, setReordering] = useState(false)
  const [removing, setRemoving] = useState<{ position: number; name: string } | null>(null)
  // Options d'un exercice : position ou marque à choisir, exercice à remplacer (par sa place dans la séance)
  const [choosing, setChoosing] = useState<{ kind: 'position' | 'brand' | 'grip'; position: number } | null>(null)
  const [replacing, setReplacing] = useState<number | null>(null)
  // Exercice dont on règle le tempo (position)
  const [editingTempo, setEditingTempo] = useState<number | null>(null)
  // Exercices dont le commentaire a été ouvert depuis le menu Options (position)
  const [openNotes, setOpenNotes] = useState<ReadonlySet<number>>(new Set())
  const toggleNote = (position: number, open: boolean) => setOpenNotes((current) => {
    const next = new Set(current)
    if (open) next.add(position)
    else next.delete(position)
    return next
  })
  const folded = useCollapsed(`praug:seance-repliee:${session.id}`, 'session')

  const exerciseIds = useMemo(
    () => [...new Set((sets.data ?? []).map((s) => s.exercise_id))],
    [sets.data],
  )
  const previous = useQuery({
    queryKey: ['last-session', session.athlete_id, exerciseIds],
    enabled: exerciseIds.length > 0,
    queryFn: () => lastSessionSets(session.athlete_id, exerciseIds),
  })

  const groups = useMemo(() => groupByExercise(sets.data ?? []), [sets.data])
  // Au démarrage, seul le premier exercice est déplié : les autres attendent leur tour
  const firstPosition = groups[0]?.[0]
  useEffect(() => {
    if (folded.fresh && firstPosition !== undefined) folded.seed(groups.slice(1).map(([p]) => String(p)))
  }, [folded, firstPosition, groups])
  const isFolded = (position: number) => folded.fresh ? position !== firstPosition : folded.isCollapsed(String(position))

  // Séances Test 1RM : blocs Force des séries de la séance, et 1RM déjà validés ici
  const blockIds = useMemo(
    () => [...new Set((sets.data ?? []).map((s) => s.force_block_id).filter((id): id is string => Boolean(id)))],
    [sets.data],
  )
  const setBlocks = useQuery({
    queryKey: ['session-force-blocks', blockIds],
    enabled: blockIds.length > 0,
    queryFn: async () => new Map((unwrap(await supabase.from('force_blocks').select('*').in('id', blockIds)) as ForceBlock[])
      .map((b) => [b.id, { ...b, steps: readSteps(b.steps) }])),
  })
  const testedKey = ['session-1rm', session.id]
  const tested = useQuery({
    queryKey: testedKey,
    queryFn: async () => new Map((unwrap(await supabase.from('one_rep_maxes').select('*')
      .eq('session_id', session.id)) as OneRepMax[]).map((m) => [m.exercise_id, m])),
  })

  // Séance Test 1RM : une tentative de plus, une seule répétition, plus lourde que la meilleure barre réussie
  async function addAttempt(group: SessionSet[]) {
    const last = group.at(-1)!
    const { error } = await supabase.from('session_sets').insert({
      session_id: session.id, exercise_id: last.exercise_id,
      exercise_position: last.exercise_position, set_number: last.set_number + 1,
      reps: 1, weight_kg: nextAttemptWeight(group), rest_sec: last.rest_sec, specialty: last.specialty,
      target_rpe: null, tempo: null, set_kind: 'top', superset_group: last.superset_group,
      force_block_id: last.force_block_id, force_step: last.force_step, ...setupOf(last),
    })
    if (error) setError(error.message)
    await sets.refetch()
  }

  // Test 1RM lancé à la demande sur un exercice (séance libre ou non), par position ; gardé dans le navigateur
  const manualTests = useCollapsed(`praug:tests-1rm:${session.id}`)

  async function validateMax(exerciseId: string, block: ForceBlock | undefined, weight: number) {
    setError(null)
    const existing = tested.data?.get(exerciseId)
    const { error } = existing
      ? await supabase.from('one_rep_maxes').update({ weight_kg: weight, tested_on: todayISO() }).eq('id', existing.id)
      : await supabase.from('one_rep_maxes').insert({
        athlete_id: session.athlete_id, exercise_id: exerciseId, weight_kg: weight, tested_on: todayISO(),
        session_id: session.id, notes: block ? `Test 1RM, bloc ${block.name}` : 'Test 1RM en séance',
      })
    if (error) return setError(error.message)
    await queryClient.invalidateQueries({ queryKey: testedKey })
  }
  const supersets = useMemo(
    () => sessionSupersets(groups.map(([position, group]) => ({ position, group: group[0].superset_group }))),
    [groups],
  )
  /** « Tirage vertical (supination · serrée) » : le nom, et la prise si elle est précisée */
  const nameWithGrip = (set: SessionSet) => {
    const name = exerciseMap.get(set.exercise_id)?.name ?? ''
    const grip = gripLabel(set)
    return grip && name ? `${name} (${grip.toLocaleLowerCase('fr')})` : name
  }

  function patchLocal(id: string, patch: Partial<SessionSet>) {
    queryClient.setQueryData<SessionSet[]>(setsKey, (old) => old?.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }

  async function updateSet(id: string, patch: Partial<SessionSet>) {
    // Les back-off en % suivent la charge de leur top set, les échauffements en % celle de leur série de travail
    // Les drops programmés suivent la charge de la série qu'ils prolongent, de proche en proche
    const changed = sets.data?.find((s) => s.id === id)
    const group = changed ? (sets.data ?? []).filter((s) => s.exercise_position === changed.exercise_position) : []
    const follow = changed && patch.weight_kg !== undefined
      ? withDropChains(group, [{ id, weight_kg: Number(patch.weight_kg) }, ...followingLoadUpdates(group, id, Number(patch.weight_kg))]).slice(1)
      : []
    patchLocal(id, patch)
    for (const f of follow) patchLocal(f.id, { weight_kg: f.weight_kg })
    const results = await Promise.all([
      supabase.from('session_sets').update(patch).eq('id', id),
      ...follow.map((f) => supabase.from('session_sets').update({ weight_kg: f.weight_kg }).eq('id', f.id)),
    ])
    const error = results.find((r) => r.error)?.error
    if (error) {
      setError(error.message)
      await sets.refetch()
    }
  }

  async function toggleDone(set: SessionSet) {
    const done = !set.done
    await updateSet(set.id, { done, completed_at: done ? new Date().toISOString() : null })
    // Superset : on enchaîne l'exercice suivant sans repos
    if (done && set.rest_sec > 0 && restsAfter(supersets.get(set.exercise_position))) setRestEndsAt(restEndIn(set.rest_sec))
  }

  async function addSet(group: SessionSet[]) {
    const last = group.at(-1)!
    // La même série la dernière fois, si elle existe ; sinon on recopie la série précédente
    const before = previous.data?.get(historyKey(last.exercise_id, historyBrand(exerciseMap.get(last.exercise_id), last.machine_brand), last))?.sets[last.set_number]
    const kind = last.set_kind === 'top' ? 'backoff' : last.set_kind
    // Un back-off en % de plus : même réduction, calculée depuis la top set
    const pct = kind === 'backoff' && last.set_kind === 'backoff' ? last.backoff_pct : null
    const ref = pct !== null ? backoffReference([...group.map((s) => s.set_kind), kind], group.length) : null
    const { error } = await supabase.from('session_sets').insert({
      session_id: session.id,
      exercise_id: last.exercise_id,
      exercise_position: last.exercise_position,
      set_number: last.set_number + 1,
      reps: before?.reps ?? last.reps,
      weight_kg: pct !== null && ref !== null ? backoffWeight(Number(group[ref].weight_kg), Number(pct))
        : before?.weight_kg ?? last.weight_kg,
      rest_sec: last.rest_sec,
      specialty: last.specialty,
      target_rpe: last.target_rpe,
      tempo: last.tempo,
      set_kind: kind,
      ...(pct !== null ? { backoff_pct: pct } : {}),
      superset_group: last.superset_group,
      ...setupOf(last),
      ...(last.specialty === 'cardio' ? copySessionCardio(last) : {}),
    })
    if (error) setError(error.message)
    await sets.refetch()
  }

  async function removeSet(set: SessionSet) {
    const { error } = await supabase.from('session_sets').delete().eq('id', set.id)
    if (error) setError(error.message)
    await sets.refetch()
  }

  async function addDropSet(group: SessionSet[], anchor: SessionSet) {
    const { renumber, chainEnd, drop } = planDropSet(group, anchor)
    // On enchaîne tout de suite : pas de repos avant le drop
    setRestEndsAt(null)
    const results = await Promise.all([
      ...renumber.map((r) => supabase.from('session_sets').update({ set_number: r.set_number }).eq('id', r.id)),
      supabase.from('session_sets').update({ rest_sec: 0 }).eq('id', chainEnd.id),
    ])
    const failed = results.find((r) => r.error)
    if (failed?.error) {
      setError(failed.error.message)
      return sets.refetch()
    }
    const { error } = await supabase.from('session_sets').insert({
      session_id: session.id,
      exercise_id: chainEnd.exercise_id,
      exercise_position: chainEnd.exercise_position,
      specialty: chainEnd.specialty,
      superset_group: chainEnd.superset_group,
      tempo: chainEnd.tempo,
      set_kind: 'drop',
      ...setupOf(chainEnd),
      ...drop,
    })
    if (error) setError(error.message)
    await sets.refetch()
  }

  async function moveExercise(index: number, delta: -1 | 1) {
    const a = groups[index]?.[0]
    const b = groups[index + delta]?.[0]
    if (a === undefined || b === undefined) return
    const { error } = await supabase.rpc('swap_session_exercises', { p_session: session.id, p_a: a, p_b: b })
    if (error) setError(error.message)
    await Promise.all([sets.refetch(), notes.refetch()])
  }

  async function removeExercise(position: number) {
    setRemoving(null)
    const [del, delNote] = await Promise.all([
      supabase.from('session_sets').delete().eq('session_id', session.id).eq('exercise_position', position),
      supabase.from('session_exercise_notes').delete().eq('session_id', session.id).eq('exercise_position', position),
    ])
    const failed = del.error ?? delNote.error
    if (failed) setError(failed.message)
    await Promise.all([sets.refetch(), notes.refetch()])
  }

  /**
   * Position ou marque de la machine, ou prise, choisie en séance, pour toutes les séries de l'exercice.
   * null : celle de la fiche (machine) ou non précisée (prise).
   */
  async function saveSetup(position: number, patch: Pick<SessionSet, 'machine_position'> | Pick<SessionSet, 'machine_brand'> | Required<GripChoice>) {
    setChoosing(null)
    queryClient.setQueryData<SessionSet[]>(setsKey, (old) => old?.map((s) => (s.exercise_position === position ? { ...s, ...patch } : s)))
    const { error } = await supabase.from('session_sets').update(patch).eq('session_id', session.id).eq('exercise_position', position)
    if (error) {
      setError(error.message)
      return sets.refetch()
    }
    if ('machine_brand' in patch || 'grip' in patch) await refillFromHistory(position, patch)
  }

  /**
   * Nouvelle marque ou nouvelle prise en séance : les séries pas encore faites reprennent les charges
   * et répétitions de la dernière fois avec cette marque et cette prise, s'il y en a une (sinon elles restent telles quelles).
   */
  async function refillFromHistory(position: number, patch: Partial<Pick<SessionSet, 'machine_brand' | 'grip' | 'grip_width'>>) {
    const group = groups.find(([p]) => p === position)?.[1]
    if (!group || group[0].specialty === 'cardio') return
    const setup = { ...group[0], ...patch }
    const before = previous.data?.get(historyKey(setup.exercise_id, historyBrand(exerciseMap.get(setup.exercise_id), setup.machine_brand), setup))?.sets
    const refilled = refillUpdates(group, before)
    // Les drops programmés suivent les nouvelles charges de leurs séries
    const updates: { id: string; weight_kg: number; reps?: number }[] = [
      ...refilled,
      ...withDropChains(group, refilled.map((u) => ({ id: u.id, weight_kg: u.weight_kg }))).slice(refilled.length),
    ]
    const byId = new Map(updates.map((u) => [u.id, u]))
    queryClient.setQueryData<SessionSet[]>(setsKey, (old) => old?.map((s) => (byId.has(s.id) ? { ...s, ...byId.get(s.id) } : s)))
    const results = await Promise.all(updates.map((u) => supabase.from('session_sets')
      .update({ weight_kg: u.weight_kg, ...(u.reps !== undefined ? { reps: u.reps } : {}) }).eq('id', u.id)))
    const failed = results.find((r) => r.error)
    if (failed?.error) {
      setError(failed.error.message)
      await sets.refetch()
    }
  }

  /**
   * Remplace l'exercice à cette place. Les séries déjà faites restent à l'ancien exercice ;
   * les autres passent au nouveau, avec les charges et répétitions de la dernière fois.
   */
  async function replaceExercise(position: number, exercise: Exercise) {
    setReplacing(null)
    setError(null)
    const { data: target, error } = await supabase.rpc('replace_session_exercise', { p_session: session.id, p_position: position, p_exercise: exercise.id })
    if (error) {
      setError(error.message)
      return Promise.all([sets.refetch(), notes.refetch()])
    }
    const before = exercise.muscle_group === 'cardio' ? undefined
      : (await lastSessionSets(session.athlete_id, [exercise.id])).get(historyKey(exercise.id, historyBrand(exercise)))?.sets
    const moved = unwrap(await supabase.from('session_sets').select('*').eq('session_id', session.id)
      .eq('exercise_position', target as number).eq('done', false).order('set_number')) as SessionSet[]
    // Séries : celles de la dernière fois, une à une ; drops : en baisse depuis la série qu'ils suivent
    let index = 0
    let parentKg = 0
    const changes = moved.map((s) => {
      if (s.set_kind === 'drop') {
        parentKg = dropStepWeight(parentKg, s.drop_pct == null ? null : Number(s.drop_pct), s.drop_kg == null ? null : Number(s.drop_kg))
        return { id: s.id, weight_kg: parentKg }
      }
      const b = before?.[index++]
      parentKg = b?.weight_kg ?? 0
      return { id: s.id, weight_kg: parentKg, ...(b ? { reps: b.reps } : {}) }
    })
    const results = await Promise.all(changes.map(({ id, ...change }) => supabase.from('session_sets').update(change).eq('id', id)))
    const failed = results.find((r) => r.error)
    if (failed?.error) setError(failed.error.message)
    await Promise.all([sets.refetch(), notes.refetch()])
  }

  async function linkSuperset(index: number) {
    const join = joinSuperset(groups.map(([position, group]) => ({ position, group: group[0].superset_group })), index)
    if (!join) return
    const { error } = await supabase.from('session_sets').update({ superset_group: join.group })
      .eq('session_id', session.id).in('exercise_position', join.positions)
    if (error) setError(error.message)
    await sets.refetch()
  }

  async function unlinkSuperset(index: number) {
    const split = splitSuperset(groups.map(([position, group]) => ({ position, group: group[0].superset_group })), index)
    if (!split) return
    const { error } = await supabase.from('session_sets').update({ superset_group: split.group })
      .eq('session_id', session.id).in('exercise_position', split.positions)
    if (error) setError(error.message)
    await sets.refetch()
  }

  async function saveNote(position: number, text: string) {
    const note = text.trim()
    const current = notes.data?.get(position) ?? ''
    if (note === current) return
    const { error } = note
      ? await supabase.from('session_exercise_notes').upsert({ session_id: session.id, exercise_position: position, note, updated_at: new Date().toISOString() })
      : await supabase.from('session_exercise_notes').delete().eq('session_id', session.id).eq('exercise_position', position)
    if (error) setError(error.message)
    await queryClient.invalidateQueries({ queryKey: notesKey })
  }

  /**
   * Tempo de la série `from` et, sauf `onlyThis`, des séries suivantes pas encore faites
   * (les séries faites gardent le tempo réellement suivi). null : retiré.
   */
  async function saveTempo(group: SessionSet[], from: SessionSet, tempo: string | null, onlyThis = false) {
    setEditingTempo(null)
    const ids = new Set([from.id, ...(onlyThis ? [] : tempoTargets(group, from).map((s) => s.id))])
    queryClient.setQueryData<SessionSet[]>(setsKey, (old) => old?.map((s) => (ids.has(s.id) ? { ...s, tempo } : s)))
    const { error } = await supabase.from('session_sets').update({ tempo }).in('id', [...ids])
    if (error) {
      setError(error.message)
      await sets.refetch()
    }
  }

  async function addExercise(exercise: Exercise) {
    setPicking(false)
    const position = groups.length ? groups[groups.length - 1][0] + 1 : 0
    // On reprend les séries de la dernière fois (charges et répétitions), modifiables
    // Exercice cardio : un intervalle sans objectif, le réalisé se saisit en temps, distance…
    const cardio = exercise.muscle_group === 'cardio'
    const before = cardio ? undefined : (await lastSessionSets(session.athlete_id, [exercise.id])).get(historyKey(exercise.id, historyBrand(exercise)))?.sets
    const model = before?.length ? before : [{ reps: cardio ? 0 : 10, weight_kg: 0 }]
    const { error } = await supabase.from('session_sets').insert(model.map((s, i) => ({
      session_id: session.id,
      exercise_id: exercise.id,
      exercise_position: position,
      set_number: i + 1,
      reps: s.reps,
      weight_kg: s.weight_kg,
      rest_sec: cardio ? 60 : 90,
      ...(cardio ? { specialty: 'cardio' as const } : {}),
    })))
    if (error) setError(error.message)
    await sets.refetch()
  }

  async function finish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const rpe = Number(form.get('rpe'))
    const notes = String(form.get('notes') ?? '').trim()
    setError(null)
    // Les séries non cochées ne sont pas conservées
    const del = await supabase.from('session_sets').delete().eq('session_id', session.id).eq('done', false)
    if (del.error) return setError(del.error.message)
    const { error } = await supabase.from('sessions')
      .update({ ended_at: new Date().toISOString(), rpe, notes: notes || null })
      .eq('id', session.id)
    if (error) return setError(error.message)
    setRestEndsAt(null)
    await queryClient.invalidateQueries()
    navigate(`/historique/${session.id}`)
  }

  async function rename(name: string) {
    setError(null)
    const { error } = await supabase.from('sessions').update({ name }).eq('id', session.id)
    if (error) return setError(error.message)
    setRenaming(false)
    await queryClient.invalidateQueries({ queryKey: ACTIVE_SESSION_KEY })
  }

  async function abandon() {
    setAbandoning(false)
    const { error } = await supabase.from('sessions').delete().eq('id', session.id)
    if (error) return setError(error.message)
    setRestEndsAt(null)
    await queryClient.invalidateQueries({ queryKey: ACTIVE_SESSION_KEY })
    navigate('/')
  }

  const doneCount = sets.data?.filter((s) => s.done).length ?? 0
  const total = sets.data?.length ?? 0

  return (
    <div className="stack-lg session-runner">
      <header className="page-head">
        {renaming ? (
          <WorkoutNameForm workout={session} onCancel={() => setRenaming(false)} onSave={rename} />
        ) : (
          <div className="session-title">
            <h1>{session.name}</h1>
            {!session.workout_id && (
              <button type="button" className="icon-button" aria-label="Renommer la séance" title="Renommer la séance"
                onClick={() => setRenaming(true)}><span aria-hidden="true">✎</span></button>
            )}
          </div>
        )}
        <p className="meta">
          <span>Commencée il y a {formatDuration(Date.parse(session.started_at), now)}</span>
          {plan.data?.force && <span>{plan.data.force}</span>}
        </p>
        <div className="session-progress">
          <ProgressRing value={doneCount} max={total} size={52} label={`${doneCount} séries faites sur ${total}`}>
            {doneCount}
          </ProgressRing>
          <output aria-live="polite">{doneCount} sur {total} séries</output>
        </div>
      </header>
      <ErrorMessage error={error} />

      {sets.isPending && <Loading />}
      {groups.length === 0 && !sets.isPending && (
        <section className="card session-empty" aria-labelledby="empty-title">
          <h2 id="empty-title">Aucun exercice pour l’instant</h2>
          <p className="hint">
            Cherche parmi tous les exercices, par nom, muscle ou marque.
          </p>
          <button type="button" className="primary" onClick={() => setPicking(true)}>
            <Icon name="search" /> Ajouter un exercice
          </button>
        </section>
      )}
      {groups.length > 0 && (
        <div className="fold-all">
          <button type="button" className="link" onClick={() => setReordering(true)}>Organiser les exercices</button>
        </div>
      )}

      {groups.map(([position, group], index) => {
        const exercise = exerciseMap.get(group[0].exercise_id)
        const prev = previous.data?.get(historyKey(group[0].exercise_id, historyBrand(exercise, group[0].machine_brand), group[0]))
        const nextSet = group.find((s) => !s.done) ?? group.at(-1)!
        const headingId = `ex-${position}`
        const specialty = group[0].specialty
        const cardio = specialty === 'cardio'
        // Cible de la prochaine série à faire (elle peut changer d'une série à l'autre)
        const targetRpe = nextSet.target_rpe !== null ? Number(nextSet.target_rpe) : null
        const tempoVaried = group.some((s) => s.tempo !== group[0].tempo)
        const varied = tempoVaried || group.some((s) => s.set_kind !== 'normal' || Number(s.target_rpe) !== Number(group[0].target_rpe))
        const targetPercent = targetRpe !== null ? percentOf1RM(nextSet.reps, targetRpe) : null
        const slot = supersets.get(position)
        const nextInSuperset = slot && slot.order < slot.size ? groups[index + 1] : undefined
        const collapsed = isFolded(position)
        const bodyId = `ex-body-${position}`
        const doneHere = group.filter((s) => s.done).length
        const planned = planByExercise.get(`${group[0].exercise_id}#${gripKey(group[0])}`) ?? planByExercise.get(group[0].exercise_id)
        const grip = gripLabel(group[0])
        const showNotes = planned?.notes_visible ?? true
        const labels = setLabels(group)
        // Back-off en % à faire : rappel de sa référence et du calcul
        const backoffPct = !cardio && nextSet.set_kind === 'backoff' && !nextSet.done && nextSet.backoff_pct !== null ? Number(nextSet.backoff_pct) : null
        const backoffRefIndex = backoffPct !== null ? backoffReference(group.map((s) => s.set_kind), group.indexOf(nextSet)) : null
        const backoffRef = backoffRefIndex !== null ? group[backoffRefIndex] : undefined
        // Échauffement ou montée en gamme en % à faire : rappel de la charge de travail et du calcul
        const workPct = !cardio && isPrepKind(nextSet.set_kind) && !nextSet.done && nextSet.work_pct != null ? Number(nextSet.work_pct) : null
        const workRefIndex = workPct !== null ? workReference(group.map((s) => s.set_kind), group.indexOf(nextSet)) : null
        const workRef = workRefIndex !== null ? group[workRefIndex] : undefined
        // Drop programmé à faire : rappel de la série qu'il prolonge et du calcul
        const dropParent = !cardio && nextSet.set_kind === 'drop' && !nextSet.done && (nextSet.drop_pct != null || nextSet.drop_kg != null)
          ? group[group.indexOf(nextSet) - 1] : undefined
        const firstWork = group.findIndex((s) => !isPrepKind(s.set_kind))
        const hasPrep = !cardio && firstWork !== 0 && group.some((s) => isPrepKind(s.set_kind))
        const testBlock = group[0].force_block_id ? setBlocks.data?.get(group[0].force_block_id) : undefined
        const blockTest = !cardio && isTestStep(testBlock, group[0].force_step)
        // Séance de test du bloc, test lancé à la demande, ou 1RM déjà validé dans cette séance
        const isTest = !cardio && (blockTest || manualTests.isCollapsed(String(position)) || tested.data?.has(group[0].exercise_id) === true)
        const supersetClass = slot ? ` in-superset${slot.order === 1 ? ' superset-first' : ''}${slot.order === slot.size ? ' superset-last' : ''}` : ''
        return (
          <section key={position} className={`card exercise-block${supersetClass}${collapsed ? ' collapsed' : ''}`} aria-labelledby={headingId}>
            <div className="block-head">
              <h2 id={headingId}>
                <span className="station" aria-hidden="true">{slot ? slotLabel(slot) : String(index + 1).padStart(2, '0')}</span>
                {exercise?.name ?? 'Exercice'}
              </h2>
              {collapsed && <span className="muted small fold-summary">{doneHere} / {group.length} {cardio ? 'intervalles' : 'séries'}</span>}
              <CollapseButton label={exercise?.name ?? 'l’exercice'} collapsed={collapsed} controls={bodyId} onToggle={() => folded.toggle(String(position))} />
            </div>
            <div id={bodyId} className="block-body" hidden={collapsed}>
            {slot && (
              <p className="superset-note">
                <span className="superset-tag">{groupLabel(slot)}</span>
                {nextInSuperset
                  ? `Enchaîne avec ${nameWithGrip(nextInSuperset[1][0]) || 'l’exercice suivant'}, sans repos`
                  : `Repos ${group[0].rest_sec} s après cette série, puis retour à ${exerciseMap.get(groups.find(([p]) => p === slot.group)?.[1][0].exercise_id ?? '')?.name ?? 'au premier exercice'}`}
              </p>
            )}
            <p className="muted small exercise-meta">
              {grip && <span className="grip-chip">{grip}</span>}
              {exercise?.requires_equipment && <span>{setupLabel(exercise, { position: group[0].machine_position, brand: group[0].machine_brand })}</span>}
              {!cardio && <span>{prev?.sets.length
                ? `Dernière fois${prev.date ? ` (${formatShortDate(prev.date)})` : ''} : ${prev.sets.map(describePrevious).join(' · ')}`
                : grip ? 'Première fois avec cette prise'
                  : historyBrand(exercise, group[0].machine_brand) ? 'Première fois sur cette machine' : 'Première fois sur cet exercice'}</span>}
            </p>
            {showNotes && (planned?.notes || exercise?.description) && (
              <div className="coach-notes">
                <span className="coach-notes-label">Consignes</span>
                {planned?.notes && <p>{planned.notes}</p>}
                {exercise?.description && <p className="muted">{exercise.description}</p>}
              </div>
            )}
            {cardio && metricsOf(sessionTarget(nextSet)).length > 0 && (
              <p className="rpe-target cardio-target">
                <span className="rpe-target-value">{describeCardio(sessionTarget(nextSet))}</span>
                <span>
                  Objectif{group.length > 1 ? ` de l’intervalle ${nextSet.set_number}` : ''}
                  {group[0].rest_sec > 0 && group.length > 1 ? `, repos ${group[0].rest_sec} s entre les intervalles` : ''}
                </span>
              </p>
            )}
            {targetRpe !== null && (
              <p className="rpe-target">
                <span className="rpe-target-value">RPE {formatRpe(targetRpe)}</span>
                <span>{varied ? `cible de la série ${nextSet.set_number}` : 'cible'}, soit {formatRpe(rirFor(targetRpe))} rép. en réserve{targetPercent !== null ? ` · ${formatNumber(targetPercent)} % du 1RM` : ''}</span>
              </p>
            )}
            {backoffPct !== null && backoffRef && (
              <p className="rpe-target backoff-target">
                <span className="rpe-target-value">−{formatNumber(backoffPct)} %</span>
                <span>
                  Back-off, série {labels.get(nextSet.id)!.number} : {formatKg(Number(backoffRef.weight_kg))} ({backoffRef.set_kind === 'top' ? 'top set' : `série ${labels.get(backoffRef.id)!.number}`}) − {formatNumber(backoffPct)} %
                  {' '}= {formatKg(backoffWeight(Number(backoffRef.weight_kg), backoffPct))}
                </span>
              </p>
            )}
            {workPct !== null && workRef && (
              <p className="rpe-target prep-target">
                <span className="rpe-target-value">{formatNumber(workPct)} %</span>
                <span>
                  {SET_KIND_LABELS[nextSet.set_kind]} {labels.get(nextSet.id)!.number} : {formatNumber(workPct)} % de {formatKg(Number(workRef.weight_kg))} (série de travail {labels.get(workRef.id)!.number})
                  {' '}= {formatKg(workPctWeight(Number(workRef.weight_kg), workPct))}
                </span>
              </p>
            )}
            {dropParent && (
              <p className="rpe-target drop-target">
                <span className="rpe-target-value">{dropStepLabel(nextSet.drop_pct, nextSet.drop_kg)}</span>
                <span>
                  Drop {labels.get(nextSet.id)!.drop} de la série {labels.get(nextSet.id)!.number}, sans repos : {formatKg(Number(dropParent.weight_kg))} {dropStepLabel(nextSet.drop_pct, nextSet.drop_kg).replace('−', '− ')}
                  {' '}= {formatKg(dropStepWeight(Number(dropParent.weight_kg), nextSet.drop_pct == null ? null : Number(nextSet.drop_pct), nextSet.drop_kg == null ? null : Number(nextSet.drop_kg)))}
                </span>
              </p>
            )}
            {!cardio && editingTempo === position && (
              <TempoEditor exerciseName={exercise?.name ?? 'l’exercice'} tempo={nextSet.tempo} setNumber={labels.get(nextSet.id)!.number}
                hasFollowing={tempoTargets(group, nextSet).length > 0}
                onSave={(tempo, onlyThis) => saveTempo(group, nextSet, tempo, onlyThis)} onCancel={() => setEditingTempo(null)} />
            )}
            {!cardio && editingTempo !== position && nextSet.tempo && (
              <div className="tempo-target">
                <span className="tempo-target-value">Tempo {nextSet.tempo}</span>
                <span className="tempo-target-text">{tempoVaried ? `Série ${labels.get(nextSet.id)!.number} : ` : ''}{describeTempo(nextSet.tempo)}</span>
                <span className="tempo-target-actions">
                  <button type="button" className="link" onClick={() => setEditingTempo(position)}
                    aria-label={`Modifier le tempo, ${exercise?.name ?? 'exercice'}`}>Modifier</button>
                  <button type="button" className="link" onClick={() => saveTempo(group, nextSet, null)}
                    aria-label={`Retirer le tempo, ${exercise?.name ?? 'exercice'}`}>Retirer</button>
                </span>
              </div>
            )}
            {showsBarLoad({ specialty, exercise }) && <BarLoad weightKg={Number(nextSet.weight_kg)} />}
            {cardio ? (
              <CardioTable group={group} exerciseName={exercise?.name ?? ''}
                onUpdate={(id, patch) => updateSet(id, patch)}
                onToggle={toggleDone} onRemove={removeSet} />
            ) : (
            <table className="sets-table">
              <caption className="visually-hidden">Séries de {exercise?.name}</caption>
              <thead>
                <tr>
                  <th scope="col">Série</th>
                  <th scope="col">kg</th>
                  <th scope="col">Reps</th>
                  {/* RPE ressenti : facultatif, proposé sur tous les exercices */}
                  <th scope="col"><abbr title="RPE ressenti (facultatif)">RPE</abbr></th>
                  <th scope="col">Faite</th>
                  <th scope="col"><span className="visually-hidden">Supprimer</span></th>
                </tr>
              </thead>
              <tbody>
                {group.map((set, i) => (
                  <Fragment key={set.id}>
                  {hasPrep && i === firstWork && (
                    <tr className="work-divider">
                      <th scope="rowgroup" colSpan={6}>Séries de travail</th>
                    </tr>
                  )}
                  <SetRow set={set} exerciseName={exercise?.name ?? ''} cardio={cardio} showTarget={varied} showTempo={tempoVaried}
                    label={labels.get(set.id)!}
                    // Le « + » est sur la dernière ligne de chaque série (après ses drops éventuels)
                    onAddDrop={!cardio && !isPrepKind(set.set_kind) && group[i + 1]?.set_kind !== 'drop' ? () => addDropSet(group, set) : undefined}
                    before={set.set_kind === 'drop' ? undefined : prev?.sets[labels.get(set.id)!.seq - 1]}
                    onUpdate={(patch) => updateSet(set.id, patch)}
                    onToggle={() => toggleDone(set)}
                    onRemove={() => removeSet(set)} />
                  </Fragment>
                ))}
              </tbody>
            </table>
            )}
            <div className="set-actions">
              <button type="button" className="add-set" onClick={() => addSet(group)}>{cardio ? '+ Ajouter un intervalle' : '+ Ajouter une série'}</button>
              <ExerciseOptions exerciseName={exercise?.name ?? 'exercice'} position={position} items={[
                ...(exercise?.requires_equipment && (exercise.positions?.length ?? 0) > 1 ? [{
                  label: 'Changer de position', ariaLabel: `Changer de position, ${exercise.name}`,
                  onSelect: () => setChoosing({ kind: 'position', position }),
                }] : []),
                ...(exercise?.requires_equipment && (exercise.brands?.length ?? 0) > 1 ? [{
                  label: 'Changer de marque', ariaLabel: `Changer de marque, ${exercise.name}`,
                  onSelect: () => setChoosing({ kind: 'brand', position }),
                }] : []),
                ...(!cardio ? [{
                  label: hasGrip(group[0]) ? 'Changer de prise' : 'Préciser la prise', ariaLabel: `Prise, ${exercise?.name ?? 'exercice'}`,
                  onSelect: () => setChoosing({ kind: 'grip', position }),
                }] : []),
                {
                  label: 'Changer d’exercice', ariaLabel: `Changer d’exercice, ${exercise?.name ?? 'exercice'}`,
                  onSelect: () => setReplacing(position),
                },
                ...(index > 0 ? [{
                  label: 'Monter', ariaLabel: `Monter dans la séance, ${exercise?.name ?? 'exercice'}`,
                  onSelect: () => moveExercise(index, -1),
                }] : []),
                ...(index < groups.length - 1 ? [{
                  label: 'Descendre', ariaLabel: `Descendre dans la séance, ${exercise?.name ?? 'exercice'}`,
                  onSelect: () => moveExercise(index, 1),
                }] : []),
                ...(notes.data?.get(position) || openNotes.has(position) ? [] : [{
                  label: 'Commentaire', ariaLabel: `Ajouter un commentaire, ${exercise?.name ?? 'exercice'}`,
                  onSelect: () => toggleNote(position, true),
                }]),
                ...(!cardio && !nextSet.tempo && editingTempo !== position ? [{
                  label: 'Tempo', ariaLabel: `Ajouter un tempo, ${exercise?.name ?? 'exercice'}`,
                  onSelect: () => setEditingTempo(position),
                }] : []),
                ...(!cardio && !isTest ? [{
                  label: 'Test 1RM', ariaLabel: `Tester le 1RM, ${exercise?.name ?? 'exercice'}`,
                  onSelect: () => manualTests.toggle(String(position)),
                }] : []),
                {
                  label: 'Supprimer l’exercice', ariaLabel: `Supprimer l’exercice, ${exercise?.name ?? 'exercice'}`, danger: true,
                  onSelect: () => setRemoving({ position, name: exercise?.name ?? 'Exercice' }),
                },
              ]} />
            </div>
            {isTest && (
              <OneRepMaxTest key={`test-${position}:${tested.data?.get(group[0].exercise_id)?.weight_kg ?? ''}`}
                exerciseName={exercise?.name ?? 'l’exercice'} position={position}
                best={bestSuccessfulBar(group)} validated={tested.data?.get(group[0].exercise_id)}
                nextAttempt={nextAttemptWeight(group)} onAttempt={() => addAttempt(group)}
                onCancel={!blockTest && !tested.data?.has(group[0].exercise_id) ? () => manualTests.toggle(String(position)) : undefined}
                onValidate={(kg) => validateMax(group[0].exercise_id, blockTest ? testBlock : undefined, kg)} />
            )}
            {(notes.data?.get(position) || openNotes.has(position)) && (
              <ExerciseNote key={`${position}:${notes.data?.get(position) ?? ''}`} exerciseName={exercise?.name ?? 'l’exercice'} position={position}
                note={notes.data?.get(position) ?? ''}
                onSave={(text) => { saveNote(position, text); if (!text.trim()) toggleNote(position, false) }} />
            )}
            </div>
          </section>
        )
      })}

      <div className="session-actions">
        {groups.length > 0 && <button type="button" onClick={() => setPicking(true)}>+ Ajouter un exercice</button>}
        <button type="button" className="primary cta" onClick={() => setFinishing(true)}>Terminer la séance</button>
        <div className="secondary-actions">
          <button type="button" className="danger-link" onClick={() => setAbandoning(true)}>Abandonner</button>
        </div>
      </div>

      <RestTimer endsAt={restEndsAt} onChange={setRestEndsAt} />

      <Dialog open={reordering} onClose={() => setReordering(false)} title="Organiser les exercices">
        {groups.length === 0 && <p className="muted">Aucun exercice dans cette séance.</p>}
        <ol className="plain-list reorder-list">
          {groups.map(([position, group], index) => {
            const name = nameWithGrip(group[0]) || 'Exercice'
            const slot = supersets.get(position)
            const linkedToNext = slot !== undefined && slot.order < slot.size
            const nextName = index < groups.length - 1 ? nameWithGrip(groups[index + 1][1][0]) || 'l’exercice suivant' : ''
            return (
              <Fragment key={position}>
                <li>
                  <span className="station" aria-hidden="true">{slot ? slotLabel(slot) : String(index + 1).padStart(2, '0')}</span>
                  <span className="reorder-name">{name}</span>
                  <button type="button" className="icon-button" aria-label={`Monter ${name}`} disabled={index === 0} onClick={() => moveExercise(index, -1)}>↑</button>
                  <button type="button" className="icon-button" aria-label={`Descendre ${name}`} disabled={index === groups.length - 1} onClick={() => moveExercise(index, 1)}>↓</button>
                  <DeleteButton small label={`Supprimer ${name}`} onClick={() => setRemoving({ position, name })} />
                </li>
                {linkedToNext ? (
                  <li className="superset-unlink">
                    <span className="superset-tag">{groupLabel(slot)}</span>
                    <button type="button" className="link" aria-label={`Séparer ${name} et ${nextName}`} onClick={() => unlinkSuperset(index)}>
                      Séparer
                    </button>
                  </li>
                ) : index < groups.length - 1 && (
                  <li className="superset-unlink">
                    <button type="button" className="link" aria-label={`Enchaîner ${name} et ${nextName}`} onClick={() => linkSuperset(index)}>
                      + Enchaîner
                    </button>
                  </li>
                )}
              </Fragment>
            )
          })}
        </ol>
        <button type="button" className="primary" onClick={() => setReordering(false)}>Terminé</button>
      </Dialog>

      <Dialog open={picking} onClose={() => setPicking(false)} title="Ajouter un exercice">
        <ExerciseSearch onPick={addExercise} />
      </Dialog>

      <Dialog open={choosing !== null} onClose={() => setChoosing(null)}
        title={choosing?.kind === 'brand' ? 'Marque de la machine' : choosing?.kind === 'grip' ? 'Prise' : 'Position sur la machine'}>
        {choosing && (() => {
          const group = groups.find(([p]) => p === choosing.position)?.[1]
          const exercise = group && exerciseMap.get(group[0].exercise_id)
          if (!group || !exercise) return null
          if (choosing.kind === 'grip') {
            return (
              <GripPicker exerciseName={exercise.name} value={group[0]}
                onSave={(value) => saveSetup(choosing.position, value)} />
            )
          }
          return choosing.kind === 'position' ? (
            <SetupChoice legend={`Position pour ${exercise.name}`} options={POSITION_ORDER.filter((p) => exercise.positions?.includes(p)).map((p) => ({ value: p, label: POSITION_LABELS[p] }))}
              value={group[0].machine_position ?? null}
              onPick={(value) => saveSetup(choosing.position, { machine_position: value as MachinePosition | null })} />
          ) : (
            <SetupChoice legend={`Marque pour ${exercise.name}`} options={(exercise.brands ?? []).map((b) => ({ value: b, label: b }))}
              value={group[0].machine_brand ?? null}
              onPick={(value) => saveSetup(choosing.position, { machine_brand: value })} />
          )
        })()}
      </Dialog>

      <Dialog open={replacing !== null} onClose={() => setReplacing(null)}
        title={`Remplacer ${exerciseMap.get(groups.find(([p]) => p === replacing)?.[1][0].exercise_id ?? '')?.name ?? 'l’exercice'}`}>
        {replacing !== null && (() => {
          const group = groups.find(([p]) => p === replacing)?.[1]
          if (!group) return null
          const current = exerciseMap.get(group[0].exercise_id)
          const done = group.filter((s) => s.done).length
          const cardio = group[0].specialty === 'cardio'
          return (
            <>
              <p className="hint">
                {done
                  ? `${done > 1 ? `Tes ${done} séries déjà faites restent` : 'Ta série déjà faite reste'} à ${current?.name ?? 'l’exercice actuel'} ; les suivantes passent au nouvel exercice, juste après.`
                  : 'Les séries passent au nouvel exercice, avec tes charges de la dernière fois.'}
              </p>
              <ExerciseSearch onPick={(exercise) => replaceExercise(replacing, exercise)}
                filter={(e) => e.id !== group[0].exercise_id && (e.muscle_group === 'cardio') === cardio} />
            </>
          )
        })()}
      </Dialog>

      <Dialog open={finishing} onClose={() => setFinishing(false)} title="Terminer la séance">
        <form onSubmit={finish} className="stack">
          <RpeField />
          <div className="field">
            <label htmlFor="notes">Notes (facultatif)</label>
            <textarea id="notes" name="notes" rows={3} />
          </div>
          {sets.data && doneCount < sets.data.length && (
            <p className="hint">Les {sets.data.length - doneCount} séries non cochées ne seront pas enregistrées.</p>
          )}
          <button type="submit" className="primary" autoFocus>Enregistrer la séance</button>
        </form>
      </Dialog>

      <ConfirmDialog open={removing !== null} title={`Supprimer ${removing?.name ?? 'l’exercice'} ?`}
        message="L’exercice, ses séries et son commentaire seront retirés de cette séance."
        confirmLabel="Supprimer" onConfirm={() => removing && removeExercise(removing.position)} onCancel={() => setRemoving(null)} />

      <ConfirmDialog open={abandoning} title="Abandonner la séance ?"
        message="La séance en cours et toutes ses séries seront supprimées."
        confirmLabel="Abandonner" onConfirm={abandon} onCancel={() => setAbandoning(false)} />
    </div>
  )
}

function RpeField() {
  const [value, setValue] = useState(7)
  return (
    <div className="field">
      <label htmlFor="rpe">Intensité ressentie (RPE) : <output htmlFor="rpe">{value}/10</output></label>
      <input id="rpe" name="rpe" type="range" min={1} max={10} step={1} value={value}
        onChange={(e) => setValue(Number(e.target.value))} aria-describedby="rpe-help" />
      <span id="rpe-help" className="hint">1 = très facile, 10 = effort maximal.</span>
    </div>
  )
}

interface SetRowProps {
  set: SessionSet
  exerciseName: string
  cardio: boolean
  /** Affiche la saisie du RPE ressenti */
  /** Les séries diffèrent : on affiche le type et le RPE cible de chacune */
  showTarget: boolean
  /** Numéro affiché ; un drop set porte le numéro de sa série, l'échauffement est numéroté à part */
  label: SetLabel
  /** La même série lors de la dernière séance */
  before: PreviousSet | undefined
  onUpdate: (patch: Partial<SessionSet>) => void
  onToggle: () => void
  onRemove: () => void
  /** Ajoute un drop set juste après cette série (absent : pas de bouton) */
  onAddDrop?: () => void
  /** Le tempo change d'une série à l'autre : on l'affiche sur chaque ligne */
  showTempo?: boolean
}

const KIND_SHORT: Record<SessionSet['set_kind'], string> = { normal: '', warmup: 'Éch.', ramp: 'Mont.', top: 'Top', backoff: 'B-off', drop: '' }

function SetRow({ set, exerciseName, cardio, showTarget, label: shown, before, onUpdate, onToggle, onRemove, onAddDrop, showTempo }: SetRowProps) {
  // État local pour que la case réagisse immédiatement, avant la réponse du serveur
  const [done, setDone] = useState(set.done)
  const [syncedDone, setSyncedDone] = useState(set.done)
  if (set.done !== syncedDone) {
    setSyncedDone(set.done)
    setDone(set.done)
  }
  const label = shown.drop ? `${exerciseName}, drop set ${shown.drop} de la série ${shown.number}`
    : shown.prep ? `${exerciseName}, ${SET_KIND_LABELS[set.set_kind].toLowerCase()} ${shown.number}`
    : `${exerciseName}, série ${shown.number}`
  function commitWeight(input: HTMLInputElement) {
    const value = parseDecimal(input.value)
    if (value === null || value > 1000) {
      input.setCustomValidity('Saisis une charge valide, par exemple 62,5')
      input.reportValidity()
      return
    }
    input.setCustomValidity('')
    if (value !== Number(set.weight_kg)) onUpdate({ weight_kg: value })
  }
  function commitReps(input: HTMLInputElement) {
    const value = Number(input.value)
    if (!Number.isInteger(value) || value < 0 || value > 1000) {
      input.setCustomValidity('Saisis un nombre entier de répétitions')
      input.reportValidity()
      return
    }
    input.setCustomValidity('')
    if (value !== set.reps) onUpdate({ reps: value })
  }
  return (
    <>
    <tr className={[done && 'done', shown.drop && 'drop-row', shown.prep && 'prep-row', onAddDrop && 'has-drop-add'].filter(Boolean).join(' ') || undefined}>
      <th scope="row">
        <span className="set-num">
          {shown.drop ? <span className="drop-label" title="Drop set : enchaîné sans repos, charge réduite"><span aria-hidden="true">↳ </span>Drop</span>
            : shown.prep ? <span className="prep-label"><abbr title={SET_KIND_LABELS[set.set_kind]}>{KIND_SHORT[set.set_kind]}</abbr></span>
            : shown.number}
        </span>
        {shown.drop !== null && (set.drop_pct != null || set.drop_kg != null) && (
          <span className="set-target">
            <span title={`Drop programmé : ${dropStepLabel(set.drop_pct, set.drop_kg)} par rapport à la ligne précédente`}>{dropStepLabel(set.drop_pct, set.drop_kg)}</span>
            {set.target_rpe !== null && <span title="Jusqu’à l’échec">@{formatRpe(Number(set.target_rpe))}</span>}
          </span>
        )}
        {(showTarget || (shown.prep && set.work_pct != null)) && !shown.drop && (
          <span className="set-target">
            {!shown.prep && KIND_SHORT[set.set_kind] && <span title={SET_KIND_LABELS[set.set_kind]}>{KIND_SHORT[set.set_kind]}</span>}
            {shown.prep && set.work_pct != null && (
              <span title={`${formatNumber(Number(set.work_pct))} % de la charge de travail`}>{formatNumber(Number(set.work_pct))} %</span>
            )}
            {set.set_kind === 'backoff' && set.backoff_pct !== null && (
              <span title={`Back-off : ${formatNumber(Number(set.backoff_pct))} % de moins que la top set`}>−{formatNumber(Number(set.backoff_pct))} %</span>
            )}
            {set.target_rpe !== null && <span>@{formatRpe(Number(set.target_rpe))}</span>}
            {showTempo && set.tempo && <span title={`Tempo : ${describeTempo(set.tempo)}`}>{compactTempo(set.tempo)}</span>}
          </span>
        )}
      </th>
      <td>
        {/* La clé recrée le champ quand la charge change ailleurs (back-off recalculé depuis la top set) */}
        <input key={String(Number(set.weight_kg))} type="text" inputMode="decimal" enterKeyHint="next" aria-label={`Charge, ${label}`}
          defaultValue={decimalText(set.weight_kg)}
          onInput={(e) => e.currentTarget.setCustomValidity('')}
          onBlur={(e) => commitWeight(e.currentTarget)} />
        {before && !cardio && (
          <span className="set-before" title="La même série, la dernière fois">
            <span className="visually-hidden">La dernière fois : </span>{describePrevious(before)}
          </span>
        )}
      </td>
      <td>
        <input key={String(set.reps)} type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="done" aria-label={`${cardio ? 'Minutes' : 'Répétitions'}, ${label}`}
          defaultValue={set.reps}
          onInput={(e) => e.currentTarget.setCustomValidity('')}
          onBlur={(e) => commitReps(e.currentTarget)} />
      </td>
      <td>
        <select className="rpe-select" aria-label={`RPE ressenti, ${label}`}
          value={set.rpe !== null ? String(Number(set.rpe)) : ''}
          onChange={(e) => onUpdate({ rpe: e.target.value ? Number(e.target.value) : null })}>
          <option value="">–</option>
          {[5, 5.5, ...RPE_VALUES].map((r) => <option key={r} value={String(r)}>{formatRpe(r)}</option>)}
        </select>
      </td>
      <td>
        <label className="check">
          <input type="checkbox" checked={done} onChange={() => { setDone(!done); onToggle() }} />
          <span className="visually-hidden">Série faite, {label}</span>
        </label>
      </td>
      <td>
        <DeleteButton small label={`Supprimer ${label}`} onClick={onRemove} />
      </td>
    </tr>
    {/* Le « + » du drop set : toute la largeur de la série, juste sous sa ligne */}
    {onAddDrop && (
      <tr className={done ? 'drop-add-row done' : 'drop-add-row'}>
        <td colSpan={6}>
          <button type="button" className="drop-add" onClick={onAddDrop}
            aria-label={`Ajouter un drop set à la série ${shown.number}, ${exerciseName}`}
            title="Ajouter un drop set">
            <span aria-hidden="true">+</span>
          </button>
        </td>
      </tr>
    )}
    </>
  )
}

/** Intervalles cardio : objectif et réalisé (temps, distance, calories, watts), RPE ressenti, case « fait ». */
function CardioTable({ group, exerciseName, onUpdate, onToggle, onRemove }: {
  group: SessionSet[]
  exerciseName: string
  onUpdate: (id: string, patch: Partial<SessionSet>) => void
  onToggle: (set: SessionSet) => void
  onRemove: (set: SessionSet) => void
}) {
  const metrics = sessionMetrics(group)
  return (
    <table className="sets-table cardio-table">
      <caption className="visually-hidden">Intervalles de {exerciseName}</caption>
      <thead>
        <tr>
          <th scope="col"><abbr title="Intervalle">Int.</abbr></th>
          {metrics.map((m) => <th key={m} scope="col">{CARDIO_SHORT[m]}</th>)}
          <th scope="col"><abbr title="RPE ressenti (facultatif)">RPE</abbr></th>
          <th scope="col">Fait</th>
          <th scope="col"><span className="visually-hidden">Supprimer</span></th>
        </tr>
      </thead>
      <tbody>
        {group.map((set) => (
          <CardioRow key={set.id} set={set} metrics={metrics} exerciseName={exerciseName}
            onUpdate={(patch) => onUpdate(set.id, patch)} onToggle={() => onToggle(set)} onRemove={() => onRemove(set)} />
        ))}
      </tbody>
    </table>
  )
}

const METRIC_ARIA: Record<CardioMetric, string> = { duration_sec: 'Temps', distance_m: 'Distance en mètres', calories: 'Calories', watts: 'Watts' }

function CardioRow({ set, metrics, exerciseName, onUpdate, onToggle, onRemove }: {
  set: SessionSet; metrics: CardioMetric[]; exerciseName: string
  onUpdate: (patch: Partial<SessionSet>) => void; onToggle: () => void; onRemove: () => void
}) {
  const [done, setDone] = useState(set.done)
  const [syncedDone, setSyncedDone] = useState(set.done)
  if (set.done !== syncedDone) {
    setSyncedDone(set.done)
    setDone(set.done)
  }
  const label = `${exerciseName}, intervalle ${set.set_number}`
  const target = sessionTarget(set)
  function commit(metric: CardioMetric, input: HTMLInputElement) {
    const value = parseMetric(metric, input.value)
    if (value === undefined) {
      input.setCustomValidity(metric === 'duration_sec' ? 'Saisis un temps, par exemple 1:45 ou 30 s' : 'Saisis un nombre entier')
      input.reportValidity()
      return
    }
    input.setCustomValidity('')
    if (value !== (set[metric] ?? null)) onUpdate({ [metric]: value })
  }
  return (
    <tr className={done ? 'done' : undefined}>
      <th scope="row">
        <span className="set-num">{isPrepKind(set.set_kind) ? <abbr title={SET_KIND_LABELS[set.set_kind]}>{KIND_SHORT[set.set_kind]}</abbr> : set.set_number}</span>
      </th>
      {metrics.map((m) => (
        <td key={m}>
          <input key={String(set[m] ?? '')} type="text" inputMode={m === 'duration_sec' ? 'text' : 'numeric'} enterKeyHint="next"
            aria-label={`${METRIC_ARIA[m]}, ${label}`} defaultValue={fieldText(m, set[m])}
            placeholder={m === 'duration_sec' ? 'm:ss' : undefined}
            onInput={(e) => e.currentTarget.setCustomValidity('')}
            onBlur={(e) => commit(m, e.currentTarget)} />
          {target[m] !== null && (
            <span className="set-before" title="Objectif du coach">
              <span className="visually-hidden">Objectif : </span>{formatMetric(m, target[m])}
            </span>
          )}
        </td>
      ))}
      <td>
        <select className="rpe-select" aria-label={`RPE ressenti, ${label}`}
          value={set.rpe !== null ? String(Number(set.rpe)) : ''}
          onChange={(e) => onUpdate({ rpe: e.target.value ? Number(e.target.value) : null })}>
          <option value="">–</option>
          {[5, 5.5, ...RPE_VALUES].map((r) => <option key={r} value={String(r)}>{formatRpe(r)}</option>)}
        </select>
      </td>
      <td>
        <label className="check">
          <input type="checkbox" checked={done} onChange={() => { setDone(!done); onToggle() }} />
          <span className="visually-hidden">Intervalle fait, {label}</span>
        </label>
      </td>
      <td>
        <DeleteButton small label={`Supprimer ${label}`} onClick={onRemove} />
      </td>
    </tr>
  )
}

/**
 * Recherche d'un exercice à ajouter à la séance, parmi tous les exercices (avec ou sans machine).
 */
function ExerciseSearch({ onPick, filter }: { onPick: (exercise: Exercise) => void; filter?: (exercise: Exercise) => boolean }) {
  const exercises = useExercises()
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  // La fenêtre s'ouvre (showModal) après le rendu : on place le focus juste après
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])
  const library = useMemo(
    () => sessionLibrary((exercises.data ?? []).filter((e) => !filter || filter(e))),
    [exercises.data, filter],
  )
  const results = searchLibrary(library, query)
  const searching = searchKey(query) !== ''
  const pending = exercises.isPending
  const item = (exercise: Exercise) => (
    <li key={exercise.id}>
      <button type="button" className="search-result" onClick={() => onPick(exercise)}
        aria-label={`${exercise.name}, ${setupLabel(exercise)}`}>
        <span className="search-result-text">
          <strong>{exercise.name}</strong>
          <span className="muted small">{musclesLabel(exercise)}</span>
        </span>
        <span className={exercise.requires_equipment ? 'search-tag is-machine' : 'search-tag'}>{setupLabel(exercise)}</span>
      </button>
    </li>
  )
  return (
    <div className="exercise-search">
      <search>
        <label htmlFor="ex-search" className="visually-hidden">Rechercher un exercice</label>
        <div className="search-field">
          <Icon name="search" />
          <input id="ex-search" ref={input} type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Exercice, muscle ou marque" autoComplete="off" autoCorrect="off" spellCheck={false} />
        </div>
      </search>
      {pending ? <Loading /> : (
        <div className="search-results" aria-live="polite">
          {searching ? (
            results.length ? (
              <>
                <p className="muted small">{results.length} résultat{results.length > 1 ? 's' : ''}</p>
                <ul className="plain-list search-list" aria-label="Résultats">{results.map(item)}</ul>
              </>
            ) : <Empty>Aucun exercice ne correspond.</Empty>
          ) : (
            MUSCLE_ZONES.flatMap((z) => z.muscles).map((muscle) => {
              const list = library.filter((e) => e.muscle_group === muscle)
              return list.length === 0 ? null : (
                <section key={muscle} className="search-group" aria-label={MUSCLE_LABELS[muscle]}>
                  <h3 className="search-group-title">{MUSCLE_LABELS[muscle]}</h3>
                  <ul className="plain-list search-list">{list.map(item)}</ul>
                </section>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

/** Position, marque et prise choisies en séance, recopiées sur une nouvelle série (seulement si choisies). */
function setupOf(set: SessionSet): Partial<Pick<SessionSet, 'machine_position' | 'machine_brand' | 'grip' | 'grip_width'>> {
  return {
    ...(set.machine_position ? { machine_position: set.machine_position } : {}),
    ...(set.machine_brand ? { machine_brand: set.machine_brand } : {}),
    ...gripOf(set),
  }
}

/** Prise de l'exercice pour la séance : sens et écartement, chacun facultatif. */
function GripPicker({ exerciseName, value, onSave }: {
  exerciseName: string
  value: GripChoice
  onSave: (value: Required<GripChoice>) => void
}) {
  const [grip, setGrip] = useState(value.grip ?? null)
  const [width, setWidth] = useState(value.grip_width ?? null)
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSave({ grip, grip_width: width }) }}>
      <fieldset className="segmented">
        <legend>Sens de la prise, {exerciseName}</legend>
        {GRIPS.map((g) => (
          <label key={g}>
            <input type="radio" name="grip" checked={grip === g} onChange={() => setGrip(g)} />
            {GRIP_LABELS[g]}
          </label>
        ))}
        <label>
          <input type="radio" name="grip" checked={grip === null} onChange={() => setGrip(null)} />
          Non précisé
        </label>
      </fieldset>
      {grip && <p className="hint">{GRIP_HINTS[grip]}</p>}
      <fieldset className="segmented">
        <legend>Écartement</legend>
        {GRIP_WIDTHS.map((w) => (
          <label key={w}>
            <input type="radio" name="grip-width" checked={width === w} onChange={() => setWidth(w)} />
            {GRIP_WIDTH_LABELS[w]}
          </label>
        ))}
        <label>
          <input type="radio" name="grip-width" checked={width === null} onChange={() => setWidth(null)} />
          Non précisé
        </label>
      </fieldset>
      <p className="hint">Chaque prise a son historique : les séries à faire reprennent tes charges de la dernière fois avec cette prise.</p>
      <button type="submit" className="primary">Enregistrer</button>
    </form>
  )
}

/** Une série de la dernière fois : « 40 × 12 », avec le RPE ressenti s'il a été noté (« 40 × 12 @8 »). */
function describePrevious(p: PreviousSet): string {
  return `${formatNumber(p.weight_kg)} × ${p.reps}${p.rpe !== null ? ` @${formatRpe(p.rpe)}` : ''}`
}

/** Choix de la position ou de la marque de la machine pour la séance ; « Comme la fiche » revient au choix par défaut. */
function SetupChoice({ legend, options, value, onPick }: {
  legend: string
  options: { value: string; label: string }[]
  value: string | null
  onPick: (value: string | null) => void
}) {
  return (
    <div className="stack">
      <fieldset className="segmented">
        <legend>{legend}</legend>
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name="setup-choice" checked={value === o.value} onChange={() => onPick(o.value)} />
            {o.label}
          </label>
        ))}
      </fieldset>
      {value !== null && <button type="button" className="link" onClick={() => onPick(null)}>Ne pas préciser (comme la fiche)</button>}
    </div>
  )
}

/** Options secondaires d'un exercice, regroupées dans un menu pour alléger la séance. */
function ExerciseOptions({ exerciseName, position, items }: {
  exerciseName: string
  position: number
  items: { label: string; ariaLabel: string; onSelect: () => void; danger?: boolean }[]
}) {
  const menu = useRef<HTMLDivElement>(null)
  const id = `options-${position}`
  return (
    <>
      <button type="button" className="add-set options-button" popoverTarget={id} aria-label={`Options, ${exerciseName}`}>
        Options <Icon name="chevron" />
      </button>
      <div id={id} ref={menu} popover="auto" className="options-menu">
        {items.map((item) => (
          <button key={item.label} type="button" className={item.danger ? 'danger-item' : undefined} aria-label={item.ariaLabel}
            onClick={() => { menu.current?.hidePopover(); item.onSelect() }}>
            {item.label}
          </button>
        ))}
      </div>
    </>
  )
}

/** Séries pas encore faites qui suivent `from` dans l'exercice. */
function tempoTargets(group: SessionSet[], from: SessionSet): SessionSet[] {
  return group.filter((s) => !s.done && s.set_number > from.set_number)
}

/** Saisie du tempo d'un exercice pendant la séance. */
function TempoEditor({ exerciseName, tempo, setNumber, hasFollowing, onSave, onCancel }: {
  exerciseName: string; tempo: string | null; setNumber: number
  /** D'autres séries restent à faire après celle-ci */
  hasFollowing: boolean
  onSave: (tempo: string | null, onlyThis: boolean) => void; onCancel: () => void
}) {
  const [value, setValue] = useState(tempo ?? '')
  const [invalid, setInvalid] = useState(false)
  const [onlyThis, setOnlyThis] = useState(false)
  const parsed = parseTempo(value)
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (parsed === undefined) return setInvalid(true)
    onSave(parsed, onlyThis)
  }
  return (
    <form className="tempo-editor" onSubmit={onSubmit}>
      <label className="tempo-editor-field">
        <span>Tempo</span>
        <input value={value} placeholder="3-1-X-0" autoFocus autoCapitalize="characters" autoComplete="off" spellCheck={false}
          enterKeyHint="done" aria-label={`Tempo, ${exerciseName}`} aria-invalid={invalid || undefined} aria-describedby="tempo-editor-help"
          onChange={(e) => { setValue(e.target.value); setInvalid(false) }} />
      </label>
      <button type="submit" className="primary">OK</button>
      <button type="button" className="link" onClick={onCancel}>Annuler</button>
      {hasFollowing && (
        <label className="check-row tempo-editor-scope">
          <input type="checkbox" checked={onlyThis} onChange={(e) => setOnlyThis(e.target.checked)} />
          Seulement pour la série {setNumber} (sinon aussi les suivantes)
        </label>
      )}
      <span id="tempo-editor-help" className={invalid ? 'hint error' : 'hint'} role={invalid ? 'alert' : undefined}>
        {invalid
          ? 'Tempo invalide : 4 temps séparés par des tirets, par exemple 3-1-X-0.'
          : parsed ? describeTempo(parsed) : 'Descente, pause en bas, montée, pause en haut (s). X = explosif. Vide : tempo libre.'}
      </span>
    </form>
  )
}

/** Commentaire de l'athlète sur l'exercice (ouvert depuis le menu Options). */
function ExerciseNote({ exerciseName, position, note, onSave }: { exerciseName: string; position: number; note: string; onSave: (text: string) => void }) {
  const id = `note-${position}`
  return (
    <div className="field exercise-note">
      <label htmlFor={id}>Commentaire (facultatif)</label>
      <textarea id={id} rows={2} defaultValue={note} maxLength={1000} autoFocus={note === ''}
        aria-label={`Commentaire (facultatif), ${exerciseName}`}
        placeholder="Ressenti, douleur, machine occupée…"
        onBlur={(e) => onSave(e.currentTarget.value)} />
    </div>
  )
}

/**
 * Séance Test 1RM d'un bloc Force : l'athlète valide sa meilleure barre réussie.
 * Elle devient son 1RM testé ; les charges en % du bloc en tiennent compte dès le tour suivant.
 */
function OneRepMaxTest({ exerciseName, position, best, validated, nextAttempt, onAttempt, onCancel, onValidate }: {
  exerciseName: string
  position: number
  best: number | null
  validated: OneRepMax | undefined
  /** Charge proposée pour la tentative suivante */
  nextAttempt: number
  onAttempt: () => Promise<void>
  /** Test lancé à la demande, rien de validé : on peut l'annuler */
  onCancel?: () => void
  onValidate: (kg: number) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [adding, setAdding] = useState(false)
  const id = `test-1rm-${position}`
  // Barre réussie plus lourde que le 1RM déjà validé : on propose de le remplacer
  const beaten = validated !== undefined && best !== null && best > Number(validated.weight_kg)
  const text = value ?? (validated && !beaten ? decimalText(Number(validated.weight_kg)) : best !== null ? decimalText(best) : '')
  const attempt = (
    <button type="button" className="add-set" disabled={adding}
      onClick={async () => { setAdding(true); await onAttempt(); setAdding(false) }}
      aria-label={`Tenter une barre plus haute, ${exerciseName} (${formatKg(nextAttempt)})`}>
      + Tenter une barre plus haute ({formatKg(nextAttempt)})
    </button>
  )

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const input = e.currentTarget.elements.namedItem('kg') as HTMLInputElement
    const kg = parseDecimal(text)
    if (kg === null || kg <= 0 || kg > 1000) {
      input.setCustomValidity('Saisis la charge réussie, par exemple 142,5')
      input.reportValidity()
      return
    }
    setSaving(true)
    await onValidate(kg)
    setSaving(false)
    setEditing(false)
  }

  return (
    <div className="coach-notes test-1rm" role="group" aria-labelledby={`${id}-label`}>
      <span className="coach-notes-label" id={`${id}-label`}>Test 1RM</span>
      <p>Tant que ça passe, tente plus lourd : coche chaque barre réussie, puis valide la meilleure.</p>
      {attempt}
      {validated && !editing && !beaten ? (
        <p className="test-1rm-done">
          <span role="status">1RM validé : {formatKg(Number(validated.weight_kg))}.</span>{' '}
          Les charges en % du 1RM en tiennent compte dès la prochaine séance.{' '}
          <button type="button" className="link" onClick={() => setEditing(true)} aria-label={`Modifier le 1RM validé, ${exerciseName}`}>Modifier</button>
        </p>
      ) : (
        <form className="inline-form" onSubmit={submit}>
          <p className="span-all">
            {beaten ? `Nouvelle meilleure barre : ${formatKg(best!)}, au-dessus du 1RM validé (${formatKg(Number(validated!.weight_kg))}). Valide-la pour le remplacer.`
              : 'Valide ta meilleure barre réussie : elle devient ton 1RM testé et sert au calcul des charges en % du 1RM.'}
          </p>
          <div className="field">
            <label htmlFor={id}>Meilleure barre réussie (kg)</label>
            <input id={id} name="kg" inputMode="decimal" autoComplete="off" value={text}
              aria-label={`Meilleure barre réussie (kg), ${exerciseName}`}
              placeholder={best === null ? 'Coche tes séries réussies' : undefined}
              onChange={(e) => { e.currentTarget.setCustomValidity(''); setValue(e.currentTarget.value) }} />
          </div>
          <button type="submit" className="primary" disabled={saving}>Valider ce 1RM</button>
          {editing && <button type="button" onClick={() => { setValue(null); setEditing(false) }}>Annuler</button>}
          {onCancel && !editing && (
            <button type="button" className="link span-all" onClick={onCancel} aria-label={`Annuler le test 1RM, ${exerciseName}`}>Annuler le test</button>
          )}
        </form>
      )}
    </div>
  )
}
