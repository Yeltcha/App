import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { byId, useExerciseGyms, useExercises, useGyms } from '../lib/queries'
import { brandIn, setupLabel } from '../lib/machines'
import type { Gym } from '../lib/types'
import { ConfirmDialog, Dialog } from '../components/Dialog'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'
import { DeleteButton } from '../components/Icon'

function friendlyError(message: string) {
  if (message.includes('violates foreign key')) return 'Impossible : cette salle est encore utilisée.'
  return message
}

/** Onglet Salles : ajouter, renommer et supprimer les salles. Les machines s'y rattachent depuis la fiche de chaque exercice. */
export default function GymsPage() {
  const gyms = useGyms()
  const exercises = byId(useExercises().data)
  const links = useExerciseGyms()
  const queryClient = useQueryClient()
  const [error, setError] = useState<unknown>(null)
  const [editing, setEditing] = useState<Gym | null>(null)
  const [deleting, setDeleting] = useState<Gym | null>(null)

  async function addGym(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    const { error } = await supabase.from('gyms')
      .insert({ name: String(f.get('gym_name')).trim(), address: String(f.get('gym_address')).trim() || null })
    if (error) return setError(error.message)
    setError(null)
    form.reset()
    await queryClient.invalidateQueries({ queryKey: ['gyms'] })
  }

  async function remove(gym: Gym) {
    setDeleting(null)
    const { error } = await supabase.from('gyms').delete().eq('id', gym.id)
    if (error) return setError(friendlyError(error.message))
    setError(null)
    await queryClient.invalidateQueries()
  }

  /** Exercices sur machine rattachés à la salle, par ordre alphabétique. */
  const machinesOf = (gymId: string) => (links.data ?? [])
    .filter((l) => l.gym_id === gymId)
    .map((l) => exercises.get(l.exercise_id))
    .filter((e) => e !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))

  return (
    <div className="stack-lg">
      <h1>Salles</h1>
      <p className="hint">
        Ajoute ici les salles où tu t’entraînes. Les machines s’y rattachent depuis la fiche de chaque exercice, dans <Link to="/bibliotheque">Exercices</Link>.
      </p>

      <form onSubmit={addGym} className="card stack-sm" aria-label="Ajouter une salle">
        <h2>Nouvelle salle</h2>
        <div className="row wrap end-items">
          <div className="field grow">
            <label htmlFor="gym-name">Nom de la salle</label>
            <input id="gym-name" name="gym_name" required maxLength={80} placeholder="Fitness Park Centre" />
          </div>
          <div className="field grow">
            <label htmlFor="gym-address">Adresse (facultatif)</label>
            <input id="gym-address" name="gym_address" maxLength={160} />
          </div>
          <button type="submit" className="primary">Ajouter la salle</button>
        </div>
      </form>

      <ErrorMessage error={error} />
      {gyms.isPending && <Loading />}
      {gyms.data?.length === 0 && <Empty>Aucune salle. Ajoute la salle où tu t’entraînes.</Empty>}
      <ul className="plain-list stack" aria-label="Salles">
        {gyms.data?.map((gym) => {
          const machines = machinesOf(gym.id)
          return (
            <li key={gym.id} className="card stack-sm gym-card">
              <div className="row between wrap">
                <span className="item-text">
                  <strong>{gym.name}</strong>
                  {gym.address && <span className="muted small">{gym.address}</span>}
                </span>
                <span className="row">
                  <button type="button" onClick={() => setEditing(gym)} aria-label={`Modifier la salle ${gym.name}`}>Modifier</button>
                  <DeleteButton small label={`Supprimer la salle ${gym.name}`} onClick={() => setDeleting(gym)} />
                </span>
              </div>
              {machines.length === 0 ? (
                <p className="muted small">Aucune machine rattachée.</p>
              ) : (
                <details className="gym-machines">
                  <summary>{machines.length} machine{machines.length > 1 ? 's' : ''}</summary>
                  <ul className="plain-list machine-list" aria-label={`Machines de ${gym.name}`}>
                    {machines.map((e) => (
                      <li key={e.id}><span>{e.name}</span><span className="muted">{setupLabel(e, brandIn(e, links.data ?? [], gym.id))}</span></li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          )
        })}
      </ul>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title="Modifier la salle" lightDismiss={false}>
        {editing && <GymForm key={editing.id} gym={editing} onDone={() => setEditing(null)} />}
      </Dialog>
      <ConfirmDialog open={deleting !== null} title="Supprimer la salle ?"
        message={`« ${deleting?.name} » sera supprimée et retirée des machines qui y étaient rattachées. Les séances passées restent dans l’historique.`}
        confirmLabel="Supprimer" onConfirm={() => deleting && remove(deleting)} onCancel={() => setDeleting(null)} />
    </div>
  )
}

function GymForm({ gym, onDone }: { gym: Gym; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const { error } = await supabase.from('gyms')
      .update({ name: String(f.get('name')).trim(), address: String(f.get('address')).trim() || null }).eq('id', gym.id)
    if (error) return setError(error.message)
    await queryClient.invalidateQueries({ queryKey: ['gyms'] })
    onDone()
  }

  return (
    <form onSubmit={onSubmit} className="stack">
      <div className="field">
        <label htmlFor="gym-edit-name">Nom de la salle</label>
        <input id="gym-edit-name" name="name" defaultValue={gym.name} required maxLength={80} autoFocus />
      </div>
      <div className="field">
        <label htmlFor="gym-edit-address">Adresse (facultatif)</label>
        <input id="gym-edit-address" name="address" defaultValue={gym.address ?? ''} maxLength={160} />
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary">Enregistrer</button>
    </form>
  )
}
