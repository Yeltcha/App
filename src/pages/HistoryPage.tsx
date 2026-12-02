import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from '../lib/supabase'
import { byId, useGyms } from '../lib/queries'
import { useViewedAthlete } from '../lib/athletes'
import { AthletePicker } from '../components/AthletePicker'
import type { SessionSummary } from '../lib/types'
import { SessionRow } from '../components/SessionRow'
import { Empty, ErrorMessage, Loading } from '../components/Feedback'

export default function HistoryPage() {
  const view = useViewedAthlete()
  const { athleteId } = view
  const gyms = byId(useGyms().data)

  const summaries = useQuery({
    queryKey: ['summaries', athleteId, 'all'],
    enabled: Boolean(athleteId),
    queryFn: async () =>
      unwrap(await supabase.from('session_summaries').select('*').eq('athlete_id', athleteId!)
        .order('started_at', { ascending: false }).limit(200)) as SessionSummary[],
  })

  return (
    <div className="stack-lg">
      <h1>Historique</h1>
      {view.coachView && view.athletes.length > 0 && <AthletePicker athletes={view.athletes} value={athleteId} onChange={view.choose} />}
      {view.noAthlete && <Empty>Aucun athlète suivi pour l’instant. Invite-en un depuis la page Athlètes.</Empty>}
      {summaries.isPending && <Loading />}
      <ErrorMessage error={summaries.error} />
      {summaries.data?.length === 0 && <Empty>Aucune séance terminée pour l’instant. Termine ta première séance pour la retrouver ici.</Empty>}
      <ul className="plain-list session-list">
        {summaries.data?.map((s) => (
          <li key={s.session_id}>
            <SessionRow summary={s} detailed gymName={s.gym_id ? gyms.get(s.gym_id)?.name : undefined} />
          </li>
        ))}
      </ul>
    </div>
  )
}
