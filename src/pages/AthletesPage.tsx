import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../lib/useAuth'
import { supabase } from '../lib/supabase'
import { byId, useProfiles } from '../lib/queries'
import { nextFlags, PROFILE_LABELS, profileSummary, type Profile, type ProfileFlag } from '../lib/types'
import { ErrorMessage, Loading } from '../components/Feedback'
import { Dialog } from '../components/Dialog'
import { Wallet, WalletCard } from '../components/Wallet'
import { WALLET_SKINS } from '../lib/wallet'

const FLAGS: ProfileFlag[] = ['is_coach', 'is_athlete', 'is_autonomous', 'is_admin']

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toLocaleUpperCase('fr')).join('') || '?'
}

/** Âge en années à partir de la date de naissance (AAAA-MM-JJ) */
function age(birthDate: string): number {
  return Temporal.PlainDate.from(birthDate).until(Temporal.Now.plainDateISO(), { largestUnit: 'years' }).years
}

function since(createdAt: string): string {
  return Temporal.Instant.from(createdAt).toZonedDateTimeISO(Temporal.Now.timeZoneId())
    .toLocaleString('fr-FR', { month: 'long', year: 'numeric' })
}

export default function AthletesPage() {
  const { isAdmin, profile: me } = useAuth()
  const profiles = useProfiles()
  const people = byId(profiles.data)
  const queryClient = useQueryClient()
  const [inviting, setInviting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState('')
  const [pending, setPending] = useState(false)
  const [memberError, setMemberError] = useState<string | null>(null)
  const [memberInfo, setMemberInfo] = useState('')
  // Une seule carte sortie de la pile à la fois
  const [open, setOpen] = useState<string | null>(null)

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
    setInviting(false)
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
  const coachName = (p: Profile) => p.coach_id ? people.get(p.coach_id)?.full_name || 'Sans nom' : null

  return (
    <div className="stack-lg">
      <div className="row between wrap">
        <h1>Athlètes</h1>
        <button type="button" className="primary" onClick={() => { setError(null); setInviting(true) }}>+ Inviter un athlète</button>
      </div>
      <p role="status" className="success">{info}</p>

      <Dialog open={inviting} onClose={() => setInviting(false)} title="Inviter un athlète">
        <form onSubmit={invite} className="stack">
          <p className="muted small">Il reçoit un email pour choisir son mot de passe. Il est rattaché à toi comme coach.</p>
          <div className="field">
            <label htmlFor="full_name">Nom</label>
            <input id="full_name" name="full_name" autoComplete="off" required autoFocus />
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
          </div>
          {error && <p role="alert" className="error">{error}</p>}
          <button type="submit" className="primary" disabled={pending}>Envoyer l’invitation</button>
        </form>
      </Dialog>

      <section aria-labelledby="list-title" className="stack">
        <h2 id="list-title">Membres</h2>
        {profiles.isPending && <Loading />}
        <ErrorMessage error={profiles.error} />
        {memberError && <p role="alert" className="error">{memberError}</p>}
        <p role="status" className="success">{memberInfo}</p>
        {profiles.data && profiles.data.length > 0 && (
          <Wallet label="Membres" tall>
            {profiles.data.map((p, index) => {
              const name = p.full_name || 'Sans nom'
              const coach = coachName(p)
              return (
                <WalletCard key={p.id} marker={initials(name)} title={name}
                  subtitle={p.is_athlete ? `Coach : ${coach ?? 'aucun'}` : profileSummary(p)}
                  skin={WALLET_SKINS[index % WALLET_SKINS.length]!} open={open === p.id}
                  onToggle={() => setOpen(open === p.id ? null : p.id)}>
                  <dl className="wallet-facts">
                    <div><dt>Profil</dt><dd>{profileSummary(p)}</dd></div>
                    {p.birth_date && <div><dt>Âge</dt><dd>{age(p.birth_date)} ans</dd></div>}
                    {p.height_cm && <div><dt>Taille</dt><dd>{p.height_cm} cm</dd></div>}
                    <div><dt>Membre depuis</dt><dd>{since(p.created_at)}</dd></div>
                  </dl>
                  {isAdmin && (
                    <fieldset className="flag-list">
                      <legend className="small">Profils de {name}</legend>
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
                  )}
                  {isAdmin && p.is_athlete && (
                    <div className="field">
                      <label htmlFor={`coach-${p.id}`}>Coach de {name}</label>
                      <select id={`coach-${p.id}`} value={p.coach_id ?? ''} onChange={(e) => save(p.id, { coach_id: e.target.value || null }, `Coach de ${name} mis à jour.`)}>
                        <option value="">Aucun</option>
                        {coaches.filter((c) => c.id !== p.id).map((c) => <option key={c.id} value={c.id}>{c.full_name || 'Sans nom'}</option>)}
                      </select>
                    </div>
                  )}
                  {p.is_athlete && (
                    <>
                      <nav aria-label={`Suivi de ${name}`} className="wallet-actions">
                        <Link to={`/stats?athlete=${p.id}`} className="button wallet-start">Stats</Link>
                        <Link to={`/programmes?athlete=${p.id}`} className="button wallet-start">Programmes</Link>
                        <Link to={`/profil?athlete=${p.id}`} className="button wallet-start">Profil</Link>
                      </nav>
                      <Link to={`/historique?athlete=${p.id}`} className="wallet-link">Historique des séances</Link>
                    </>
                  )}
                </WalletCard>
              )
            })}
          </Wallet>
        )}
      </section>
    </div>
  )
}
