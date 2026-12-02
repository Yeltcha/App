import { describe, expect, it } from 'vitest'
import { nextFlags, profileSummary } from './types'

const athlete = { is_coach: false, is_athlete: true, is_autonomous: false, is_admin: false }

describe('profils cumulables', () => {
  it('admin implique coach, et retirer coach retire admin', () => {
    expect(nextFlags(athlete, 'is_admin', true)).toMatchObject({ is_admin: true, is_coach: true, is_athlete: true })
    expect(nextFlags({ ...athlete, is_coach: true, is_admin: true }, 'is_coach', false)).toMatchObject({ is_admin: false, is_coach: false })
  })
  it('autonome implique athlète, et retirer athlète retire autonome', () => {
    expect(nextFlags({ ...athlete, is_athlete: false, is_coach: true }, 'is_autonomous', true)).toMatchObject({ is_autonomous: true, is_athlete: true })
    expect(nextFlags({ ...athlete, is_coach: true, is_autonomous: true }, 'is_athlete', false)).toMatchObject({ is_autonomous: false, is_athlete: false })
  })
  it('résume les profils', () => {
    expect(profileSummary({ is_coach: true, is_admin: true, is_athlete: true, is_autonomous: false })).toBe('Coach (admin) · Athlète')
    expect(profileSummary({ ...athlete, is_autonomous: true })).toBe('Athlète autonome')
  })
})
