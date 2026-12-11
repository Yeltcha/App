import { useState, type CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '../lib/useAuth'
import { useActiveSession } from '../lib/sessions'
import { useMyProgram, useNextWorkout } from '../lib/program'
import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from '../lib/supabase'
import { formatDuration, formatLongDate, formatShortDate, localDateOf } from '../lib/dates'
import type { SessionSummary, Workout } from '../lib/types'
import { Dialog } from '../components/Dialog'
import { StartSessionPicker } from '../components/StartSessionPicker'
import { Icon, type IconName } from '../components/Icon'

const duration = (s: SessionSummary) => formatDuration(Date.parse(s.started_at), Date.parse(s.ended_at))

/** « jeudi » et « 10 décembre » */
function todayParts(): { weekday: string, day: string } {
  const date = Temporal.Now.plainDateISO()
  return {
    weekday: date.toLocaleString('fr-FR', { weekday: 'long' }),
    day: date.toLocaleString('fr-FR', { day: 'numeric', month: 'long' }),
  }
}

interface HubState {
  /** Au-dessus du titre, seulement quand l'état n'est pas évident (séance en cours, programme terminé…) */
  label?: string
  title: string
  cue: string
  /** Nom lu par les lecteurs d'écran (et par les tests) */
  name: string
  onClick: () => void
}

/**
 * Accueil athlète : la date du jour, puis un menu central en cercle.
 * Au centre, le prochain entraînement (le nom de la séance seul) ;
 * autour, le reste du menu, puis une bulle « Ma dernière séance ». Pas de barre de menu sur cet écran.
 */
export function HomePage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const userId = profile?.id
  const active = useActiveSession(userId)
  const next = useNextWorkout(userId)
  const program = useMyProgram(userId)
  const last = useQuery({
    queryKey: ['summaries', userId, 'last'],
    enabled: Boolean(userId),
    queryFn: async () => (unwrap(await supabase.from('session_summaries').select('*').eq('athlete_id', userId!)
      .order('started_at', { ascending: false }).limit(1)) as SessionSummary[])[0] ?? null,
  })
  // Fenêtre de démarrage : undefined = fermée ; null = séance libre
  const [picker, setPicker] = useState<{ key: number, initial: Workout | null } | undefined>(undefined)
  const openPicker = (initial: Workout | null) => setPicker((prev) => ({ key: (prev?.key ?? 0) + 1, initial }))

  const { weekday, day } = todayParts()
  const loading = active.isPending || next.isPending || program.isPending
  const cycleWorkouts = program.data?.workouts.filter((w) => !w.is_bonus) ?? []
  const finished = !next.data && cycleWorkouts.some((w) => w.block_id)

  let hub: HubState | null = null
  if (active.data) {
    hub = {
      label: 'Séance en cours', title: active.data.name, cue: 'Reprendre',
      name: `Reprendre ${active.data.name}`, onClick: () => navigate('/seance'),
    }
  } else if (next.data) {
    const workout = next.data
    hub = {
      title: workout.name, cue: 'Démarrer',
      name: `Démarrer ${workout.name}`, onClick: () => openPicker(workout),
    }
  } else if (!loading && program.data && program.data.workouts.length > 0) {
    hub = {
      label: finished ? 'Programme terminé' : 'Séances bonus',
      title: finished ? 'Bravo !' : 'Au choix', cue: 'Choisir',
      name: 'Choisir une séance', onClick: () => navigate('/seance'),
    }
  } else if (!loading) {
    hub = {
      label: 'Aucun programme', title: 'Séance libre', cue: 'Démarrer',
      name: 'Démarrer une séance libre', onClick: () => openPicker(null),
    }
  }

  const menu: { to: string, label: string, icon: IconName }[] = [
    { to: '/seance', label: 'Séance', icon: 'dumbbell' },
    { to: '/historique', label: 'Historique', icon: 'history' },
    { to: '/stats', label: 'Stats', icon: 'chart' },
  ]
  // En cercle autour du centre : quatre entrées sur les diagonales, sinon réparties à partir du haut
  const start = menu.length === 4 ? -135 : -90
  const step = 360 / menu.length

  return (
    <div className="home">
      <header className="home-date">
        <h1>
          <span className="home-weekday">{weekday}</span>
          <span className="home-day">{day}</span>
        </h1>
      </header>

      <div className="orbit">
        <div className="orbit-sun" aria-hidden="true" />
        {hub ? (
          <button type="button" className="hub" onClick={hub.onClick} aria-label={hub.name}>
            {hub.label && <span className="hub-label">{hub.label}</span>}
            <span className="hub-title">{hub.title}</span>
            <span className="hub-cue" aria-hidden="true">{hub.cue}</span>
          </button>
        ) : (
          <div className="hub" aria-busy="true"><span className="hub-label">Chargement…</span></div>
        )}
        <nav aria-label="Navigation principale" className="orbit-menu">
          <ul>
            {menu.map((item, index) => (
              <li key={item.to} style={{ '--angle': `${start + index * step}deg` } as CSSProperties}>
                <Link to={item.to} className="orbit-item" title={item.label}>
                  <span className="orbit-icon" aria-hidden="true"><Icon name={item.icon} /></span>
                  <span className="visually-hidden">{item.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      {/* Ma dernière séance : petite bulle d'info sous le cercle (nom, date, durée), vers son détail */}
      {last.data && (
        <Link to={`/historique/${last.data.session_id}`} className="home-last"
          aria-label={`Ma dernière séance : ${last.data.name}, ${formatLongDate(localDateOf(last.data.started_at))}, ${duration(last.data)}`}>
          <span className="home-last-label">Ma dernière séance</span>
          <span className="home-last-line">
            <span className="home-last-name">{last.data.name}</span>
            <span className="home-last-facts">
              <time dateTime={localDateOf(last.data.started_at)}>{formatShortDate(localDateOf(last.data.started_at))}</time>
              {' · '}{duration(last.data)}
            </span>
          </span>
        </Link>
      )}

      <Dialog open={picker !== undefined} onClose={() => setPicker(undefined)} title="Démarrer une séance">
        {picker && userId && <StartSessionPicker key={picker.key} athleteId={userId} initial={picker.initial} />}
      </Dialog>
    </div>
  )
}
