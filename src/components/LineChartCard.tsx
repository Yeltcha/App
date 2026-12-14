import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatShortDate } from '../lib/dates'
import { formatNumber } from '../lib/numbers'

export interface Point {
  date: string // AAAA-MM-JJ
  value: number
  /** Part de la valeur à tracer en second (ex. volume fait en drop sets) */
  part?: number
}

interface Props {
  title: string
  unit: string
  points: Point[]
  target?: { value: number; label: string }
  /** Nom de la part tracée en pointillés quand des points en ont une non nulle */
  partLabel?: string
}

/**
 * Courbe d'une série, avec tableau accessible et ligne d'objectif facultative.
 * Une part de la valeur (ex. le volume fait en drop sets) peut s'y ajouter en pointillés.
 */
export function LineChartCard({ title, unit, points, target, partLabel }: Props) {
  if (points.length === 0) return <p className="empty">Pas encore de données pour {title.toLowerCase()}.</p>
  const withPart = Boolean(partLabel) && points.some((p) => (p.part ?? 0) > 0)
  const data = withPart ? points.map((p) => ({ ...p, part: p.part ?? 0 })) : points
  const values = points.map((p) => p.value).concat(target ? [target.value] : [], withPart ? data.map((p) => p.part ?? 0) : [])
  const min = Math.min(...values)
  const max = Math.max(...values)
  const pad = Math.max(1, (max - min) * 0.1)
  return (
    <figure className="chart">
      <figcaption>{title} ({unit})</figcaption>
      <div className="chart-plot">
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: 0 }}>
            <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
            <XAxis dataKey="date" tickFormatter={formatShortDate} stroke="var(--text-muted)" tickLine={false}
              axisLine={{ stroke: 'var(--chart-axis)' }} minTickGap={24} fontSize={12} />
            <YAxis domain={[min >= 0 ? Math.max(0, Math.floor(min - pad)) : Math.floor(min - pad), Math.ceil(max + pad)]} stroke="var(--text-muted)" tickLine={false}
              axisLine={false} width={44} fontSize={12} tickFormatter={(v: number) => formatNumber(v)} />
            <Tooltip
              cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }}
              contentStyle={{ background: 'var(--surface-raised)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }}
              labelFormatter={(d) => formatShortDate(String(d))}
              formatter={(v, name) => [`${formatNumber(Number(v))} ${unit}`, name === 'part' ? partLabel : title]} />
            {target && (
              <ReferenceLine y={target.value} stroke="var(--text-muted)" strokeDasharray="4 4"
                label={{ value: target.label, position: 'insideTopRight', fill: 'var(--text-muted)', fontSize: 12 }} />
            )}
            <Line type="monotone" dataKey="value" stroke="var(--series-1)" strokeWidth={2}
              dot={{ r: 4, fill: 'var(--series-1)', stroke: 'var(--surface)', strokeWidth: 2 }}
              activeDot={{ r: 6, stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
            {withPart && (
              <Line type="monotone" dataKey="part" stroke="var(--series-2)" strokeWidth={2} strokeDasharray="5 4"
                dot={{ r: 3, fill: 'var(--series-2)', stroke: 'var(--surface)', strokeWidth: 1.5 }}
                activeDot={{ r: 5, stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {withPart && (
        <ul className="chart-legend" aria-hidden="true">
          <li><span className="chart-key" />{title}</li>
          <li><span className="chart-key part" />{partLabel}</li>
        </ul>
      )}
      <details>
        <summary>Voir les valeurs</summary>
        <div className="table-scroll" role="region" aria-label={`Valeurs : ${title}`} tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Date</th><th scope="col">{title} ({unit})</th>
                {withPart && <th scope="col">{partLabel} ({unit})</th>}
              </tr>
            </thead>
            <tbody>
              {data.map((p, i) => (
                <tr key={`${p.date}-${i}`}>
                  <td>{formatShortDate(p.date)}</td><td>{formatNumber(p.value)}</td>
                  {withPart && <td>{formatNumber(p.part ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}
