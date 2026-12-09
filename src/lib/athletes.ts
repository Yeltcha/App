import { useSearchParams } from 'react-router'
import { useAuth } from './useAuth'
import { useProfiles } from './queries'

/**
 * Athlète affiché sur les pages Stats, Historique et Profil : soi-même dans
 * l'espace athlète ; dans l'espace coach, l'athlète choisi (?athlete=) parmi
 * ceux qu'on suit, le premier par défaut.
 */
export function useViewedAthlete() {
  const { profile, mode } = useAuth()
  const [params, setParams] = useSearchParams()
  const coachView = mode === 'coach'
  const profiles = useProfiles(coachView)
  const athletes = (profiles.data ?? []).filter((p) => p.is_athlete)
  const wanted = params.get('athlete')
  const athleteId = coachView ? (athletes.find((p) => p.id === wanted) ?? athletes[0])?.id : profile?.id
  return {
    athleteId,
    coachView,
    athletes,
    /** Espace coach sans aucun athlète suivi */
    noAthlete: coachView && !profiles.isPending && athletes.length === 0,
    choose: (id: string) => setParams({ athlete: id }),
  }
}
