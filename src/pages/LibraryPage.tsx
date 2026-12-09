import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useExercises } from '../lib/queries'
import { exerciseMuscles, groupByMuscle, matchesExercise, musclesLabel, setupLabel } from '../lib/machines'
import {
  MATERIAL_LABELS, MUSCLE_LABELS, MUSCLE_ZONES, POSITION_LABELS,
  type Exercise, type MachinePosition, type Material, type MuscleGroup,
} from '../lib/types'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'
import { DeleteButton } from '../components/Icon'

function friendlyError(message: string) {
  if (message.includes('violates foreign key')) return 'Impossible : cet exercice est utilisé dans des séances, des programmes, des 1RM ou des objectifs.'
  if (message.includes('duplicate key')) return 'Un exercice porte déjà ce nom.'
  return message
}

/** Marques courantes proposées à la saisie, en plus de celles déjà utilisées. */
const COMMON_BRANDS = ['Technogym', 'Matrix', 'Hammer Strength', 'Life Fitness', 'Gym80', 'Panatta', 'Precor', 'Cybex', 'Nautilus', 'Concept2', 'Eleiko']

type SetupFilter = '' | 'machine' | 'libre'

/** Les exercices de la bibliothèque : chacun dit s'il se fait sur machine (marques, positions) ou avec quel matériel. */
export default function LibraryPage() {
  const exercises = useExercises()
  const [editing, setEditing] = useState<Exercise | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Exercise | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [filter, setFilter] = useState('')
  const [muscle, setMuscle] = useState<MuscleGroup | ''>('')
  const [setup, setSetup] = useState<SetupFilter>('')
  const [byMuscle, setByMuscle] = useState(false)
  const queryClient = useQueryClient()

  const q = filter.trim().toLocaleLowerCase('fr')
  const all = exercises.data ?? []
  const fitsSetup = (e: Exercise) => !setup || (setup === 'machine') === e.requires_equipment
  // Le filtre par muscle retient aussi les exercices qui le sollicitent en secondaire
  const list = all.filter((e) => matchesExercise(e, q) && (!muscle || exerciseMuscles(e).includes(muscle)) && fitsSetup(e))
  // On ne propose que les muscles qui ont au moins un exercice
  const present = new Set(all.flatMap(exerciseMuscles))
  const zones = MUSCLE_ZONES.map((z) => ({ ...z, muscles: z.muscles.filter((m) => present.has(m)) })).filter((z) => z.muscles.length > 0)

  async function remove(ex: Exercise) {
    setDeleting(null)
    const { error } = await supabase.from('exercises').delete().eq('id', ex.id)
    if (error) return setError(friendlyError(error.message))
    setError(null)
    await queryClient.invalidateQueries()
  }

  function card(ex: Exercise) {
    return (
      <li key={ex.id} className="card row between wrap">
        <span className="item-text">
          <strong>{ex.name}</strong>
          <span className="muted small">{musclesLabel(ex)}</span>
          <span className="exercise-setup small">
            <span className={ex.requires_equipment ? 'setup-tag is-machine' : 'setup-tag'}>{ex.requires_equipment ? 'Machine' : 'Sans machine'}</span>
            <span>{ex.requires_equipment ? setupLabel(ex) : ex.material ? MATERIAL_LABELS[ex.material] : 'Matériel non précisé'}</span>
          </span>
        </span>
        <span className="row">
          <button type="button" onClick={() => setEditing(ex)} aria-label={`Modifier l’exercice ${ex.name}`}>Modifier</button>
          <DeleteButton small label={`Supprimer l’exercice ${ex.name}`} onClick={() => setDeleting(ex)} />
        </span>
      </li>
    )
  }

  return (
    <div className="stack-lg library">
      <div className="row wrap between">
        <h1>Exercices</h1>
        <button type="button" className="primary" onClick={() => setEditing('new')}>+ Nouvel exercice</button>
      </div>
      <search>
        <label htmlFor="lib-search" className="visually-hidden">Rechercher un exercice</label>
        <input id="lib-search" type="search" placeholder="Rechercher un exercice, un muscle ou une marque…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </search>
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
          <div className="field">
            <label htmlFor="lib-setup">Machine</label>
            <select id="lib-setup" value={setup} onChange={(e) => setSetup(e.target.value as SetupFilter)}>
              <option value="">Tous les exercices</option>
              <option value="machine">Sur machine</option>
              <option value="libre">Sans machine</option>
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
                <h3 className="muscle-subheading">En muscle annexe</h3>
                <ul className="plain-list stack" aria-label={`${MUSCLE_LABELS[g.muscle]} en muscle annexe`}>{g.also.map(card)}</ul>
              </>
            )}
          </section>
        ))
      ) : (
        <ul className="plain-list stack" aria-label="Exercices">{list.map(card)}</ul>
      )}
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nouvel exercice' : 'Modifier l’exercice'} lightDismiss={false}>
        {editing !== null && (
          <ExerciseForm key={editing === 'new' ? 'new' : editing.id} exercise={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)} onDelete={editing === 'new' ? undefined : () => { setDeleting(editing); setEditing(null) }} />
        )}
      </Dialog>
      <ConfirmDialog open={deleting !== null} title="Supprimer l’exercice ?" message={`« ${deleting?.name} » sera retiré de la bibliothèque.`}
        confirmLabel="Supprimer" onConfirm={() => deleting && remove(deleting)} onCancel={() => setDeleting(null)} />
    </div>
  )
}

const POSITIONS = Object.keys(POSITION_LABELS) as MachinePosition[]
const MATERIALS = Object.keys(MATERIAL_LABELS) as Material[]

/**
 * Fiche exercice, dans l'ordre :
 * nom → muscle principal → muscles annexes → machine ?
 *   oui : position(s) → marque(s)
 *   non : matériel
 */
function ExerciseForm({ exercise, onDone, onDelete }: { exercise: Exercise | null; onDone: () => void; onDelete?: () => void }) {
  const queryClient = useQueryClient()
  const allExercises = useExercises().data ?? []
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [main, setMain] = useState<MuscleGroup>(exercise?.muscle_group ?? 'pectoraux')
  const [secondary, setSecondary] = useState<MuscleGroup[]>(exercise ? exerciseMuscles(exercise).slice(1) : [])
  // null : pas encore répondu (nouvel exercice)
  const [machine, setMachine] = useState<boolean | null>(exercise ? exercise.requires_equipment : null)
  const [positions, setPositions] = useState<MachinePosition[]>(exercise?.positions ?? [])
  const [brands, setBrands] = useState<string[]>(exercise?.brands ?? [])
  const [brandDraft, setBrandDraft] = useState('')
  const [material, setMaterial] = useState<Material | null>(exercise?.material ?? null)
  const others = secondary.filter((m) => m !== main)
  const sameBrand = (a: string, b: string) => a.trim().toLocaleLowerCase('fr') === b.trim().toLocaleLowerCase('fr')
  const knownBrands = [...new Set([...allExercises.flatMap((e) => e.brands ?? []), ...COMMON_BRANDS])]
    .filter((b) => !brands.some((x) => sameBrand(x, b)))
    .sort((a, b) => a.localeCompare(b, 'fr'))

  /** Ajoute la marque saisie (sans doublon). Renvoie la liste à jour. */
  function addBrand(): string[] {
    const name = brandDraft.trim()
    if (!name) return brands
    setBrandDraft('')
    if (brands.some((b) => sameBrand(b, name))) return brands
    const next = [...brands, name]
    setBrands(next)
    return next
  }
  const removeBrand = (name: string) => setBrands(brands.filter((b) => b !== name))

  const toggleMuscle = (m: MuscleGroup) => setSecondary((list) => (list.includes(m) ? list.filter((x) => x !== m) : [...list, m]))
  const togglePosition = (p: MachinePosition) => setPositions((list) => (list.includes(p) ? list.filter((x) => x !== p) : [...list, p]))

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    if (machine === null) return setError('Indique si l’exercice se fait sur une machine.')
    if (machine && positions.length === 0) return setError('Choisis au moins une position sur la machine : assis, debout ou allongé.')
    if (!machine && !material) return setError('Choisis le matériel utilisé.')
    // Une marque encore dans le champ compte aussi
    const finalBrands = machine ? addBrand() : []
    const values = {
      name: String(f.get('name')).trim(),
      muscle_group: main,
      // Dans l'ordre des zones du corps, sans le muscle principal
      secondary_muscles: MUSCLE_ZONES.flatMap((z) => z.muscles).filter((m) => others.includes(m)),
      requires_equipment: machine,
      // Dans l'ordre assis, debout, allongé
      positions: machine ? POSITIONS.filter((p) => positions.includes(p)) : [],
      brands: finalBrands,
      material: machine ? null : material,
      description: String(f.get('description')).trim() || null,
    }
    setPending(true)
    setError(null)
    const result = exercise
      ? await supabase.from('exercises').update(values).eq('id', exercise.id).select().single()
      : await supabase.from('exercises').insert(values).select().single()
    if (result.error) {
      setPending(false)
      return setError(friendlyError(result.error.message))
    }
    await queryClient.invalidateQueries()
    onDone()
  }

  return (
    <form onSubmit={onSubmit} className="stack exercise-form">
      <div className="field">
        <label htmlFor="ex-name">Nom de l’exercice</label>
        <input id="ex-name" name="name" defaultValue={exercise?.name} required maxLength={80} autoFocus />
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
        <legend>Muscles annexes <span className="muted">(facultatif)</span></legend>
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
                <button key={m} type="button" aria-pressed={others.includes(m)} onClick={() => toggleMuscle(m)}>
                  {MUSCLE_LABELS[m]}
                </button>
              ))}
            </div>
          </div>
        ))}
      </fieldset>

      <fieldset className="segmented">
        <legend>Machine ?</legend>
        <label>
          <input type="radio" name="machine" checked={machine === true} onChange={() => setMachine(true)} />
          Oui
        </label>
        <label>
          <input type="radio" name="machine" checked={machine === false} onChange={() => setMachine(false)} />
          Non
        </label>
      </fieldset>

      {machine === true && (
        <div className="setup-branch stack" role="group" aria-label="Machine">
          <fieldset className="segmented" aria-describedby="ex-positions-hint">
            <legend>Position(s)</legend>
            {POSITIONS.map((p) => (
              <label key={p}>
                <input type="checkbox" name="positions" value={p} checked={positions.includes(p)} onChange={() => togglePosition(p)} />
                {POSITION_LABELS[p]}
              </label>
            ))}
          </fieldset>
          <p className="hint" id="ex-positions-hint">Plusieurs choix possibles, par exemple un leg curl assis et allongé.</p>
          <fieldset className="muscle-picker stack-sm" aria-describedby="ex-brands-hint">
            <legend>Marque(s) <span className="muted">(facultatif)</span></legend>
            <p className="hint" id="ex-brands-hint">Une même machine peut exister en plusieurs marques (ex. adducteurs Matrix et Technogym).</p>
            {brands.length > 0 && (
              <ul className="plain-list brand-chips" aria-label="Marques de la machine">
                {brands.map((b) => (
                  <li key={b}>
                    {b}
                    <DeleteButton small label={`Retirer la marque ${b}`} onClick={() => removeBrand(b)} />
                  </li>
                ))}
              </ul>
            )}
            <div className="row wrap end-items">
              <div className="field grow">
                <label htmlFor="ex-brand">{brands.length ? 'Autre marque' : 'Marque'}</label>
                <input id="ex-brand" list="ex-brands" value={brandDraft} onChange={(e) => setBrandDraft(e.target.value)} maxLength={60}
                  placeholder="Technogym" autoComplete="off"
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addBrand() } }} />
                <datalist id="ex-brands">{knownBrands.map((b) => <option key={b} value={b} />)}</datalist>
              </div>
              <button type="button" onClick={() => addBrand()} disabled={!brandDraft.trim()}>Ajouter la marque</button>
            </div>
          </fieldset>
        </div>
      )}

      {machine === false && (
        <div className="setup-branch stack" role="group" aria-label="Sans machine">
          <fieldset className="segmented">
            <legend>Matériel</legend>
            {MATERIALS.map((m) => (
              <label key={m}>
                <input type="radio" name="material" checked={material === m} onChange={() => setMaterial(m)} />
                {MATERIAL_LABELS[m]}
              </label>
            ))}
          </fieldset>
        </div>
      )}

      <div className="field">
        <label htmlFor="ex-desc">Consignes (facultatif)</label>
        <textarea id="ex-desc" name="description" rows={3} defaultValue={exercise?.description ?? ''} />
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row between wrap">
        <button type="submit" className="primary" disabled={pending}>Enregistrer l’exercice</button>
        {onDelete && <button type="button" className="danger-link" onClick={onDelete}>Supprimer l’exercice</button>}
      </div>
    </form>
  )
}
