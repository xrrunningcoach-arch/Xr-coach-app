import { useState } from 'react'
import { supabase } from '../supabaseClient'
import { useT } from '../i18n'
import { ui } from '../ui/ui'
import IntervalsActivityAnalysis from './IntervalsActivityAnalysis'

function activitySummary(activity) {
  const km = Number(activity.distance_m || 0) / 1000
  const minutes = Number(activity.moving_time_s || 0) / 60
  return [
    km > 0 ? `${km.toFixed(2)} km` : null,
    minutes > 0 ? `${Math.round(minutes)} min` : null,
    activity.average_hr ? `${activity.average_hr} bpm` : null,
  ].filter(Boolean).join(' · ')
}

export default function IntervalsSessionActivities({ activities = [], sessionId, athleteId, editable = false, onChanged }) {
  const t = useT()
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const ordered = [...activities].sort((a, b) => (a.activity_order || 0) - (b.activity_order || 0) || String(a.start_date_local || '').localeCompare(String(b.start_date_local || '')))

  async function move(index, delta) {
    const nextIndex = index + delta
    if (nextIndex < 0 || nextIndex >= ordered.length || busyId) return
    const current = ordered[index]
    const other = ordered[nextIndex]
    setBusyId(current.provider_activity_id)
    setError('')
    const updates = await Promise.all([
      supabase.from('intervals_activities').update({ activity_order: nextIndex }).eq('profile_id', athleteId).eq('provider_activity_id', current.provider_activity_id),
      supabase.from('intervals_activities').update({ activity_order: index }).eq('profile_id', athleteId).eq('provider_activity_id', other.provider_activity_id),
    ])
    setBusyId(null)
    const failure = updates.find((result) => result.error)?.error
    if (failure) { setError(failure.message); return }
    onChanged?.()
  }

  async function detach(activity) {
    if (!(await ui.confirm(t('intervals.detachConfirm'), { confirmLabel: t('intervals.detach') }))) return
    setBusyId(activity.provider_activity_id)
    setError('')
    const { error: updateError } = await supabase.from('intervals_activities')
      .update({ session_id: null, session_detached: true, activity_order: 0 })
      .eq('profile_id', athleteId)
      .eq('provider_activity_id', activity.provider_activity_id)
      .eq('session_id', sessionId)
    setBusyId(null)
    if (updateError) { setError(updateError.message); return }
    onChanged?.()
  }

  if (!ordered.length) return null

  return <section className="mt-3 space-y-2" aria-label={t('intervals.activitiesForSession')}>
    <h4 className="font-mono text-[11px] font-semibold uppercase text-navy">{t('intervals.activitiesForSession')} · {ordered.length}</h4>
    {ordered.map((activity, index) => <article key={activity.provider_activity_id} className="rounded-lg border border-brand/40 bg-brand/10 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-sm text-navy">{index + 1}. {activity.activity_name || activity.activity_type || t('intervals.run')}</p>
          <p className="mt-0.5 text-xs text-ink">{activitySummary(activity) || t('intervals.metricsUnavailable')}</p>
          {activity.start_date_local && <p className="mt-0.5 text-[11px] text-slate">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(activity.start_date_local))}</p>}
        </div>
        {editable && <div className="flex shrink-0 gap-1">
          <button type="button" disabled={index === 0 || Boolean(busyId)} onClick={() => move(index, -1)} aria-label={t('intervals.moveUp')} className="min-h-10 min-w-10 rounded-md border border-mist bg-surface px-2 text-sm font-bold text-navy disabled:opacity-40">↑</button>
          <button type="button" disabled={index === ordered.length - 1 || Boolean(busyId)} onClick={() => move(index, 1)} aria-label={t('intervals.moveDown')} className="min-h-10 min-w-10 rounded-md border border-mist bg-surface px-2 text-sm font-bold text-navy disabled:opacity-40">↓</button>
          <button type="button" disabled={Boolean(busyId)} onClick={() => detach(activity)} className="min-h-10 rounded-md border border-red-200 bg-surface px-3 text-xs font-semibold text-red-700 disabled:opacity-50">{t('intervals.detach')}</button>
        </div>}
      </div>
      <IntervalsActivityAnalysis activityId={activity.provider_activity_id} athleteId={editable ? null : athleteId} />
    </article>)}
    {error && <p role="alert" className="rounded-md bg-red-50 p-2 text-xs text-red-700">{error}</p>}
  </section>
}
