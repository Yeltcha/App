import { Fragment, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { supabase } from '../lib/supabase'
import { byId, useExercises } from '../lib/queries'
import { POSITION_LABELS, SPECIALTY_LABELS, type Exercise, type MachinePosition, type Specialty, type Workout, type WorkoutExercise } from '../lib/types'
import { decimalText, formatKg, formatNumber, parseDecimal } from '../lib/numbers'
import { plannedRpeLoad, type ReferenceMax } from '../lib/oneRepMax'
import { historyBrand, maxFor } from '../lib/lastSession'
import { formatRpe, RPE_VALUES, rirFor } from '../lib/rpe'
import { describeTempo, parseTempo } from '../lib/tempo'
import { formatShortDate } from '../lib/dates'
import { exerciseChoices, POSITION_ORDER, setupLabel } from '../lib/machines'
import { groupKind, groupLabel, restsAfter, slotLabel, supersetSlots, type SupersetSlot } from '../lib/superset'
import { GRIP_HINTS, GRIP_LABELS, GRIP_WIDTH_LABELS, GRIP_WIDTHS, GRIPS, gripLabel, isGrip, isGripWidth } from '../lib/grips'
import { backoffReference, describeSet, isPrepKind, planSummary, isValidBackoffPct, isValidPct1rm, isValidWorkPct, plannedSetLoad, plannedSetLoads, plannedSets, SET_KIND_LABELS, SET_KINDS, workReference, type PlannedSet, type SetKind } from '../lib/setPlan'
import { DEFAULT_PREP, emptyDropRow, hasDrops, parseDrops, parseRow, parseRows, prepRow, previewSet, resizeRows, rowActions, simplePlan, splitPrep, toDropRow, toRow, usesPct, usesPct1rm, usesWorkPct, withDrops, type DropRow, type DropScope, type RowState } from '../lib/setRows'
import { canDrop, describeDrops, dropsOf, dropWeights, MAX_DROPS } from '../lib/dropSet'
import { useForceBlocks, type ForceBlock } from '../lib/forceBlocks'
import { RpeTable } from './RpeTable'
import { Dialog } from './Dialog'
import { reorder } from '../lib/planning'
import { CARDIO_LABELS, cardioTarget, emptyCardioFields, parseDuration, parseMetric, sameCardio, toCardioFields, type CardioFields } from '../lib/cardio'
import { DeleteButton } from './Icon'

/**
 * Contenu d'une séance du programme : bonus, exercices (ordre,
 * supersets, réglages) et ajout d'exercice. Sert à la vue liste et au
 * panneau de la programmation par blocs.
 */
export function WorkoutBody({ workout, maxes, assigned, onChanged, onError }: {
  workout: Workout & { exercises: WorkoutExercise[] }
  maxes: Map<string, ReferenceMax> | undefined
  /** Le programme est attribué à un athlète */
  assigned: boolean
  onChanged: () => unknown
  onError: (message: string | null) => void
}) {
  const exerciseNames = byId(useExercises().data)
  const [editing, setEditing] = useState<{ item: WorkoutExercise | null } | null>(null)
  const list = workout.exercises

  async function check(result: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await result
    onError(error ? error.message : null)
    return !error
  }

  async function toggleSuperset(item: WorkoutExercise) {
    if (await check(supabase.from('workout_exercises').update({ superset_with_previous: !item.superset_with_previous }).eq('id', item.id))) await onChanged()
  }

  // Déplacer un exercice défait les supersets autour de lui (à relier ensuite)
  async function moveExercise(index: number, delta: -1 | 1) {
    const first = Math.min(index, index + delta)
    const touched = [list[first], list[first + 1], list[first + 2]].filter((x): x is WorkoutExercise => Boolean(x?.superset_with_previous))
    if (touched.length && !(await check(supabase.from('workout_exercises').update({ superset_with_previous: false }).in('id', touched.map((x) => x.id))))) return
    onError(await reorder('workout_exercises', list, index, delta))
    await onChanged()
  }

  /**
   * Variante d'un exercice : une copie juste après, enchaînée avec lui (biset, puis triset…),
   * sans prise, qu'on règle aussitôt (par exemple supination serrée après pronation large).
   */
  async function addVariant(index: number) {
    const item = list[index]
    const after = list.slice(index + 1)
    const shifted = await Promise.all(after.map((x) => supabase.from('workout_exercises').update({ position: x.position + 1 }).eq('id', x.id)))
    const failed = shifted.find((r) => r.error)?.error
    if (failed) {
      onError(failed.message)
      return onChanged()
    }
    const { id: _id, ...rest } = item
    const { data, error } = await supabase.from('workout_exercises')
      .insert({ ...rest, position: item.position + 1, superset_with_previous: true, grip: null, grip_width: null })
      .select().single()
    onError(error ? error.message : null)
    await onChanged()
    if (data) setEditing({ item: data as WorkoutExercise })
  }

  // Retirer le premier exercice d'un superset : le suivant devient le début du groupe
  async function deleteExercise(index: number) {
    const item = list[index]
    const next = list[index + 1]
    if (!(await check(supabase.from('workout_exercises').delete().eq('id', item.id)))) return
    if (next?.superset_with_previous && !item.superset_with_previous) {
      await check(supabase.from('workout_exercises').update({ superset_with_previous: false }).eq('id', next.id))
    }
    await onChanged()
  }

  const slots = supersetSlots(list)
  return (
    <>
      <WorkoutBonusField key={`bonus-${workout.id}`} workout={workout} onSaved={onChanged} />
      {list.length === 0 ? <p className="muted small">Aucun exercice.</p> : (
        <ol className="plain-list exercise-plan">
          {list.map((we, ei) => (
            <Fragment key={we.id}>
              {ei > 0 && (
                <li className="superset-link">
                  <button type="button" aria-pressed={we.superset_with_previous}
                    aria-label={`Enchaîner ${exerciseNames.get(list[ei - 1].exercise_id)?.name ?? ''} et ${exerciseNames.get(we.exercise_id)?.name ?? ''}`}
                    onClick={() => toggleSuperset(we)}>
                    {we.superset_with_previous ? `${slots[ei] ? groupKind(slots[ei].size) : 'Enchaîné'} ✓` : '+ Enchaîner'}
                  </button>
                </li>
              )}
              <PlanRow item={we} index={ei} count={list.length} max={maxFor(maxes, we.exercise_id, historyBrand(exerciseNames.get(we.exercise_id), we.machine_brand))} slot={slots[ei]}
                onEdit={() => setEditing({ item: we })}
                onVariant={we.specialty === 'cardio' || we.force_block_id ? undefined : () => addVariant(ei)}
                onMove={(d) => moveExercise(ei, d)}
                onDelete={() => deleteExercise(ei)} />
            </Fragment>
          ))}
        </ol>
      )}
      {list.length > 1 && (
        <p className="hint">« + Enchaîner » relie un exercice au précédent : deux forment un biset, trois un triset. On les fait à la suite sans repos ; le repos du dernier s’applique après chaque tour.</p>
      )}
      {list.length > 0 && (
        <p className="hint">« + Variante » ajoute le même exercice juste après, enchaîné, pour changer de prise (pronation large, puis supination serrée…).</p>
      )}
      <button type="button" onClick={() => setEditing({ item: null })}>+ Ajouter un exercice</button>

      <Dialog open={editing !== null} onClose={() => setEditing(null)}
        title={editing?.item ? 'Modifier l’exercice' : `Ajouter à ${workout.name}`} lightDismiss={false}>
        {editing && (
          <PlanForm workout={workout} item={editing.item} assigned={assigned} maxes={maxes} nextPosition={list.length}
            onDone={async () => { setEditing(null); await onChanged() }} />
        )}
      </Dialog>
    </>
  )
}

/** Renommer une séance du programme, sur place. */
/** Renommer une séance (du programme, ou la séance en cours). */
export function WorkoutNameForm({ workout, onSave, onCancel }: { workout: Pick<Workout, 'id' | 'name'>; onSave: (name: string) => void; onCancel: () => void }) {
  return (
    <form className="rename-form" onSubmit={(e) => {
      e.preventDefault()
      const name = String(new FormData(e.currentTarget).get('name')).trim()
      if (!name) return
      if (name === workout.name) return onCancel()
      onSave(name)
    }}>
      <label className="visually-hidden" htmlFor={`rename-${workout.id}`}>Nouveau nom de la séance</label>
      <input id={`rename-${workout.id}`} name="name" defaultValue={workout.name} required maxLength={80} autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onCancel() } }} />
      <button type="submit" className="primary">Enregistrer</button>
      <button type="button" className="link" onClick={onCancel}>Annuler</button>
    </form>
  )
}

function WorkoutBonusField({ workout, onSaved }: { workout: Workout; onSaved: () => unknown }) {
  return (
    <label className="check-row">
      <input type="checkbox" defaultChecked={workout.is_bonus}
        onChange={async (e) => {
          await supabase.from('workouts').update({ is_bonus: e.target.checked }).eq('id', workout.id)
          onSaved()
        }} />
      Séance bonus : hors du cycle, à faire au plaisir
    </label>
  )
}

function PlanRow({ item, index, count, max, slot, onEdit, onVariant, onMove, onDelete }: {
  item: WorkoutExercise; index: number; count: number; max: ReferenceMax | undefined
  slot: SupersetSlot | null
  onEdit: () => void; onVariant?: () => void; onMove: (d: -1 | 1) => void; onDelete: () => void
}) {
  const exercises = byId(useExercises().data)
  const exercise = exercises.get(item.exercise_id)
  const name = exercise?.name ?? 'Exercice'
  const machineText = [
    exercise?.requires_equipment ? setupLabel(exercise, { position: item.machine_position, brand: item.machine_brand }) : '',
    gripLabel(item),
  ].filter(Boolean).join(' · ')
  const sets = plannedSets(item)
  const cardio = item.specialty === 'cardio'
  // Échauffements et montées en gamme suivis de séries identiques : résumé « 3 × 8 » plus la liste de préparation
  const simple = !cardio && item.set_plan !== null ? simplePlan(sets) : null
  // Cardio : enregistré intervalle par intervalle, résumé « 8 × 500 m » s'ils sont tous pareils
  const varied = cardio ? !uniformCardio(sets) : item.set_plan !== null && simple === null
  const loads = plannedSetLoads(sets, item.specialty, max)
  const first = simple ? simple.work[0] : sets[0]
  const workCount = simple ? simple.work.length : sets.length
  const forceBlocks = useForceBlocks()
  const block = item.force_block_id ? forceBlocks.data?.find((b) => b.id === item.force_block_id) : undefined
  if (block) {
    return (
      <li className={slot ? 'row between wrap plan-row in-superset' : 'row between wrap plan-row'}>
        <span className="item-text">
          <strong>{slot && <span className="superset-tag" title={groupLabel(slot)}>{slotLabel(slot)}</span>}{name}</strong>
          <span className="muted small">
            <span className="specialty-tag force">Bloc Force</span>
            <Link to={`/blocs-force/${block.id}`}>{block.name}</Link> : {block.steps.length} séance{block.steps.length > 1 ? 's' : ''}, {block.loops ? 'boucle' : 's’arrête à la fin'}, repos {block.rest_sec} s
          </span>
          <span className="muted small">Séries de la séance du bloc où en est l’athlète.</span>
        </span>
        <span className="row">
          <button type="button" className="icon-button" aria-label={`Monter ${name}`} disabled={index === 0} onClick={() => onMove(-1)}>↑</button>
          <button type="button" className="icon-button" aria-label={`Descendre ${name}`} disabled={index === count - 1} onClick={() => onMove(1)}>↓</button>
          <button type="button" onClick={onEdit}>Modifier</button>
          <DeleteButton small label={`Retirer ${name}`} onClick={onDelete} />
        </span>
      </li>
    )
  }
  const summary = varied
    ? `${sets.length} ${cardio ? 'intervalles réglés un par un' : 'séries réglées une par une'}`
    : `${workCount > 1 || !cardio ? `${workCount} × ` : ''}${describeSet(first, item.specialty, plannedSetLoad(first, item.specialty, max))}`
  // Drop sets du réglage simple : après la dernière série, ou après chacune
  const simpleDrops = simple?.drops
    ? `${simple.dropScope === 'all' ? 'Après chaque série' : workCount > 1 ? 'Après la dernière série' : 'Après la série'} : ${describeDrops(simple.drops)}, sans repos`
    : null
  return (
    <li className={slot ? 'row between wrap plan-row in-superset' : 'row between wrap plan-row'}>
      <span className="item-text">
        <strong>{slot && <span className="superset-tag" title={groupLabel(slot)}>{slotLabel(slot)}</span>}{name}</strong>
        <span className="muted small">
          <span className={`specialty-tag ${item.specialty}`}>{SPECIALTY_LABELS[item.specialty]}</span>
          {summary}, {!restsAfter(slot) ? 'enchaîner sans repos' : `repos ${item.rest_sec} s${slot ? ` après le ${groupKind(slot.size).toLocaleLowerCase('fr')}` : ''}`}
          {!varied && item.tempo && <span className="tempo-chip" title={describeTempo(item.tempo)}>Tempo {item.tempo}</span>}
        </span>
        {machineText && <span className="muted small machine-line">{machineText}</span>}
        {simpleDrops && <span className="small drop-line"><span className="set-kind">Drop set</span>{simpleDrops}</span>}
        {simple && simple.prep.length > 0 && (
          <ol className="plan-sets small" aria-label={`Échauffement et montée en gamme, ${name}`}>
            {simple.prep.map((set, i) => (
              <li key={i} className={set.kind}>
                <span className="set-kind">{SET_KIND_LABELS[set.kind]}</span>
                {describeSet(set, item.specialty, loads[i])}
              </li>
            ))}
          </ol>
        )}
        {varied && (
          <ol className="plan-sets small">
            {sets.map((set, i) => (
              <li key={i} className={set.kind}>
                {set.kind !== 'normal' && <span className="set-kind">{SET_KIND_LABELS[set.kind]}</span>}
                {describeSet(set, item.specialty, loads[i])}
                {set.tempo && <span className="tempo-chip" title={describeTempo(set.tempo)}>Tempo {set.tempo}</span>}
                {dropsOf(set) && <span className="drop-chip">+ {describeDrops(dropsOf(set)!)}</span>}
              </li>
            ))}
          </ol>
        )}
      </span>
      <span className="row">
        <button type="button" className="icon-button" aria-label={`Monter ${name}`} disabled={index === 0} onClick={() => onMove(-1)}>↑</button>
        <button type="button" className="icon-button" aria-label={`Descendre ${name}`} disabled={index === count - 1} onClick={() => onMove(1)}>↓</button>
        <button type="button" onClick={onEdit}>Modifier</button>
        {onVariant && <button type="button" onClick={onVariant} aria-label={`Ajouter une variante de ${name}, enchaînée`}>+ Variante</button>}
        <DeleteButton small label={`Retirer ${name}`} onClick={onDelete} />
      </span>
    </li>
  )
}

const SPECIALTIES: Specialty[] = ['force', 'bodybuilding', 'cardio']

/** Intervalles cardio tous identiques (même type, mêmes objectifs) */
function uniformCardio(sets: PlannedSet[]): boolean {
  const first = sets[0]
  if (!first) return true
  const t = cardioTarget(first)
  return sets.every((s) => s.kind === first.kind && sameCardio(cardioTarget(s), t))
}

function PlanForm({ workout, item, nextPosition, assigned, maxes, onDone }: {
  workout: Workout; item: WorkoutExercise | null; nextPosition: number
  /** Le programme est attribué à un athlète */
  assigned: boolean
  maxes: Map<string, ReferenceMax> | undefined
  onDone: () => void
}) {
  const exercises = useExercises()
  // Choix = identifiant de l'exercice
  const [choice, setChoice] = useState(item ? (item.force_block_id ? `bloc:${item.force_block_id}` : item.exercise_id) : '')
  // Bloc Force : « bloc:id »
  const forceBlocks = useForceBlocks()
  const block = choice.startsWith('bloc:') ? forceBlocks.data?.find((b) => b.id === choice.slice(5)) : undefined
  const exerciseId = block ? block.exercise_id : choice.startsWith('bloc:') ? '' : choice
  const [specialty, setSpecialty] = useState<Specialty>(item?.specialty ?? 'bodybuilding')
  const savedCardio = item?.specialty === 'cardio'
  const savedSets = item ? plannedSets(item) : []
  // Préparation + séries identiques : réglage simple, avec la liste d'échauffements
  const savedSimple = !savedCardio && item?.set_plan ? simplePlan(savedSets) : null
  const [prep, setPrep] = useState<RowState[]>(() => savedSimple?.prep.map((s) => toRow(s)) ?? [])
  // Drop sets du réglage simple : après la dernière série ou après chacune
  const [drop, setDrop] = useState<DropRow & { scope: DropScope }>(() => ({ ...toDropRow(savedSimple?.drops ?? null), scope: savedSimple?.dropScope ?? 'last' }))
  const [setCount, setSetCount] = useState(String(savedSimple?.work.length ?? item?.target_sets ?? 3))
  const [repMin, setRepMin] = useState(String(item?.rep_min ?? 8))
  const [repMax, setRepMax] = useState(item?.rep_max != null ? String(item.rep_max) : '')
  // Nouvel exercice bodybuilding : RPE 10 par défaut (on cherche à battre sa dernière perf)
  const [rpe, setRpe] = useState(item ? (item.target_rpe != null ? String(Number(item.target_rpe)) : '') : '10')
  const [weightText, setWeightText] = useState(decimalText(item?.target_weight_kg))
  const [tempoText, setTempoText] = useState(item?.tempo ?? '')
  // Objectifs communs des intervalles cardio
  const [cardioFields, setCardioFields] = useState<CardioFields>(() =>
    savedCardio && savedSets[0] ? toCardioFields(cardioTarget(savedSets[0])) : emptyCardioFields())
  const [perSet, setPerSet] = useState(Boolean(item?.set_plan) && !(savedCardio && uniformCardio(savedSets)) && !savedSimple)
  const [rows, setRows] = useState<RowState[]>(() => (perSet ? savedSets.map((s) => toRow(s, savedCardio)) : []))
  // Machine : position et marque par défaut ('' = comme la fiche)
  const [machinePosition, setMachinePosition] = useState<string>(item?.machine_position ?? '')
  const [machineBrand, setMachineBrand] = useState(item?.machine_brand ?? '')
  // Prise : sens et écartement ('' = non précisé)
  const [grip, setGrip] = useState<string>(item?.grip ?? '')
  const [gripWidth, setGripWidth] = useState<string>(item?.grip_width ?? '')
  const [error, setError] = useState<string | null>(null)
  const cardio = specialty === 'cardio'
  const targetRpe = !cardio && rpe ? Number(rpe) : null

  const allExercises = exercises.data ?? []
  const choices = exerciseChoices(allExercises)
  const chosenExercise = allExercises.find((x) => x.id === exerciseId)
  const machine = chosenExercise?.requires_equipment ? chosenExercise : undefined
  // Réglages par défaut, seulement s'ils sont encore proposés par la fiche
  const machineValues = {
    machine_position: machine?.positions?.includes(machinePosition as MachinePosition) ? machinePosition as MachinePosition : null,
    machine_brand: machine?.brands?.includes(machineBrand) ? machineBrand : null,
  }
  // 1RM de référence : estimé sur la marque par défaut de la machine (un 1RM testé vaut pour toutes)
  const max = maxFor(maxes, exerciseId, historyBrand(machine, machineValues.machine_brand))
  const rpeLoad = targetRpe !== null ? plannedRpeLoad({ specialty, target_rpe: targetRpe, rep_min: Number(repMin) }, max) : null
  // Prise : seulement hors cardio
  const gripValues = {
    grip: specialty !== 'cardio' && isGrip(grip) ? grip : null,
    grip_width: specialty !== 'cardio' && isGripWidth(gripWidth) ? gripWidth : null,
  }

  const commonRow = (): RowState => ({ kind: 'normal', repMin, repMax, rpe, weight: weightText, tempo: tempoText, pct: '', pct1rm: '', ...cardioFields })

  const resize = (list: RowState[], count: number) => resizeRows(list, count, commonRow())

  function changeSpecialty(sp: Specialty) {
    setSpecialty(sp)
    // Nouvel exercice : RPE 10 en bodybuilding, rien par défaut ailleurs
    if (!item) setRpe(sp === 'bodybuilding' ? '10' : rpe === '10' ? '' : rpe)
  }

  /** Nouvel exercice du groupe Cardio (rameur, SkiErg…) : spécialité Cardio d'office */
  function pickExercise(value: string) {
    setChoice(value)
    setMachinePosition('')
    setMachineBrand('')
    const picked = allExercises.find((x) => x.id === value)
    if (!item && picked) {
      if (picked.muscle_group === 'cardio' && specialty !== 'cardio') changeSpecialty('cardio')
      else if (picked.muscle_group !== 'cardio' && specialty === 'cardio') changeSpecialty('bodybuilding')
    }
  }

  function togglePerSet(on: boolean) {
    setPerSet(on)
    if (on) {
      // Chaque série reprend les valeurs communes, précédée de l'échauffement et de la montée en gamme
      const kept = cardio ? [] : prep
      const resized = resize(splitPrep(rows).work, Number(setCount))
      // Les drops du réglage simple passent sur la dernière série, ou sur chacune
      const dropValues: DropRow = { drops: drop.drops, dropBy: drop.dropBy, dropUnit: drop.dropUnit, dropReps: drop.dropReps }
      const work = cardio || !hasDrops(drop) ? resized
        : resized.map((r, i) => (drop.scope === 'all' || i === resized.length - 1 ? { ...r, ...dropValues } : r))
      setRows([...kept, ...work])
      setSetCount(String(kept.length + work.length))
      setPrep([])
    } else if (!cardio) {
      // Retour au réglage simple : l'échauffement et la montée en gamme du début restent
      const split = splitPrep(rows)
      setPrep(split.prep)
      if (split.prep.length && split.work.length) setSetCount(String(split.work.length))
      // Drops : ceux de la dernière série, sur toutes si toutes ont les mêmes
      const last = split.work.at(-1)
      const sameAll = split.work.length > 1 && split.work.every((r) => hasDrops(r) && r.drops === last?.drops
        && r.dropBy === last?.dropBy && r.dropUnit === last?.dropUnit && r.dropReps === last?.dropReps)
      setDrop(last && hasDrops(last)
        ? { drops: last.drops!, dropBy: last.dropBy ?? '20', dropUnit: last.dropUnit ?? 'pct', dropReps: last.dropReps ?? '', scope: sameAll ? 'all' : 'last' }
        : { ...emptyDropRow(), scope: 'last' })
    }
  }

  function changeCount(value: string) {
    setSetCount(value)
    if (perSet) setRows((list) => resize(list, Number(value)))
  }

  const patchRow = (index: number, patch: Partial<RowState>) =>
    setRows((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)))

  /** Raccourci de l'éditeur série par série : le nombre de séries suit */
  function changeRows(change: (list: RowState[]) => RowState[]) {
    const next = change(rows)
    setRows(next)
    setSetCount(String(next.length))
  }


  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    if (block) {
      // Bloc Force : les séries viennent de la séance du bloc de l'athlète ; on garde la 1re en résumé
      const firstStep = block.steps[0]?.set_plan ?? []
      const blockValues = {
        workout_id: workout.id, exercise_id: block.exercise_id, specialty: 'force' as const,
        force_block_id: block.id, rest_sec: block.rest_sec,
        ...(firstStep.length ? { ...planSummary(firstStep), set_plan: firstStep } : {}),
        notes: String(f.get('notes')).trim() || null,
        notes_visible: f.get('notes_visible') === 'on',
        ...machineValues,
        ...gripValues,
      }
      const { error } = item
        ? await supabase.from('workout_exercises').update(blockValues).eq('id', item.id)
        : await supabase.from('workout_exercises').insert({ ...blockValues, position: nextPosition })
      if (error) return setError(error.message)
      return onDone()
    }
    let plan: PlannedSet[] | null = null
    let first: PlannedSet
    if (perSet) {
      const parsed = parseRows(rows, cardio)
      if (typeof parsed === 'string') return setError(parsed)
      plan = parsed
      // Les champs communs reprennent la première série de travail (affichages résumés)
      first = plan.find((p) => p.kind !== 'warmup') ?? plan[0]
    } else {
      const parsed = parseRow(commonRow(), 0, cardio)
      if (typeof parsed === 'string') return setError(parsed.replace(/^(Série|Intervalle) 1 : (.)/, (_, _n: string, c: string) => c.toUpperCase()))
      first = parsed
      // Cardio : les objectifs n'existent que dans le plan, on l'enregistre toujours
      const drops = cardio ? null : parseDrops(drop)
      if (typeof drops === 'string') return setError(`Drop sets : ${drops}`)
      if (cardio) plan = Array.from({ length: Number(setCount) }, () => parsed)
      else if (prep.length > 0 || drops) {
        // Échauffement et montée en gamme, puis les séries de travail identiques, avec leurs drops
        if (prep.length + Number(setCount) > 20) return setError('20 séries au plus, échauffement et montée en gamme compris.')
        const warm: PlannedSet[] = []
        for (const [i, r] of prep.entries()) {
          const p = parseRow(r, i, false)
          if (typeof p === 'string') return setError(p.replace(/^Série \d+/, `${SET_KIND_LABELS[r.kind]} ${i + 1}`))
          warm.push(p)
        }
        plan = [...warm, ...withDrops(Array.from({ length: Number(setCount) }, () => parsed), drops, drop.scope)]
      }
    }
    const values = {
      workout_id: workout.id,
      exercise_id: exerciseId,
      specialty,
      target_sets: plan ? plan.length : Number(setCount),
      rep_min: first.rep_min,
      rep_max: first.rep_max,
      target_weight_kg: first.target_weight_kg,
      target_rpe: first.target_rpe,
      set_plan: plan,
      rest_sec: Number(f.get('rest')),
      notes: String(f.get('notes')).trim() || null,
      notes_visible: f.get('notes_visible') === 'on',
      // Tempo commun : celui de la première série de travail (affichages résumés)
      tempo: first.tempo ?? null,
      force_block_id: null,
      ...machineValues,
      ...gripValues,
    }
    const { error } = item
      ? await supabase.from('workout_exercises').update(values).eq('id', item.id)
      : await supabase.from('workout_exercises').insert({ ...values, position: nextPosition })
    if (error) return setError(error.message)
    onDone()
  }

  return (
    <form onSubmit={onSubmit} className="stack">
      <div className="field">
        <label htmlFor="pf-ex">Exercice</label>
        <select id="pf-ex" name="exercise" required value={choice} onChange={(e) => pickExercise(e.target.value)} autoFocus>
          <option value="" disabled>Choisir…</option>
          {(forceBlocks.data?.length ?? 0) > 0 && (
            <optgroup label="Blocs Force">
              {forceBlocks.data!.map((b) => <option key={b.id} value={`bloc:${b.id}`}>{b.name} (bloc Force)</option>)}
            </optgroup>
          )}
          <optgroup label="Sans machine">
            {choices.free.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </optgroup>
          {choices.brands.map((group) => (
            <optgroup key={group.brand} label={group.brand}>
              {group.items.map((exercise) => (
                <option key={exercise.id} value={exercise.id}>{`${exercise.name} · ${setupLabel(exercise)}`}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <span className="hint">
          Exercices sans machine, puis les machines rangées par marque.
        </span>
      </div>
      {machine && <MachineDefaults exercise={machine} position={machinePosition} brand={machineBrand}
        onPosition={setMachinePosition} onBrand={setMachineBrand} />}
      {exerciseId && !cardio && <GripFields grip={grip} width={gripWidth} onGrip={setGrip} onWidth={setGripWidth} />}
      {block ? <BlockChoiceInfo block={block} exerciseName={allExercises.find((x) => x.id === block.exercise_id)?.name ?? ''} /> : (<>
      <fieldset className="segmented">
        <legend>Spécialité</legend>
        {SPECIALTIES.map((sp) => (
          <label key={sp}>
            <input type="radio" name="specialty" value={sp} checked={specialty === sp} onChange={() => changeSpecialty(sp)} />
            {SPECIALTY_LABELS[sp]}
          </label>
        ))}
      </fieldset>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="pf-sets">{cardio ? 'Intervalles' : 'Séries'}</label>
          <input id="pf-sets" name="sets" type="number" min={1} max={20} value={setCount} onChange={(e) => changeCount(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="pf-rest">{cardio ? 'Repos entre intervalles (s)' : 'Repos (s)'}</label>
          <input id="pf-rest" name="rest" type="number" min={0} max={900} step={15} defaultValue={item?.rest_sec ?? 90} required />
        </div>
        {!perSet && !cardio && (
          <div className="field">
            <label htmlFor="pf-min">Répétitions min.</label>
            <input id="pf-min" name="rep_min" type="number" min={1} max={100} value={repMin}
              onChange={(e) => setRepMin(e.target.value)} required />
          </div>
        )}
        {!perSet && !cardio && (
          <div className="field">
            <label htmlFor="pf-max">Répétitions max. (facultatif)</label>
            <input id="pf-max" name="rep_max" type="number" min={1} max={100} value={repMax} onChange={(e) => setRepMax(e.target.value)} />
          </div>
        )}
      </div>
      {!perSet && cardio && <CardioTargetFields value={cardioFields} onChange={setCardioFields} />}
      <label className="check-row">
        <input type="checkbox" checked={perSet} onChange={(e) => togglePerSet(e.target.checked)} />
        {cardio ? 'Régler intervalle par intervalle' : 'Régler série par série'}
      </label>
      {perSet ? (
        <SetPlanEditor rows={rows} cardio={cardio} specialty={specialty} max={max} assigned={assigned}
          onPatch={patchRow} onRows={changeRows} legend={cardio ? 'Intervalles un par un' : undefined} />
      ) : !cardio && (
        <>
          <div className="field">
            <label htmlFor="pf-rpe">RPE cible (facultatif)</label>
            <select id="pf-rpe" name="rpe" value={rpe} onChange={(e) => setRpe(e.target.value)} aria-describedby="pf-rpe-help">
              <option value="">Aucun</option>
              {RPE_VALUES.map((r) => (
                <option key={r} value={String(r)}>RPE {formatRpe(r)} · RIR {formatRpe(rirFor(r))}</option>
              ))}
            </select>
            <span id="pf-rpe-help" className="hint">RIR : répétitions encore possibles en fin de série (RIR = 10 − RPE).</span>
          </div>
          <div className="field">
            <label htmlFor="pf-weight">Charge cible en kg (facultatif)</label>
            <input id="pf-weight" name="weight" type="text" inputMode="decimal" value={weightText}
              onChange={(e) => setWeightText(e.target.value)} aria-describedby="pf-weight-help" />
            <span id="pf-weight-help" className="hint">
              {targetRpe === null || specialty === 'bodybuilding'
                ? 'Vide : on reprend la dernière charge de l’athlète.'
                : 'Vide : charge calculée au RPE à partir du 1RM de l’athlète.'}
            </span>
          </div>
          {targetRpe !== null && specialty !== 'bodybuilding' && !weightText.trim() && (
            <RpeLoadPreview assigned={assigned} max={max} reps={Number(repMin)} rpe={targetRpe} load={rpeLoad} />
          )}
          <PrepEditor rows={prep} onRows={setPrep} specialty={specialty} max={max} work={commonRow()} />
          <fieldset className="prep-plan drop-plan stack">
            <legend>Drop sets (facultatif)</legend>
            <DropFieldsEditor value={drop} onChange={(p) => setDrop((d) => ({ ...d, ...p }))} label="série de travail"
              parentLoad={plannedSetLoad(previewSet(commonRow()), specialty, max)} />
            {hasDrops(drop) && Number(setCount) > 1 && (
              <fieldset className="segmented">
                <legend>Après</legend>
                <label>
                  <input type="radio" name="drop-scope" checked={drop.scope === 'last'} onChange={() => setDrop((d) => ({ ...d, scope: 'last' }))} />
                  La dernière série
                </label>
                <label>
                  <input type="radio" name="drop-scope" checked={drop.scope === 'all'} onChange={() => setDrop((d) => ({ ...d, scope: 'all' }))} />
                  Chaque série
                </label>
              </fieldset>
            )}
            {!hasDrops(drop) && <p className="hint">Séries enchaînées sans repos juste après une série, charge réduite à chaque drop.</p>}
          </fieldset>
        </>
      )}
      {!cardio && (targetRpe !== null || perSet) && (
        <details className="rpe-details">
          <summary>Table RPE, RIR et % du 1RM</summary>
          <RpeTable reps={perSet ? undefined : Number(repMin)} rpe={perSet ? undefined : targetRpe} oneRepMaxKg={max?.kg} />
        </details>
      )}
      {!cardio && !perSet && <TempoField value={tempoText} onChange={setTempoText} />}
      </>)}
      <div className="field">
        <label htmlFor="pf-notes">Consignes (facultatif)</label>
        <input id="pf-notes" name="notes" defaultValue={item?.notes ?? ''} />
      </div>
      <label className="check-row">
        <input type="checkbox" name="notes_visible" defaultChecked={item?.notes_visible ?? true} />
        Afficher les consignes à l’athlète pendant la séance
      </label>
      <p className="hint">Celles de cet exercice programmé et celles de sa fiche dans la bibliothèque.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary">Enregistrer</button>
    </form>
  )
}

/**
 * Position et marque par défaut d'un exercice sur machine, parmi celles de sa fiche.
 * Présélectionnées en séance ; l'athlète peut en changer par le menu Options.
 * Un choix n'est proposé que si la fiche en offre plusieurs.
 */
function MachineDefaults({ exercise, position, brand, onPosition, onBrand }: {
  exercise: Exercise; position: string; brand: string
  onPosition: (value: string) => void; onBrand: (value: string) => void
}) {
  const positions = POSITION_ORDER.filter((p) => exercise.positions?.includes(p))
  const brands = exercise.brands ?? []
  if (positions.length < 2 && brands.length < 2) return null
  return (
    <>
      <div className="grid-2">
        {positions.length > 1 && (
          <div className="field">
            <label htmlFor="pf-position">Position par défaut</label>
            <select id="pf-position" value={positions.includes(position as MachinePosition) ? position : ''} onChange={(e) => onPosition(e.target.value)}>
              <option value="">Comme la fiche</option>
              {positions.map((p) => <option key={p} value={p}>{POSITION_LABELS[p]}</option>)}
            </select>
          </div>
        )}
        {brands.length > 1 && (
          <div className="field">
            <label htmlFor="pf-brand">Marque par défaut</label>
            <select id="pf-brand" value={brands.includes(brand) ? brand : ''} onChange={(e) => onBrand(e.target.value)}>
              <option value="">Comme la fiche</option>
              {brands.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
        )}
      </div>
      <p className="hint">Présélectionnées en séance ; l’athlète peut en changer par le menu Options.</p>
    </>
  )
}

/** Objectifs communs des intervalles cardio : temps, distance, calories, watts (au moins un). */
function CardioTargetFields({ value, onChange }: { value: CardioFields; onChange: (v: CardioFields) => void }) {
  const set = (patch: Partial<CardioFields>) => onChange({ ...value, ...patch })
  const time = parseDuration(value.time)
  return (
    <fieldset className="stack cardio-targets">
      <legend>Objectifs de chaque intervalle</legend>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="pf-time">{CARDIO_LABELS.duration_sec}</label>
          <input id="pf-time" value={value.time} placeholder="1:30 ou 20 min" autoComplete="off" spellCheck={false}
            aria-invalid={time === undefined || undefined} aria-describedby="pf-time-help" onChange={(e) => set({ time: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="pf-distance">{CARDIO_LABELS.distance_m}</label>
          <input id="pf-distance" value={value.distance} inputMode="numeric" placeholder="500"
            aria-invalid={parseMetric('distance_m', value.distance) === undefined || undefined} onChange={(e) => set({ distance: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="pf-calories">{CARDIO_LABELS.calories}</label>
          <input id="pf-calories" value={value.calories} inputMode="numeric" placeholder="20"
            aria-invalid={parseMetric('calories', value.calories) === undefined || undefined} onChange={(e) => set({ calories: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="pf-watts">{CARDIO_LABELS.watts}</label>
          <input id="pf-watts" value={value.watts} inputMode="numeric" placeholder="250"
            aria-invalid={parseMetric('watts', value.watts) === undefined || undefined} onChange={(e) => set({ watts: e.target.value })} />
        </div>
      </div>
      <p id="pf-time-help" className="hint">
        Au moins un objectif, à combiner si besoin : 500 m, 20 cal, 30 s à 300 W, 2000 m en 8:00.
        Temps en min:s (1:30), en secondes (30 s) ou en minutes (20).
      </p>
    </fieldset>
  )
}

/**
 * Échauffement et montée en gamme facultatifs, avant les séries de travail identiques :
 * chaque série avec ses répétitions et une charge en kg ou en % de la charge de travail.
 */
function PrepEditor({ rows, onRows, specialty, max, work }: {
  rows: RowState[]; onRows: (rows: RowState[]) => void
  specialty: Specialty; max: ReferenceMax | undefined
  /** Série de travail commune, pour calculer les charges en % */
  work: RowState
}) {
  const loads = plannedSetLoads([...rows, work].map(previewSet), specialty, max)
  const workLoad = loads[rows.length]
  const patch = (index: number, p: Partial<RowState>) => onRows(rows.map((r, i) => (i === index ? { ...r, ...p } : r)))
  const add = (kind: SetKind) => {
    const last = rows.at(-1)
    // La suivante monte d'un cran : +15 % et 2 répétitions de moins que la précédente
    const pct = last?.work?.trim() ? Math.min(95, (parseDecimal(last.work) ?? 50) + 15) : kind === 'warmup' ? 50 : 70
    const reps = last ? Math.max(1, Number(last.repMin) - 2) : kind === 'warmup' ? 8 : 5
    onRows([...rows, prepRow(kind, reps, pct)])
  }
  return (
    <fieldset className="prep-plan stack">
      <legend>Échauffement et montée en gamme (facultatif)</legend>
      {rows.length === 0 ? (
        <p className="hint">Séries avant les séries de travail, avec une charge en kg ou en % de la charge de travail.</p>
      ) : (
        <ol className="plain-list set-plan-list">
          {rows.map((r, i) => {
            const n = i + 1
            const label = `${SET_KIND_LABELS[r.kind].toLowerCase()} ${n}`
            const byPct = usesWorkPct(r)
            return (
              <li key={i} className={`set-plan-row ${r.kind}`}>
                <div className="set-plan-head">
                  <span className="set-plan-num" aria-hidden="true">{n}</span>
                  <select aria-label={`Type, préparation ${n}`} value={r.kind} onChange={(e) => patch(i, { kind: e.target.value as SetKind })}>
                    <option value="warmup">{SET_KIND_LABELS.warmup}</option>
                    <option value="ramp">{SET_KIND_LABELS.ramp}</option>
                  </select>
                  {byPct && loads[i] !== null && <span className="set-plan-load" aria-label={`Charge calculée, ${label}`}>≈ {formatKg(loads[i]!)}</span>}
                  <DeleteButton small label={`Retirer ${label}`} onClick={() => onRows(rows.filter((_, j) => j !== i))} />
                </div>
                <div className="set-plan-fields">
                  <label>
                    <span>Reps</span>
                    <input type="number" min={1} max={100} required value={r.repMin} aria-label={`Répétitions, ${label}`}
                      onChange={(e) => patch(i, { repMin: e.target.value })} />
                  </label>
                  <label>
                    <span>% travail</span>
                    <input type="text" inputMode="decimal" value={r.work ?? ''} placeholder={r.weight.trim() ? undefined : '60'} aria-label={`% de la charge de travail, ${label}`}
                      aria-invalid={(byPct && !isValidWorkPct(parseDecimal(r.work!))) || undefined}
                      onChange={(e) => patch(i, { work: e.target.value })} />
                  </label>
                  <label>
                    <span>kg</span>
                    <input type="text" inputMode="decimal" value={byPct ? '' : r.weight} aria-label={`Charge, ${label}`}
                      disabled={byPct} placeholder={byPct ? 'auto' : undefined}
                      onChange={(e) => patch(i, { weight: e.target.value })} />
                  </label>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      <div className="row wrap">
        <button type="button" onClick={() => add('warmup')} disabled={rows.length >= 10}>+ Échauffement</button>
        <button type="button" onClick={() => add('ramp')} disabled={rows.length >= 10}>+ Montée en gamme</button>
        {rows.length === 0 && (
          <button type="button" onClick={() => onRows(DEFAULT_PREP.map((p) => prepRow(p.kind, p.reps, p.pct)))}>
            Montée type ({DEFAULT_PREP.map((p) => `${p.pct} %`).join(', ')})
          </button>
        )}
      </div>
      {rows.length > 0 && (
        <p className="hint">
          % travail : part de la charge des séries de travail
          {workLoad !== null ? ` (${formatKg(workLoad)} ici)` : ''}, arrondie à 2,5 kg. En séance, elle suit la charge réelle de la 1re série de travail.
          {workLoad === null && (specialty === 'bodybuilding'
            ? ' Sans charge cible, elle part de la dernière charge de l’athlète.'
            : ' Sans charge cible ni 1RM, elle part de la dernière charge de l’athlète.')}
        </p>
      )}
    </fieldset>
  )
}

/** Tempo facultatif de l'exercice, avec sa lecture en clair. */
function TempoField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const parsed = parseTempo(value)
  return (
    <div className="field">
      <label htmlFor="pf-tempo">Tempo (facultatif)</label>
      <input id="pf-tempo" name="tempo" value={value} placeholder="3-1-X-0" autoCapitalize="characters" autoComplete="off"
        spellCheck={false} onChange={(e) => onChange(e.target.value)} aria-describedby="pf-tempo-help" />
      <span id="pf-tempo-help" className="hint">
        {parsed
          ? describeTempo(parsed).replace(/^./, (c) => c.toUpperCase()) + '.'
          : 'Descente, pause en bas, montée, pause en haut, en secondes. X = montée explosive. Vide : tempo libre.'}
      </span>
    </div>
  )
}

/** Types d'intervalle proposés en cardio */
const CARDIO_KINDS: SetKind[] = ['normal', 'warmup']

/** Éditeur série par série (programme et bloc Force) */
export function SetPlanEditor({ rows, cardio, specialty, max, assigned, onPatch, onRows, legend = 'Séries une par une' }: {
  rows: RowState[]; cardio: boolean; specialty: Specialty; max: ReferenceMax | undefined; assigned: boolean
  onPatch: (index: number, patch: Partial<RowState>) => void
  /** Applique un raccourci à toutes les séries */
  onRows: (change: (rows: RowState[]) => RowState[]) => void
  legend?: string
}) {
  const usesRpe = rows.some((r) => (r.rpe || usesPct1rm(r)) && !r.weight.trim())
  // % du 1RM : proposé en Force, ou dès qu'une série en a un
  const showPct1rm = specialty === 'force' || rows.some((r) => r.pct1rm.trim())
  const preview = rows.map(previewSet)
  const loads = cardio ? [] : plannedSetLoads(preview, specialty, max)
  const kinds = rows.map((r) => r.kind)
  return (
    <fieldset className="set-plan stack">
      <legend>{legend}</legend>
      {!cardio && (
        <div className="row wrap">
          <button type="button" onClick={() => onRows(rowActions.ramp)}>Montée en RPE (+0,5)</button>
          <button type="button" onClick={() => onRows(rowActions.topAndBackoff)}>Top set + back-off</button>
          <button type="button" onClick={() => onRows(rowActions.sameTempo)} disabled={!rows[0]?.tempo.trim()}>Tempo de la série 1 partout</button>
          {!rows.some((r) => isPrepKind(r.kind)) && (
            <button type="button" onClick={() => onRows(rowActions.addPrep)} disabled={rows.length > 17}>+ Échauffement et montée en gamme</button>
          )}
          <button type="button" onClick={() => onRows(rowActions.dropLast)}
            disabled={!rows.some((r) => canDrop(r.kind)) || hasDrops(rows.findLast((r) => canDrop(r.kind)) ?? {})}>+ Drop set sur la dernière série</button>
        </div>
      )}
      <ol className="plain-list set-plan-list">
        {rows.map((r, i) => {
          const n = i + 1
          const load = cardio ? null : loads[i]
          const pct = usesPct(r)
          const byWork = usesWorkPct(r)
          const auto = pct || byWork || usesPct1rm(r)
          const ref = r.kind === 'backoff' ? backoffReference(kinds, i) : null
          const refName = ref === null ? '' : kinds[ref] === 'top' ? `top set (série ${ref + 1})` : `série ${ref + 1}`
          const workRef = isPrepKind(r.kind) ? workReference(kinds, i) : null
          return (
            <li key={i} className={`set-plan-row ${r.kind}`}>
              <div className="set-plan-head">
                <span className="set-plan-num" aria-hidden="true">{n}</span>
                <select aria-label={`Type, ${cardio ? 'intervalle' : 'série'} ${n}`} value={r.kind} onChange={(e) => onPatch(i, { kind: e.target.value as SetKind })}>
                  {(cardio ? CARDIO_KINDS : SET_KINDS).map((k) => <option key={k} value={k}>{cardio && k === 'normal' ? 'Intervalle' : SET_KIND_LABELS[k]}</option>)}
                </select>
                {load !== null && (auto || !r.weight.trim()) && <span className="set-plan-load" aria-label={`Charge calculée, série ${n}`}>≈ {formatKg(load)}</span>}
              </div>
              <div className="set-plan-fields">
                {cardio && (
                  <>
                    <label>
                      <span>Temps</span>
                      <input value={r.time} placeholder="1:30" autoComplete="off" spellCheck={false} aria-label={`Temps, intervalle ${n}`}
                        aria-invalid={parseDuration(r.time) === undefined || undefined} onChange={(e) => onPatch(i, { time: e.target.value })} />
                    </label>
                    <label>
                      <span>m</span>
                      <input value={r.distance} inputMode="numeric" aria-label={`Distance en mètres, intervalle ${n}`}
                        aria-invalid={parseMetric('distance_m', r.distance) === undefined || undefined} onChange={(e) => onPatch(i, { distance: e.target.value })} />
                    </label>
                    <label>
                      <span>cal</span>
                      <input value={r.calories} inputMode="numeric" aria-label={`Calories, intervalle ${n}`}
                        aria-invalid={parseMetric('calories', r.calories) === undefined || undefined} onChange={(e) => onPatch(i, { calories: e.target.value })} />
                    </label>
                    <label>
                      <span>W</span>
                      <input value={r.watts} inputMode="numeric" aria-label={`Watts, intervalle ${n}`}
                        aria-invalid={parseMetric('watts', r.watts) === undefined || undefined} onChange={(e) => onPatch(i, { watts: e.target.value })} />
                    </label>
                  </>
                )}
                {!cardio && (
                  <>
                    <label>
                      <span>Reps</span>
                      <input type="number" min={1} max={100} required value={r.repMin} aria-label={`Répétitions min., série ${n}`}
                        onChange={(e) => onPatch(i, { repMin: e.target.value })} />
                    </label>
                    <label>
                      <span>Max</span>
                      <input type="number" min={1} max={100} value={r.repMax} aria-label={`Répétitions max., série ${n}`}
                        onChange={(e) => onPatch(i, { repMax: e.target.value })} />
                    </label>
                    <label>
                      <span>RPE</span>
                      <select value={r.rpe} aria-label={`RPE cible, série ${n}`} onChange={(e) => onPatch(i, { rpe: e.target.value })}>
                        <option value="">–</option>
                        {RPE_VALUES.map((v) => <option key={v} value={String(v)}>{formatRpe(v)}</option>)}
                      </select>
                    </label>
                    {isPrepKind(r.kind) && (
                      <label>
                        <span>% trav.</span>
                        <input type="text" inputMode="decimal" value={r.work ?? ''} placeholder="60"
                          aria-label={`% de la charge de travail (facultatif), série ${n}`}
                          aria-invalid={(byWork && !isValidWorkPct(parseDecimal(r.work!))) || undefined}
                          onChange={(e) => onPatch(i, { work: e.target.value })} />
                      </label>
                    )}
                    {showPct1rm && !pct && !byWork && (
                      <label>
                        <span>% 1RM</span>
                        <input type="text" inputMode="decimal" value={r.pct1rm} placeholder="80" aria-label={`% du 1RM (facultatif), série ${n}`}
                          aria-invalid={(usesPct1rm(r) && !isValidPct1rm(parseDecimal(r.pct1rm))) || undefined}
                          onChange={(e) => onPatch(i, { pct1rm: e.target.value })} />
                      </label>
                    )}
                    <label>
                      <span>kg</span>
                      <input type="text" inputMode="decimal" value={auto ? '' : r.weight} aria-label={`Charge, série ${n}`}
                        disabled={auto} placeholder={auto ? 'auto' : undefined}
                        onChange={(e) => onPatch(i, { weight: e.target.value })} />
                    </label>
                    {byWork && (
                      <span className="set-plan-pct-text">
                        {workRef === null
                          ? 'Aucune série de travail après celle-ci : ajoute-en une pour régler la charge en %.'
                          : `${r.work!.trim()} % de la charge de la série ${workRef + 1}, recalculée en séance avec sa charge réelle.`}
                      </span>
                    )}
                    {r.kind === 'backoff' && (
                      <label className="set-plan-pct">
                        <span>−&nbsp;%</span>
                        <input type="text" inputMode="decimal" value={r.pct} placeholder="10"
                          aria-label={`Réduction en % par rapport à la top set (facultatif), série ${n}`}
                          aria-invalid={(pct && !isValidBackoffPct(parseDecimal(r.pct))) || undefined}
                          onChange={(e) => onPatch(i, { pct: e.target.value })} />
                        <span className="set-plan-pct-text">
                          {ref === null
                            ? 'Aucune top set avant cette série : ajoute-en une pour régler la réduction en %.'
                            : pct
                              ? `Charge de la ${refName} − ${r.pct.trim()} %, recalculée en séance avec sa charge réelle.`
                              : `Facultatif : % de charge en moins par rapport à la ${refName}.`}
                        </span>
                      </label>
                    )}
                    <label className="set-plan-tempo">
                      <span>Tempo</span>
                      <input value={r.tempo} placeholder="3-1-X-0" aria-label={`Tempo (facultatif), série ${n}`}
                        autoCapitalize="characters" autoComplete="off" spellCheck={false}
                        aria-invalid={parseTempo(r.tempo) === undefined || undefined}
                        onChange={(e) => onPatch(i, { tempo: e.target.value })} />
                      {parseTempo(r.tempo) && <span className="set-plan-tempo-text">{describeTempo(parseTempo(r.tempo)!)}</span>}
                    </label>
                  </>
                )}
              </div>
              {!cardio && canDrop(r.kind) && (
                <DropFieldsEditor value={r} onChange={(p) => onPatch(i, p)} label={`série ${n}`} parentLoad={load} />
              )}
            </li>
          )
        })}
      </ol>
      {cardio && (
        <p className="hint">Au moins un objectif par intervalle : temps (1:30, 30 s, 20 min), distance en mètres, calories ou watts.</p>
      )}
      {!cardio && (
        <p className="hint">
          {specialty === 'bodybuilding'
            ? 'kg vide : la dernière charge de l’athlète.'
            : `kg vide : charge calculée${showPct1rm ? ' en % du 1RM ou' : ''} au RPE depuis le 1RM, sinon la dernière charge de l’athlète.`}
          {rows.some((r) => r.kind === 'backoff') && ' Back-off : « − % » retire ce pourcentage à la charge de la top set qui le précède.'}
          {rows.some((r) => isPrepKind(r.kind)) && ' Échauffement et montée en gamme : « % trav. » prend ce pourcentage de la charge de la série de travail qui les suit.'}
          {rows.some((r) => hasDrops(r)) && ' Drops : enchaînés sans repos après la série, chacun plus léger que le précédent ; en séance, ils suivent la charge réelle de la série.'}
          {' '}Tempo (facultatif) : descente, pause en bas, montée, pause en haut, en secondes, X = explosif.
          {usesRpe && !assigned && ' Programme non attribué : le calcul se fera avec le 1RM de l’athlète au démarrage.'}
          {usesRpe && assigned && !max && ' Aucun 1RM connu pour cet exercice.'}
        </p>
      )}
    </fieldset>
  )
}

function RpeLoadPreview({ assigned, max, reps, rpe, load }: {
  assigned: boolean; max: ReferenceMax | undefined; reps: number; rpe: number
  load: ReturnType<typeof plannedRpeLoad>
}) {
  let text: string
  if (!assigned) text = 'Programme non attribué : la charge sera calculée avec le 1RM de l’athlète au démarrage de la séance.'
  else if (!max) text = 'Aucun 1RM connu pour cet exercice : l’athlète reprendra sa dernière charge. Renseigne un 1RM dans son profil.'
  else if (!load) text = `La table couvre 1 à 12 répétitions : pas de calcul pour ${reps} répétitions.`
  else text = ''
  return (
    <div className="rpe-load" role="status">
      {load && max ? (
        <>
          <span className="rpe-load-kg">{formatKg(load.kg)}</span>
          <span className="small">
            {reps} rép. à RPE {formatRpe(rpe)} = {formatNumber(load.percent)} % du 1RM ({formatKg(max.kg)}, {max.source === 'test' ? 'testé' : 'estimé'} le {formatShortDate(max.date)}), arrondi à 2,5 kg
          </span>
        </>
      ) : <span className="small">{text}</span>}
    </div>
  )
}

/** Bloc Force choisi dans une séance : ce que l'athlète fera. */
function BlockChoiceInfo({ block, exerciseName }: { block: ForceBlock; exerciseName: string }) {
  return (
    <div className="card stack block-choice" role="note">
      <p className="small">
        <strong>{exerciseName}</strong> suit le bloc Force <Link to={`/blocs-force/${block.id}`}>{block.name}</Link> :
        {' '}{block.steps.length} séance{block.steps.length > 1 ? 's' : ''}, {block.loops ? 'puis retour à la séance 1' : 'puis la dernière se répète'}, repos {block.rest_sec} s.
      </p>
      <p className="hint">
        L’athlète fait la séance du bloc où il en est (la 1re la première fois), avec ses séries et ses charges calculées sur son 1RM.
        Il passe à la suivante à chaque fois qu’il fait l’exercice.
      </p>
    </div>
  )
}

/**
 * Prise facultative d'un exercice programmé : sens des mains et écartement.
 * Chaque prise a son propre historique (dernière performance, stats).
 */
function GripFields({ grip, width, onGrip, onWidth }: {
  grip: string; width: string
  onGrip: (value: string) => void; onWidth: (value: string) => void
}) {
  return (
    <div className="grid-2">
      <div className="field">
        <label htmlFor="pf-grip">Prise (facultatif)</label>
        <select id="pf-grip" value={grip} onChange={(e) => onGrip(e.target.value)} aria-describedby="pf-grip-help">
          <option value="">Non précisée</option>
          {GRIPS.map((g) => <option key={g} value={g}>{GRIP_LABELS[g]}</option>)}
        </select>
        <span id="pf-grip-help" className="hint">{isGrip(grip) ? GRIP_HINTS[grip] : 'Chaque prise a son propre historique.'}</span>
      </div>
      <div className="field">
        <label htmlFor="pf-grip-width">Écartement (facultatif)</label>
        <select id="pf-grip-width" value={width} onChange={(e) => onWidth(e.target.value)}>
          <option value="">Non précisé</option>
          {GRIP_WIDTHS.map((w) => <option key={w} value={w}>{GRIP_WIDTH_LABELS[w]}</option>)}
        </select>
      </div>
    </div>
  )
}

/**
 * Drop sets après une série : nombre, baisse de charge à chaque drop (en % ou en kg)
 * et répétitions (vide : jusqu'à l'échec). Aperçu des charges si celle de la série est connue.
 */
function DropFieldsEditor({ value, onChange, label, parentLoad }: {
  value: Partial<DropRow>; onChange: (patch: Partial<DropRow>) => void
  /** « série 3 », pour les noms des champs */
  label: string
  /** Charge de la série (calculée ou fixée), pour l'aperçu ; null : inconnue */
  parentLoad: number | null
}) {
  const on = hasDrops(value)
  const parsed = on ? parseDrops(value) : null
  const plan = parsed !== null && typeof parsed !== 'string' ? parsed : null
  const unit = value.dropUnit ?? 'pct'
  const weights = plan && parentLoad !== null ? dropWeights(parentLoad, plan) : []
  return (
    <div className={on ? 'drop-fields on' : 'drop-fields'}>
      <label>
        <span>Drops</span>
        <select aria-label={`Nombre de drops, ${label}`} value={on ? value.drops : '0'}
          onChange={(e) => onChange(e.target.value === '0'
            ? { drops: '' }
            : { drops: e.target.value, dropBy: value.dropBy?.trim() ? value.dropBy : '20', dropUnit: unit })}>
          <option value="0">Aucun</option>
          {Array.from({ length: MAX_DROPS }, (_, k) => k + 1).map((k) => <option key={k} value={String(k)}>{k}</option>)}
        </select>
      </label>
      {on && (
        <>
          <label>
            <span>Baisse</span>
            <input type="text" inputMode="decimal" value={value.dropBy ?? ''} placeholder={unit === 'pct' ? '20' : '10'}
              aria-label={`Baisse de charge à chaque drop, ${unit === 'pct' ? 'en %' : 'en kg'}, ${label}`}
              aria-invalid={typeof parsed === 'string' && parsed.startsWith('baisse') || undefined}
              onChange={(e) => onChange({ dropBy: e.target.value })} />
          </label>
          <label>
            <span>En</span>
            <select aria-label={`Unité de la baisse, ${label}`} value={unit}
              onChange={(e) => onChange({ dropUnit: e.target.value as DropRow['dropUnit'] })}>
              <option value="pct">%</option>
              <option value="kg">kg</option>
            </select>
          </label>
          <label>
            <span>Reps</span>
            <input type="number" min={1} max={100} value={value.dropReps ?? ''} placeholder="échec"
              aria-label={`Répétitions de chaque drop (vide : jusqu’à l’échec), ${label}`}
              onChange={(e) => onChange({ dropReps: e.target.value })} />
          </label>
          <span className="drop-fields-text">
            {typeof parsed === 'string'
              ? parsed.replace(/^./, (c) => c.toUpperCase())
              : plan && (weights.length > 0
                ? `Sans repos : ${formatKg(parentLoad!)} puis ${weights.map((w) => formatKg(w)).join(', ')}${plan.reps === null ? ', jusqu’à l’échec' : `, ${plan.reps} reps chacun`}.`
                : `${describeDrops(plan).replace(/^./, (c) => c.toUpperCase())}, sans repos ; charges calculées en séance depuis celle de la série.`)}
          </span>
        </>
      )}
    </div>
  )
}
