import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../lib/auth'
import { supabase, unwrap } from '../lib/supabase'
import { byId, useProfiles } from '../lib/queries'
import type { Program } from '../lib/types'
import { Dialog } from '../components/Dialog'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'

export default function ProgramsPage() {
  const navigate = useNavigate()
  const { mode, profile: me } = useAuth()
  // Espace athlète (autonome) : uniquement la programmation qu'il s'est créée
  const own = mode === 'athlete'
  const profiles = useProfiles(!own)
  const people = byId(profiles.data)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const programs = useQuery({
    queryKey: ['programs', own],
    queryFn: async () => {
      let q = supabase.from('programs').select('*')
      if (own) q = q.eq('athlete_id', me!.id).eq('created_by', me!.id)
      return unwrap(await q.order('updated_at', { ascending: false })) as Program[]
    },
  })

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const { data, error } = await supabase.from('programs').insert({
      name: String(f.get('name')).trim(),
      athlete_id: own ? me!.id : String(f.get('athlete')) || null,
    }).select().single()
    if (error) return setError(error.message)
    navigate(`/programmes/${(data as Program).id}`)
  }

  return (
    <div className="stack-lg">
      <div className="row between wrap">
        <h1>{own ? 'Ma programmation' : 'Programmes'}</h1>
        <button type="button" className="primary" onClick={() => setCreating(true)}>+ Nouveau programme</button>
      </div>
      {programs.isPending && <Loading />}
      <ErrorMessage error={programs.error} />
      {programs.data?.length === 0 && <Empty>{own ? 'Tu n’as pas encore créé de programme pour toi.' : 'Aucun programme.'} Crée-en un, par exemple « Push / Pull / Legs ».</Empty>}
      <ul className="plain-list stack">
        {programs.data?.map((p) => (
          <li key={p.id}>
            <Link to={`/programmes/${p.id}`} className="card link-card">
              <strong>{p.name}</strong>
              <span className="muted small">
                {own ? (p.is_active ? 'Actif' : '') : p.athlete_id ? `Attribué à ${people.get(p.athlete_id)?.full_name ?? '…'}` : 'Modèle non attribué'}
                {!p.is_active && <> <span className="badge">Inactif</span></>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Dialog open={creating} onClose={() => setCreating(false)} title="Nouveau programme">
        <form onSubmit={create} className="stack">
          <div className="field">
            <label htmlFor="p-name">Nom du programme</label>
            <input id="p-name" name="name" required autoFocus />
          </div>
          {!own && (
            <div className="field">
              <label htmlFor="p-athlete">Attribuer à</label>
              <select id="p-athlete" name="athlete" defaultValue="">
                <option value="">Personne (modèle)</option>
                {profiles.data?.filter((p) => p.is_athlete).map((p) => <option key={p.id} value={p.id}>{p.full_name || 'Sans nom'}</option>)}
              </select>
            </div>
          )}
          {error && <p role="alert" className="error">{error}</p>}
          <button type="submit" className="primary">Créer et ajouter les séances</button>
        </form>
      </Dialog>
    </div>
  )
}
