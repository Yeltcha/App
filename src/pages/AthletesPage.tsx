import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../lib/useAuth'
import { supabase } from '../lib/supabase'
import { byId, useProfiles } from '../lib/queries'
import { nextFlags, PROFILE_LABELS, profileSummary, type Profile, type ProfileFlag } from '../lib/types'
import { ErrorMessage, Loading } from '../components/Feedback'

const FLAGS: ProfileFlag[] = ['is_coach', 'is_athlete', 'is_autonomous', 'is_admin']

export default function AthletesPage() {
  const { isAdmin, profile: me } = useAuth()
  const profiles = useProfiles()
  const people = byId(profiles.data)
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState('')
  const [pending, setPending] = useState(false)
  const [memberError, setMemberError] = useState<string | null>(null)
  const [memberInfo, setMemberInfo] = useState('')

  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    setPending(true)
    setError(null)
    setInfo('')
    const { data, error } = await supabase.functions.invoke('invite-athlete', {
      body: { email: String(f.get('email')), fullName: String(f.get('full_name')), redirectTo: window.location.origin },
    })
    setPending(false)
    if (error) {
      let message = error.message
      try { message = (await error.context.json()).error ?? message } catch { /* réponse non JSON */ }
      return setError(message)
    }
    form.reset()
    setInfo(`Invitation envoyée à ${data.email}.`)
    await queryClient.invalidateQueries({ queryKey: ['profiles'] })
  }

  async function save(id: string, patch: Partial<Profile>, message: string) {
    setMemberError(null)
    setMemberInfo('')
    const { error } = await supabase.from('profiles').update(patch).eq('id', id)
    if (error) return setMemberError(error.message)
    setMemberInfo(message)
    await queryClient.invalidateQueries({ queryKey: ['profiles'] })
  }

  const coaches = profiles.data?.filter((p) => p.is_coach) ?? []

  return (
    <div className="stack-lg">
      <h1>Athlètes</h1>

      <form onSubmit={invite} className="card stack" aria-labelledby="invite-title">
        <h2 id="invite-title">Inviter un athlète</h2>
        <p className="muted small">Il reçoit un email pour choisir son mot de passe. Il est rattaché à toi comme coach.</p>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="full_name">Nom</label>
            <input id="full_name" name="full_name" autoComplete="off" required />
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
          </div>
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        <p role="status" className="success">{info}</p>
        <button type="submit" className="primary" disabled={pending}>Envoyer l’invitation</button>
      </form>

      <section aria-labelledby="list-title" className="stack">
        <h2 id="list-title">Membres</h2>
        {profiles.isPending && <Loading />}
        <ErrorMessage error={profiles.error} />
        {memberError && <p role="alert" className="error">{memberError}</p>}
        <p role="status" className="success">{memberInfo}</p>
        <ul className="plain-list stack">
          {profiles.data?.map((p) => {
            const name = p.full_name || 'Sans nom'
            return (
              <li key={p.id} className="card member">
                <h3>{name}</h3>
                {isAdmin ? (
                  <fieldset className="flag-list">
                    <legend className="small muted">Profils de {name}</legend>
                    {FLAGS.map((flag) => {
                      const n = nextFlags(p, flag, !p[flag])
                      const self = p.id === me?.id && (flag === 'is_admin' || flag === 'is_coach') && p[flag]
                      const empty = !n.is_coach && !n.is_athlete
                      return (
                        <label key={flag}>
                          <input
                            type="checkbox"
                            checked={p[flag]}
                            disabled={self || empty}
                            onChange={() => save(p.id, n, `Profils de ${name} mis à jour.`)}
                          />
                          {PROFILE_LABELS[flag]}
                        </label>
                      )
                    })}
                  </fieldset>
                ) : <p className="small muted">{profileSummary(p)}</p>}
                {p.is_athlete && (
                  isAdmin ? (
                    <div className="field">
                      <label htmlFor={`coach-${p.id}`}>Coach de {name}</label>
                      <select id={`coach-${p.id}`} value={p.coach_id ?? ''} onChange={(e) => save(p.id, { coach_id: e.target.value || null }, `Coach de ${name} mis à jour.`)}>
                        <option value="">Aucun</option>
                        {coaches.filter((c) => c.id !== p.id).map((c) => <option key={c.id} value={c.id}>{c.full_name || 'Sans nom'}</option>)}
                      </select>
                    </div>
                  ) : <p className="small">Coach : {p.coach_id ? people.get(p.coach_id)?.full_name ?? '–' : 'aucun'}</p>
                )}
                {p.is_athlete && (
                  <nav aria-label={`Suivi de ${name}`} className="row wrap">
                    <Link to={`/stats?athlete=${p.id}`}>Stats</Link>
                    <Link to={`/historique?athlete=${p.id}`}>Séances</Link>
                    <Link to={`/profil?athlete=${p.id}`}>Profil</Link>
                  </nav>
                )}
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
