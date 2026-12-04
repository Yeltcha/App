import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../lib/auth'
import { supabase, unwrap } from '../lib/supabase'
import { byId, useProfiles } from '../lib/queries'
import type { Program, ProgramBlock } from '../lib/types'
import { useWideScreen } from '../lib/useMedia'
import { Dialog } from '../components/Dialog'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'

export default function ProgramsPage() {
  const navigate = useNavigate()
  const { mode, profile: me } = useAuth()
  // Espace athlète (autonome) : uniquement la programmation qu'il s'est créée
  const own = mode === 'athlete'
  const profiles = useProfiles(!own)
  const people = byId(profiles.data)
  const wide = useWideScreen()
  // Sur ordinateur, un programme par blocs s'ouvre dans sa grille de semaines
  const programPath = (id: string, blocks: boolean) => (blocks && wide ? `/programmes/${id}/blocs` : `/programmes/${id}`)
  const [creating, setCreating] = useState(false)
  const [kind, setKind] = useState<'blocs' | 'cycle' | null>(null)
  const byBlocks = (kind ?? (wide ? 'blocs' : 'cycle')) === 'blocs'
  const [error, setError] = useState<string | null>(null)

  const programs = useQuery({
    queryKey: ['programs', own],
    queryFn: async () => {
      let q = supabase.from('programs').select('*, program_blocks(weeks), workouts(block_id)')
      if (own) q = q.eq('athlete_id', me!.id).eq('created_by', me!.id)
      return unwrap(await q.order('updated_at', { ascending: false })) as (Program & { program_blocks: Pick<ProgramBlock, 'weeks'>[]; workouts: { block_id: string | null }[] })[]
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
    const id = (data as Program).id
    navigate(byBlocks ? `/programmes/${id}/blocs` : `/programmes/${id}`)
  }

  return (
    <div className="stack-lg">
      <div className="row between wrap">
        <h1>{own ? 'Ma programmation' : 'Programmes'}</h1>
        <div className="row wrap">
          {!own && <Link to="/blocs-force" className="button">Blocs Force</Link>}
          {!own && <Link to="/programmes/import" className="button">Importer depuis un tableur</Link>}
          <button type="button" className="primary" onClick={() => setCreating(true)}>+ Nouveau programme</button>
        </div>
      </div>
      {programs.isPending && <Loading />}
      <ErrorMessage error={programs.error} />
      {programs.data?.length === 0 && <Empty>{own ? 'Tu n’as pas encore créé de programme pour toi.' : 'Aucun programme.'} Crée-en un, par exemple « Push / Pull / Legs ».</Empty>}
      <ul className="plain-list stack">
        {programs.data?.map((p) => (
          <li key={p.id}>
            <Link to={programPath(p.id, p.workouts.some((w) => w.block_id !== null))} className="card link-card">
              <strong>{p.name}</strong>
              {p.program_blocks.length > 0 && (
                <span className="muted small">
                  {p.workouts.some((w) => w.block_id !== null) ? '' : 'Séances fixes + '}
                  {p.program_blocks.length} bloc{p.program_blocks.length > 1 ? 's' : ''}{p.workouts.some((w) => w.block_id !== null) ? '' : ' Force'}, {p.program_blocks.reduce((n, b) => n + b.weeks, 0)} {p.workouts.some((w) => w.block_id !== null) ? 'semaines' : 'séances'}
                </span>
              )}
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
          <fieldset className="stack-sm">
            <legend>Organisation</legend>
            <label className="check-row">
              <input type="radio" name="kind" value="blocs" checked={byBlocks} onChange={() => setKind('blocs')} />
              Par blocs de semaines (périodisation)
            </label>
            <label className="check-row">
              <input type="radio" name="kind" value="cycle" checked={!byBlocks} onChange={() => setKind('cycle')} />
              Un cycle de séances qui se répète
            </label>
            <span className="hint">
              {byBlocks
                ? 'Des blocs de quelques semaines (hypertrophie, force, décharge…), chaque semaine avec ses séances. Plus confortable sur ordinateur.'
                : 'Par exemple Push, Pull, Legs : après la dernière séance, l’athlète revient à la première.'}
            </span>
          </fieldset>
          <button type="submit" className="primary">{byBlocks ? 'Créer et programmer les blocs' : 'Créer et ajouter les séances'}</button>
        </form>
      </Dialog>
    </div>
  )
}
