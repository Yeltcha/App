import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { byId, useEquipment, useExerciseEquipment, useExercises, useGymBrands, useGyms } from '../lib/queries'
import {
  exerciseMuscles, groupByMuscle, machineMatchesRule, machinesFor, matchesExercise, musclesLabel, type MachineRule,
} from '../lib/machines'
import {
  EQUIPMENT_LABELS, MUSCLE_LABELS, MUSCLE_ZONES,
  type Equipment, type EquipmentKind, type Exercise, type Gym, type GymBrand, type MuscleGroup,
} from '../lib/types'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'
import { FoldSection } from '../components/FoldSection'
import { DeleteButton, Icon } from '../components/Icon'

function friendlyError(message: string) {
  if (message.includes('violates foreign key')) return 'Impossible : cet élément est utilisé dans des séances ou des programmes.'
  if (message.includes('duplicate key')) return 'Un exercice porte déjà ce nom.'
  return message
}

/** Salles et machines (repliées : leur nom seul), puis les exercices, sur une seule page. */
export default function LibraryPage() {
  return (
    <div className="stack-lg library">
      <h1>Bibliothèque</h1>
      <GymsSection />
      <ExercisesSection />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Exercices
// ---------------------------------------------------------------------------

function ExercisesSection() {
  const exercises = useExercises()
  const equipment = useEquipment()
  const links = useExerciseEquipment()
  const gyms = byId(useGyms().data)
  const [editing, setEditing] = useState<Exercise | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Exercise | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [filter, setFilter] = useState('')
  const [muscle, setMuscle] = useState<MuscleGroup | ''>('')
  const [byMuscle, setByMuscle] = useState(false)
  const queryClient = useQueryClient()

  const q = filter.trim().toLocaleLowerCase('fr')
  const all = exercises.data ?? []
  // Le filtre par muscle retient aussi les exercices qui le sollicitent en secondaire
  const list = all.filter((e) => matchesExercise(e, q) && (!muscle || exerciseMuscles(e).includes(muscle)))
  // On ne propose que les muscles qui ont au moins un exercice
  const present = new Set(all.flatMap(exerciseMuscles))
  const zones = MUSCLE_ZONES.map((z) => ({ ...z, muscles: z.muscles.filter((m) => present.has(m)) })).filter((z) => z.muscles.length > 0)

  async function remove(ex: Exercise) {
    setDeleting(null)
    const { error } = await supabase.from('exercises').delete().eq('id', ex.id)
    if (error) return setError(friendlyError(error.message))
    await queryClient.invalidateQueries()
  }

  function card(ex: Exercise) {
    return (
      <li key={ex.id} className="card row between wrap">
        <span className="item-text">
          <strong>{ex.name}</strong>
          <span className="muted small">{musclesLabel(ex)}{ex.requires_equipment ? ', machine requise' : ''}</span>
          <MachineList machines={machinesFor(ex.id, equipment.data ?? [], links.data ?? [])} gymName={(id) => gyms.get(id)?.name ?? ''} />
        </span>
        <span className="row">
          <button type="button" onClick={() => setEditing(ex)}>Modifier</button>
          <DeleteButton small label={`Supprimer l’exercice ${ex.name}`} onClick={() => setDeleting(ex)} />
        </span>
      </li>
    )
  }

  return (
    <section className="stack" aria-labelledby="lib-exercices">
      <h2 id="lib-exercices">Exercices</h2>
      <div className="row wrap between">
        <search className="grow">
          <label htmlFor="lib-search" className="visually-hidden">Rechercher un exercice</label>
          <input id="lib-search" type="search" placeholder="Rechercher…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </search>
        <button type="button" className="primary" onClick={() => setEditing('new')}>+ Nouvel exercice</button>
      </div>
      {all.length > 0 && (
        <div className="lib-filters">
          <div className="field">
            <label htmlFor="lib-muscle">Muscle</label>
            <select id="lib-muscle" value={muscle} onChange={(e) => setMuscle(e.target.value as MuscleGroup | '')}>
              <option value="">Tous les muscles</option>
              {zones.map((zone) => (
                <optgroup key={zone.label} label={zone.label}>
                  {zone.muscles.map((m) => <option key={m} value={m}>{MUSCLE_LABELS[m]}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="lib-sort">
            <span className="lib-sort-label" id="lib-sort-label">Trier par</span>
            <div className="segmented" role="group" aria-labelledby="lib-sort-label">
              <button type="button" aria-pressed={!byMuscle} onClick={() => setByMuscle(false)}>Nom</button>
              <button type="button" aria-pressed={byMuscle} onClick={() => setByMuscle(true)}>Muscle</button>
            </div>
          </div>
        </div>
      )}
      <ErrorMessage error={error} />
      {exercises.isPending && <Loading />}
      {exercises.data?.length === 0 && <Empty>La bibliothèque est vide. Ajoute ton premier exercice.</Empty>}
      {all.length > 0 && list.length === 0 && <Empty>Aucun exercice ne correspond.</Empty>}
      {byMuscle ? (
        groupByMuscle(list, { withSecondary: true }).filter((g) => !muscle || g.muscle === muscle).map((g) => (
          <section key={g.muscle} className="stack-sm" aria-labelledby={`muscle-${g.muscle}`}>
            <h2 className="muscle-heading" id={`muscle-${g.muscle}`}>
              {MUSCLE_LABELS[g.muscle]} <span className="muted">· {g.exercises.length + g.also.length}</span>
            </h2>
            {g.exercises.length > 0 && <ul className="plain-list stack">{g.exercises.map(card)}</ul>}
            {g.also.length > 0 && (
              <>
                <h3 className="muscle-subheading">En muscle secondaire</h3>
                <ul className="plain-list stack" aria-label={`${MUSCLE_LABELS[g.muscle]} en muscle secondaire`}>{g.also.map(card)}</ul>
              </>
            )}
          </section>
        ))
      ) : (
        <ul className="plain-list stack">{list.map(card)}</ul>
      )}
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nouvel exercice' : 'Modifier l’exercice'} lightDismiss={false}>
        {editing !== null && <ExerciseForm exercise={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      </Dialog>
      <ConfirmDialog open={deleting !== null} title="Supprimer l’exercice ?" message={`« ${deleting?.name} » sera retiré de la bibliothèque.`}
        confirmLabel="Supprimer" onConfirm={() => deleting && remove(deleting)} onCancel={() => setDeleting(null)} />
    </section>
  )
}

/** Machines d'un exercice : nom, marque et salle. */
function MachineList({ machines, gymName }: { machines: Equipment[]; gymName: (id: string) => string }) {
  if (machines.length === 0) return null
  return (
    <ul className="plain-list machine-list" aria-label="Machines associées">
      {machines.map((eq) => (
        <li key={eq.id}>
          <span className="machine-brand">{eq.brand ?? 'Sans marque'}</span>
          <span>{eq.name}</span>
          <span className="muted">{gymName(eq.gym_id)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Colonnes de la fiche absentes tant que la migration n'est pas passée : on enregistre alors sans elles. */
const RULE_COLUMNS = /gym_ids|equipment_brands|equipment_kinds/

function ExerciseForm({ exercise, onDone }: { exercise: Exercise | null; onDone: () => void }) {
  const queryClient = useQueryClient()
  const gyms = useGyms().data ?? []
  const gymBrands = useGymBrands().data ?? []
  const equipment = useEquipment().data ?? []
  const links = useExerciseEquipment().data ?? []
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [main, setMain] = useState<MuscleGroup>(exercise?.muscle_group ?? 'pectoraux')
  const [secondary, setSecondary] = useState<MuscleGroup[]>(exercise ? exerciseMuscles(exercise).slice(1) : [])
  const [requires, setRequires] = useState(exercise?.requires_equipment ?? false)
  const [rule, setRule] = useState<Required<MachineRule>>({
    gym_ids: exercise?.gym_ids ?? [],
    equipment_brands: exercise?.equipment_brands ?? [],
    equipment_kinds: exercise?.equipment_kinds ?? [],
  })
  const linked = new Set(exercise ? links.filter((l) => l.exercise_id === exercise.id).map((l) => l.equipment_id) : [])
  // Machines cochées : null tant qu'on n'y a pas touché (on suit alors les liens enregistrés)
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const checked = picked ?? linked
  const [showMachines, setShowMachines] = useState(false)
  const others = secondary.filter((m) => m !== main)

  // Salles encore existantes ; marques proposées : celles des salles choisies (toutes sans choix)
  const gymIds = rule.gym_ids.filter((id) => gyms.some((g) => g.id === id))
  const inGyms = <T extends { gym_id: string }>(x: T) => gymIds.length === 0 || gymIds.includes(x.gym_id)
  const brandNames = new Map<string, string>()
  for (const b of gymBrands.filter(inGyms)) brandNames.set(b.name.toLocaleLowerCase('fr'), b.name)
  for (const b of rule.equipment_brands) if (!brandNames.has(b.toLocaleLowerCase('fr'))) brandNames.set(b.toLocaleLowerCase('fr'), b)
  const brandList = [...brandNames.values()].sort((a, b) => a.localeCompare(b, 'fr'))
  const hasBrand = (name: string) => rule.equipment_brands.some((b) => b.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'))
  const shownMachines = equipment.filter((eq) => inGyms(eq) || checked.has(eq.id))

  function toggle(m: MuscleGroup) {
    setSecondary((list) => (list.includes(m) ? list.filter((x) => x !== m) : [...list, m]))
  }

  /** Change les salles, marques ou types : les machines qui correspondent se cochent, celles qui ne correspondent plus se décochent. */
  function changeRule(next: Required<MachineRule>) {
    const before = new Set(equipment.filter((eq) => machineMatchesRule(rule, eq)).map((eq) => eq.id))
    const after = equipment.filter((eq) => machineMatchesRule(next, eq)).map((eq) => eq.id)
    const result = new Set([...checked].filter((id) => !before.has(id)))
    for (const id of after) result.add(id)
    setRule(next)
    setPicked(result)
    if (after.length > 0) setRequires(true)
  }
  const flip = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value])

  function toggleMachine(id: string) {
    const next = new Set(checked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const values = {
      name: String(f.get('name')).trim(),
      muscle_group: main,
      // Dans l'ordre des zones du corps, sans le muscle principal
      secondary_muscles: MUSCLE_ZONES.flatMap((z) => z.muscles).filter((m) => others.includes(m)),
      requires_equipment: requires,
      description: String(f.get('description')).trim() || null,
    }
    const attached = { gym_ids: gymIds, equipment_brands: rule.equipment_brands, equipment_kinds: rule.equipment_kinds }
    setPending(true)
    setError(null)
    const save = (row: object) => exercise
      ? supabase.from('exercises').update(row).eq('id', exercise.id).select().single()
      : supabase.from('exercises').insert(row).select().single()
    let result = await save({ ...values, ...attached })
    if (result.error && RULE_COLUMNS.test(result.error.message)) result = await save(values)
    if (result.error) {
      setPending(false)
      return setError(friendlyError(result.error.message))
    }
    const id = (result.data as Exercise).id
    const added = [...checked].filter((m) => !linked.has(m))
    const removed = [...linked].filter((m) => !checked.has(m))
    const results = await Promise.all([
      added.length ? supabase.from('exercise_equipment').insert(added.map((equipment_id) => ({ exercise_id: id, equipment_id }))) : null,
      removed.length ? supabase.from('exercise_equipment').delete().eq('exercise_id', id).in('equipment_id', removed) : null,
    ])
    const failed = results.find((r) => r?.error)
    if (failed?.error) {
      setPending(false)
      return setError(failed.error.message)
    }
    await queryClient.invalidateQueries()
    onDone()
  }

  return (
    <form onSubmit={onSubmit} className="stack">
      <div className="field">
        <label htmlFor="ex-name">Nom de l’exercice</label>
        <input id="ex-name" name="name" defaultValue={exercise?.name} required autoFocus />
      </div>
      <div className="field">
        <label htmlFor="ex-muscle">Muscle principal</label>
        <select id="ex-muscle" name="muscle_group" value={main} onChange={(e) => setMain(e.target.value as MuscleGroup)}>
          {MUSCLE_ZONES.map((zone) => (
            <optgroup key={zone.label} label={zone.label}>
              {zone.muscles.map((m) => <option key={m} value={m}>{MUSCLE_LABELS[m]}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
      <fieldset className="muscle-picker stack-sm" aria-describedby="ex-secondary-hint">
        <legend>Autres muscles sollicités <span className="muted">(facultatif)</span></legend>
        <p className="hint" id="ex-secondary-hint" aria-live="polite">
          {others.length
            ? `En plus du principal : ${others.map((m) => MUSCLE_LABELS[m].toLocaleLowerCase('fr')).join(', ')}.`
            : 'Touche les muscles travaillés en plus du principal.'}
        </p>
        {MUSCLE_ZONES.map((zone) => (
          <div key={zone.label} className="muscle-zone">
            <span className="muscle-zone-label" id={`zone-${zone.label}`}>{zone.label}</span>
            <div className="muscle-chips" role="group" aria-labelledby={`zone-${zone.label}`}>
              {zone.muscles.filter((m) => m !== main).map((m) => (
                <button key={m} type="button" aria-pressed={others.includes(m)} onClick={() => toggle(m)}>
                  {MUSCLE_LABELS[m]}
                </button>
              ))}
            </div>
          </div>
        ))}
      </fieldset>

      <fieldset className="muscle-picker stack-sm" aria-describedby="ex-where-hint">
        <legend>Salles, marques et types de machine <span className="muted">(facultatif)</span></legend>
        <p className="hint" id="ex-where-hint">
          Les machines qui correspondent se cochent seules, et celles ajoutées plus tard s’y relient aussi.
          Sans salle choisie : toutes les salles.
        </p>
        {gyms.length > 0 && (
          <div className="muscle-zone">
            <span className="muscle-zone-label" id="ex-gyms">Salles</span>
            <div className="muscle-chips" role="group" aria-labelledby="ex-gyms">
              {gyms.map((g) => (
                <button key={g.id} type="button" aria-pressed={gymIds.includes(g.id)}
                  onClick={() => changeRule({ ...rule, gym_ids: flip(gymIds, g.id) })}>{g.name}</button>
              ))}
            </div>
          </div>
        )}
        {brandList.length > 0 && (
          <div className="muscle-zone">
            <span className="muscle-zone-label" id="ex-brands">Marques</span>
            <div className="muscle-chips" role="group" aria-labelledby="ex-brands">
              {brandList.map((b) => (
                <button key={b} type="button" aria-pressed={hasBrand(b)}
                  onClick={() => changeRule({
                    ...rule,
                    equipment_brands: hasBrand(b)
                      ? rule.equipment_brands.filter((x) => x.toLocaleLowerCase('fr') !== b.toLocaleLowerCase('fr'))
                      : [...rule.equipment_brands, b],
                  })}>{b}</button>
              ))}
            </div>
          </div>
        )}
        <div className="muscle-zone">
          <span className="muscle-zone-label" id="ex-kinds">Types de machine</span>
          <div className="muscle-chips" role="group" aria-labelledby="ex-kinds">
            {(Object.keys(EQUIPMENT_LABELS) as EquipmentKind[]).map((k) => (
              <button key={k} type="button" aria-pressed={rule.equipment_kinds.includes(k)}
                onClick={() => changeRule({ ...rule, equipment_kinds: flip(rule.equipment_kinds, k) })}>{EQUIPMENT_LABELS[k]}</button>
            ))}
          </div>
        </div>
        {shownMachines.length > 0 && (
          <div className={showMachines ? 'sub-fold open' : 'sub-fold'}>
            <button type="button" className="sub-fold-toggle" aria-expanded={showMachines} aria-controls="ex-machines"
              onClick={() => setShowMachines(!showMachines)}>
              <span className="sub-fold-name">
                Machines <span className="muted small" aria-live="polite">{checked.size === 0 ? 'aucune cochée' : `${checked.size} cochée${checked.size > 1 ? 's' : ''}`}</span>
              </span>
              <span className="fold-section-chevron" aria-hidden="true"><Icon name="chevron" /></span>
            </button>
            <div id="ex-machines" className="sub-fold-body stack-sm" hidden={!showMachines}>
              {showMachines && gyms.filter((g) => shownMachines.some((eq) => eq.gym_id === g.id)).map((g) => (
                <fieldset key={g.id} className="machine-picks">
                  <legend className="machine-brand small">{g.name}</legend>
                  {shownMachines.filter((eq) => eq.gym_id === g.id).map((eq) => (
                    <label key={eq.id} className="check-row">
                      <input type="checkbox" checked={checked.has(eq.id)} onChange={() => toggleMachine(eq.id)} />
                      <span>{eq.name} <span className="muted small">{[eq.brand, EQUIPMENT_LABELS[eq.kind]].filter(Boolean).join(', ')}</span></span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          </div>
        )}
      </fieldset>

      <label className="check-row">
        <input type="checkbox" name="requires_equipment" checked={requires} onChange={(e) => setRequires(e.target.checked)} />
        Se fait sur une machine ou une poulie
      </label>
      <p className="hint">
        Un exercice sur machine n’est proposé dans une séance que si la salle de la séance a une machine qui le permet.
      </p>
      <div className="field">
        <label htmlFor="ex-desc">Consignes (facultatif)</label>
        <textarea id="ex-desc" name="description" rows={3} defaultValue={exercise?.description ?? ''} />
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary" disabled={pending}>Enregistrer l’exercice</button>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Salles et machines
// ---------------------------------------------------------------------------

type Deleting =
  | { kind: 'gym'; item: Gym }
  | { kind: 'brand'; item: GymBrand }
  | { kind: 'equipment'; item: Equipment }

const DELETE_TEXT: Record<Deleting['kind'], { title: string; message: (name: string) => string }> = {
  gym: { title: 'Supprimer la salle ?', message: (n) => `« ${n} », ses marques et toutes ses machines seront supprimées.` },
  brand: { title: 'Supprimer la marque ?', message: (n) => `« ${n} » sera retirée de la salle. Ses machines restent, sans marque.` },
  equipment: { title: 'Supprimer la machine ?', message: (n) => `« ${n} » sera supprimée.` },
}

const DELETE_TABLE = { gym: 'gyms', brand: 'gym_brands', equipment: 'equipment' } as const

function GymsSection() {
  const gyms = useGyms()
  const brands = useGymBrands()
  const equipment = useEquipment()
  const links = useExerciseEquipment()
  const exercises = useExercises()
  const queryClient = useQueryClient()
  const [error, setError] = useState<unknown>(null)
  const [deleting, setDeleting] = useState<Deleting | null>(null)
  const [linking, setLinking] = useState<Equipment | null>(null)
  // Salles repliées par défaut : on ne voit que leur nom ; dans une salle, toutes ses machines dans un seul dépliant
  const [openGyms, setOpenGyms] = useState<ReadonlySet<string>>(new Set())
  const [openMachines, setOpenMachines] = useState<ReadonlySet<string>>(new Set())
  const toggle = (set: (fn: (s: ReadonlySet<string>) => ReadonlySet<string>) => void, id: string, open: boolean) =>
    set((current) => {
      const next = new Set(current)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })
  const exerciseById = byId(exercises.data)

  async function addGym(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    const { data, error } = await supabase.from('gyms')
      .insert({ name: String(f.get('gym_name')).trim(), address: String(f.get('gym_address')).trim() || null }).select().single()
    if (error) return setError(error.message)
    setError(null)
    form.reset()
    // La salle qu'on vient de créer s'ouvre, pour y ajouter ses marques et machines
    toggle(setOpenGyms, (data as Gym).id, true)
    await queryClient.invalidateQueries({ queryKey: ['gyms'] })
  }

  async function addBrand(e: FormEvent<HTMLFormElement>, gymId: string) {
    e.preventDefault()
    const form = e.currentTarget
    const name = String(new FormData(form).get('brand_name')).trim()
    if (!name) return
    const duplicate = `La marque « ${name} » existe déjà dans cette salle.`
    const key = name.toLocaleLowerCase('fr')
    if (brands.data?.some((b) => b.gym_id === gymId && b.name.toLocaleLowerCase('fr') === key)) return setError(duplicate)
    const { error } = await supabase.from('gym_brands').insert({ gym_id: gymId, name })
    if (error) return setError(error.message.includes('duplicate key') ? duplicate : error.message)
    setError(null)
    form.reset()
    await queryClient.invalidateQueries({ queryKey: ['gym_brands'] })
  }

  async function addEquipment(e: FormEvent<HTMLFormElement>, gymId: string) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    const { data, error } = await supabase.from('equipment').insert({
      gym_id: gymId,
      name: String(f.get('eq_name')).trim(),
      brand_id: String(f.get('eq_brand')) || null,
      kind: String(f.get('eq_kind')) as EquipmentKind,
    }).select().single()
    if (error) return setError(error.message)
    const machine = data as Equipment
    // L'exercice choisi, plus ceux dont la fiche vise cette salle, cette marque ou ce type
    const exerciseIds = new Set((exercises.data ?? []).filter((x) => machineMatchesRule(x, machine)).map((x) => x.id))
    const chosen = String(f.get('eq_exercise'))
    if (chosen) exerciseIds.add(chosen)
    if (exerciseIds.size > 0) {
      const { error } = await supabase.from('exercise_equipment')
        .insert([...exerciseIds].map((exercise_id) => ({ exercise_id, equipment_id: machine.id })))
      if (error) return setError(error.message)
    }
    setError(null)
    form.reset()
    await queryClient.invalidateQueries({ queryKey: ['equipment'] })
    await queryClient.invalidateQueries({ queryKey: ['exercise_equipment'] })
    await queryClient.invalidateQueries({ queryKey: ['gym_exercises'] })
  }

  async function confirmDelete() {
    if (!deleting) return
    const target = deleting
    setDeleting(null)
    const { error } = await supabase.from(DELETE_TABLE[target.kind]).delete().eq('id', target.item.id)
    if (error) return setError(friendlyError(error.message))
    setError(null)
    await queryClient.invalidateQueries()
  }

  return (
    <section className="stack" aria-labelledby="lib-salles">
      <h2 id="lib-salles">Salles et machines</h2>
      <p className="hint">Crée une salle, ajoute les marques présentes, puis les machines de chaque marque et les exercices qu’elles permettent.</p>
      <ErrorMessage error={error} />
      {gyms.isPending && <Loading />}
      {gyms.data?.length === 0 && <Empty>Aucune salle. Ajoute la salle où tu t’entraînes.</Empty>}
      {gyms.data?.map((gym) => {
        const gymBrands = (brands.data ?? []).filter((b) => b.gym_id === gym.id)
        const machines = (equipment.data ?? []).filter((eq) => eq.gym_id === gym.id)
        const groups = [
          ...gymBrands.map((b) => ({ key: b.id, label: b.name, items: machines.filter((eq) => eq.brand_id === b.id) })),
          { key: 'none', label: 'Sans marque', items: machines.filter((eq) => !eq.brand_id) },
        ].filter((g) => g.items.length > 0)
        return (
          <FoldSection key={gym.id} id={`gym-${gym.id}`} title={gym.name} level={3}
            open={openGyms.has(gym.id)} onToggle={(open) => toggle(setOpenGyms, gym.id, open)}>
            <div className="row between">
              {gym.address ? <p className="muted small">{gym.address}</p> : <span />}
              <DeleteButton label="Supprimer la salle" onClick={() => setDeleting({ kind: 'gym', item: gym })} />
            </div>

            <section className="stack-sm" aria-label={`Marques de ${gym.name}`}>
              <h4>Marques</h4>
              {gymBrands.length === 0 ? <p className="muted small">Aucune marque pour cette salle.</p> : (
                <ul className="plain-list brand-chips">
                  {gymBrands.map((b) => (
                    <li key={b.id}>
                      {b.name}
                      <DeleteButton small label={`Supprimer la marque ${b.name}`} onClick={() => setDeleting({ kind: 'brand', item: b })} />
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={(e) => addBrand(e, gym.id)} className="row wrap end-items" aria-label={`Ajouter une marque à ${gym.name}`}>
                <div className="field grow">
                  <label htmlFor={`brand-name-${gym.id}`}>Nouvelle marque</label>
                  <input id={`brand-name-${gym.id}`} name="brand_name" required maxLength={60} placeholder="Technogym" />
                </div>
                <button type="submit">Ajouter la marque</button>
              </form>
            </section>

            <section className={openMachines.has(gym.id) ? 'sub-fold open' : 'sub-fold'} aria-labelledby={`machines-${gym.id}-titre`}>
              <h4 className="sub-fold-head">
                <button type="button" id={`machines-${gym.id}-titre`} className="sub-fold-toggle" aria-expanded={openMachines.has(gym.id)}
                  aria-controls={`machines-${gym.id}`} onClick={() => toggle(setOpenMachines, gym.id, !openMachines.has(gym.id))}>
                  <span className="sub-fold-name">
                    Machines <span className="muted small">{machines.length === 0 ? 'aucune' : machines.length}</span>
                  </span>
                  <span className="fold-section-chevron" aria-hidden="true"><Icon name="chevron" /></span>
                </button>
              </h4>
              <div id={`machines-${gym.id}`} className="sub-fold-body stack-sm" hidden={!openMachines.has(gym.id)}>
                {openMachines.has(gym.id) && (<>
                  {groups.length === 0 && <p className="muted small">Aucune machine pour cette salle.</p>}
                  {groups.map((group) => (
                    <div key={group.key} className="stack-sm machine-group">
                      <strong className="machine-brand small">{group.label}</strong>
                      <ul className="plain-list" aria-label={`Machines ${group.label}`}>
                        {group.items.map((eq) => {
                          const linked = (links.data ?? []).filter((l) => l.equipment_id === eq.id)
                            .map((l) => exerciseById.get(l.exercise_id)?.name).filter(Boolean)
                            .sort((a, b) => a!.localeCompare(b!, 'fr'))
                          return (
                            <li key={eq.id} className="row between machine-row">
                              <span className="item-text">
                                <span><strong>{eq.name}</strong> <span className="badge">{EQUIPMENT_LABELS[eq.kind]}</span></span>
                                <span className="muted small">{linked.length ? linked.join(', ') : 'Aucun exercice associé'}</span>
                              </span>
                              <span className="row">
                                <button type="button" onClick={() => setLinking(eq)} aria-label={`Exercices de ${eq.name}`}>Exercices</button>
                                <DeleteButton small label={`Supprimer la machine ${eq.name}`} onClick={() => setDeleting({ kind: 'equipment', item: eq })} />
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ))}
                  <form onSubmit={(e) => addEquipment(e, gym.id)} className="stack-sm add-machine" aria-label={`Ajouter une machine à ${gym.name}`}>
                    <div className="row wrap end-items">
                      <div className="field grow">
                        <label htmlFor={`eq-name-${gym.id}`}>Machine</label>
                        <input id={`eq-name-${gym.id}`} name="eq_name" required placeholder="Pec deck" />
                      </div>
                      <div className="field">
                        <label htmlFor={`eq-brand-${gym.id}`}>Marque</label>
                        <select id={`eq-brand-${gym.id}`} name="eq_brand" defaultValue={gymBrands[0]?.id ?? ''} key={gymBrands.map((b) => b.id).join()}>
                          {gymBrands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                          <option value="">Sans marque</option>
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor={`eq-kind-${gym.id}`}>Type</label>
                        <select id={`eq-kind-${gym.id}`} name="eq_kind" defaultValue="machine">
                          {Object.entries(EQUIPMENT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </div>
                    </div>
                    <div className="row wrap end-items">
                      <div className="field grow">
                        <label htmlFor={`eq-ex-${gym.id}`}>Exercice sur cette machine</label>
                        <select id={`eq-ex-${gym.id}`} name="eq_exercise" defaultValue="">
                          <option value="">Plus tard</option>
                          <ExerciseOptions exercises={exercises.data ?? []} />
                        </select>
                      </div>
                      <button type="submit">Ajouter la machine</button>
                    </div>
                  </form>
                </>)}
              </div>
            </section>
          </FoldSection>
        )
      })}

      <form onSubmit={addGym} className="card stack" aria-labelledby="new-gym">
        <h2 id="new-gym">Nouvelle salle</h2>
        <div className="field">
          <label htmlFor="gym_name">Nom</label>
          <input id="gym_name" name="gym_name" required />
        </div>
        <div className="field">
          <label htmlFor="gym_address">Adresse (facultatif)</label>
          <input id="gym_address" name="gym_address" autoComplete="street-address" />
        </div>
        <button type="submit" className="primary">Ajouter la salle</button>
      </form>

      <Dialog open={linking !== null} onClose={() => setLinking(null)} title={`Exercices sur ${linking?.name ?? ''}`} lightDismiss={false}>
        {linking && <MachineExercisesForm machine={linking} onDone={() => setLinking(null)} />}
      </Dialog>
      <ConfirmDialog open={deleting !== null}
        title={deleting ? DELETE_TEXT[deleting.kind].title : ''}
        message={deleting ? DELETE_TEXT[deleting.kind].message(deleting.item.name) : ''}
        confirmLabel="Supprimer" onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />
    </section>
  )
}

/** Exercices sur machine d'abord, puis les autres. */
function ExerciseOptions({ exercises }: { exercises: Exercise[] }) {
  const onMachine = exercises.filter((x) => x.requires_equipment)
  const others = exercises.filter((x) => !x.requires_equipment)
  return (
    <>
      <optgroup label="Sur machine">{onMachine.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
      <optgroup label="Autres">{others.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
    </>
  )
}

/** Choix des exercices réalisables sur une machine. */
function MachineExercisesForm({ machine, onDone }: { machine: Equipment; onDone: () => void }) {
  const exercises = useExercises()
  const links = useExerciseEquipment()
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const linked = new Set((links.data ?? []).filter((l) => l.equipment_id === machine.id).map((l) => l.exercise_id))
  const list = [...(exercises.data ?? [])].sort((a, b) => Number(b.requires_equipment) - Number(a.requires_equipment))

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const checked = new Set(new FormData(e.currentTarget).getAll('exercise').map(String))
    const added = [...checked].filter((id) => !linked.has(id))
    const removed = [...linked].filter((id) => !checked.has(id))
    setPending(true)
    const results = await Promise.all([
      added.length ? supabase.from('exercise_equipment').insert(added.map((exercise_id) => ({ exercise_id, equipment_id: machine.id }))) : null,
      removed.length ? supabase.from('exercise_equipment').delete().eq('equipment_id', machine.id).in('exercise_id', removed) : null,
    ])
    const failed = results.find((r) => r?.error)
    if (failed?.error) {
      setPending(false)
      return setError(failed.error.message)
    }
    await queryClient.invalidateQueries({ queryKey: ['exercise_equipment'] })
    await queryClient.invalidateQueries({ queryKey: ['gym_exercises'] })
    onDone()
  }

  return (
    <form onSubmit={onSubmit} className="stack">
      <p className="hint">Coche les exercices qui se font sur cette machine{machine.brand ? ` ${machine.brand}` : ''}.</p>
      {exercises.isPending && <Loading />}
      <fieldset className="stack-sm machine-exercises">
        <legend className="visually-hidden">Exercices</legend>
        {list.map((x) => (
          <label key={x.id} className="check-row">
            <input type="checkbox" name="exercise" value={x.id} defaultChecked={linked.has(x.id)} />
            {x.name}
            {x.requires_equipment && <span className="muted small"> · sur machine</span>}
          </label>
        ))}
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary" disabled={pending}>Enregistrer</button>
    </form>
  )
}
