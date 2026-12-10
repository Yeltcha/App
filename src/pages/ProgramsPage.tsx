import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../lib/useAuth'
import { supabase, unwrap } from '../lib/supabase'
import { byId, useProfiles } from '../lib/queries'
import type { Program, ProgramBlock } from '../lib/types'
import { useWideScreen } from '../lib/useMedia'
import { Dialog } from '../components/Dialog'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'
import { AthleteChecks } from '../components/AthleteChecks'
import { athleteIdsOf, athleteNames, saveProgramAthletes } from '../lib/programAthletes'

type ProgramRow = Program & { program_blocks: Pick<ProgramBlock, 'weeks'>[]; workouts: { block_id: string | null }[] }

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
  // Espace coach : programmes d'un athlète (?athlete=, depuis sa carte de la page Athlètes)
  const [params, setParams] = useSearchParams()
  const filterId = own ? null : params.get('athlete')
  const filterName = filterId ? people.get(filterId)?.full_name || 'Sans nom' : null

  const programs = useQuery({
    queryKey: ['programs', own],
    queryFn: async () => {
      let q = supabase.from('programs').select(own
        ? '*, program_blocks(weeks), workouts(block_id), program_athletes!inner(athlete_id)'
        : '*, program_blocks(weeks), workouts(block_id), program_athletes(athlete_id)')
      if (own) q = q.eq('program_athletes.athlete_id', me!.id).eq('created_by', me!.id)
      return unwrap(await q.order('updated_at', { ascending: false })) as ProgramRow[]
    },
  })

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const { data, error } = await supabase.from('programs').insert({
      name: String(f.get('name')).trim(),
    }).select().single()
    if (error) return setError(error.message)
    const id = (data as Program).id
    const err = await saveProgramAthletes(id, [], own ? [me!.id] : f.getAll('athletes').map(String))
    if (err) return setError(err)
    navigate(byBlocks ? `/programmes/${id}/blocs` : `/programmes/${id}`)
  }

  return (
    <div className="stack-lg">
      <div className="row between wrap">
        <h1>{own ? 'Ma programmation' : 'Programmes'}</h1>
        <div className="row wrap">
          {!own && <Link to="/blocs-force" className="button">Blocs Force</Link>}
          <button type="button" className="primary" onClick={() => setCreating(true)}>+ Nouveau programme</button>
        </div>
      </div>
      {programs.isPending && <Loading />}
      <ErrorMessage error={programs.error} />
      {filterId && (
        <p className="row wrap program-filter">
          <span>Programmes de <strong>{filterName}</strong></span>
          <button type="button" className="link" onClick={() => setParams({})}>Voir tous les programmes</button>
        </p>
      )}
      {programs.data?.length === 0 && <Empty>{own ? 'Tu n’as pas encore créé de programme pour toi.' : 'Aucun programme.'} Crée-en un, par exemple « Push / Pull / Legs ».</Empty>}
      {programs.data && programs.data.length > 0 && (() => {
        const list = filterId ? programs.data.filter((p) => athleteIdsOf(p).includes(filterId)) : programs.data
        const names = (p: ProgramRow) => athleteNames(athleteIdsOf(p), (a) => people.get(a)?.full_name)
        // Actifs mis en avant (le nom de l'athlète d'abord) ; les modèles à part ; les inactifs rangés dans un dossier
        const active = list.filter((p) => p.is_active && (own || athleteIdsOf(p).length > 0))
          .sort((a, b) => (names(a)[0] ?? '').localeCompare(names(b)[0] ?? '', 'fr'))
        const models = own ? [] : list.filter((p) => p.is_active && athleteIdsOf(p).length === 0)
        const inactive = list.filter((p) => !p.is_active)
        return (
          <>
            {filterId && list.length === 0 && <Empty>Aucun programme attribué à {filterName}.</Empty>}
            {active.length > 0 && (
              <section className="stack" aria-labelledby="active-title">
                <h2 id="active-title">{own ? 'Programme actif' : 'Programmes actifs'}</h2>
                <ul className="plain-list program-active-list">
                  {active.map((p) => (
                    <li key={p.id}>
                      <Link to={programPath(p.id, isBlocks(p))} className="card link-card program-active">
                        {!own && (
                          <span className="program-athletes">
                            {names(p).map((n) => <span key={n} className="program-athlete">{n}</span>)}
                          </span>
                        )}
                        <strong className="program-name">{p.name}</strong>
                        <ProgramMeta p={p} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {models.length > 0 && (
              <section className="stack" aria-labelledby="models-title">
                <h2 id="models-title">Modèles</h2>
                <ul className="plain-list stack">
                  {models.map((p) => (
                    <li key={p.id}>
                      <Link to={programPath(p.id, isBlocks(p))} className="card link-card">
                        <strong>{p.name}</strong>
                        <ProgramMeta p={p} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {inactive.length > 0 && (
              <details className="program-folder">
                <summary>
                  <span className="program-folder-icon" aria-hidden="true" />
                  Programmes inactifs <span className="badge">{inactive.length}</span>
                </summary>
                <ul className="plain-list stack">
                  {inactive.map((p) => (
                    <li key={p.id}>
                      <Link to={programPath(p.id, isBlocks(p))} className="card link-card">
                        <strong>{p.name}</strong>
                        {!own && <span className="muted small">{names(p).length ? `Attribué à ${names(p).join(', ')}` : 'Modèle non attribué'}</span>}
                        <ProgramMeta p={p} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )
      })()}
      <Dialog open={creating} onClose={() => setCreating(false)} title="Nouveau programme">
        <form onSubmit={create} className="stack">
          <div className="field">
            <label htmlFor="p-name">Nom du programme</label>
            <input id="p-name" name="name" required autoFocus />
          </div>
          {!own && profiles.data && (
            <AthleteChecks athletes={profiles.data.filter((p) => p.is_athlete)} name="athletes" legend="Attribuer à"
              defaultChecked={filterId ? [filterId] : []} />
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

const isBlocks = (p: ProgramRow) => p.workouts.some((w) => w.block_id !== null)

/** « 3 blocs, 12 semaines » (ou « Séances fixes + 1 bloc Force, 4 séances ») */
function ProgramMeta({ p }: { p: ProgramRow }) {
  if (p.program_blocks.length === 0) return null
  const blocks = isBlocks(p)
  const n = p.program_blocks.length
  return (
    <span className="muted small">
      {blocks ? '' : 'Séances fixes + '}
      {n} bloc{n > 1 ? 's' : ''}{blocks ? '' : ' Force'}, {p.program_blocks.reduce((sum, b) => sum + b.weeks, 0)} {blocks ? 'semaines' : 'séances'}
    </span>
  )
}
