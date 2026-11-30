import { useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useT } from '../i18n'
import { ui } from '../ui/ui'
import { addDays, diffDays, longDayTitle, mondayOf } from '../lib/dates'
import { formatPace, sessionKm, sessionKmDone } from '../lib/stats'
import { disciplineColor } from '../lib/disciplineColors'
import { disciplineName, findDiscipline } from '../lib/disciplines'
import SessionCard from './SessionCard'
import IntervalsActivityAnalysis from './IntervalsActivityAnalysis'
import IntervalsSessionActivities from './IntervalsSessionActivities'
import RpeSelector from './RpeSelector'
import { buildSubmitParams } from '../lib/sessionLog'
import StatusBadge from './StatusBadge'
import { IconCheck, IconUser } from './icons'
import { notifyPush } from '../lib/pushEvents'

// Registro en 3 toques: esfuerzo (0-10) + enlace + notas, y «completada».
// Usa el mismo RPC (submit_session) que la tarjeta completa.
function QuickLog({ session, onSaved }) {
  const t = useT()
  const [rpe, setRpe] = useState(session.rpe_actual_value ?? '')
  const [link, setLink] = useState(session.link_url || '')
  const [notes, setNotes] = useState(session.athlete_notes || '')
  const [saving, setSaving] = useState(false)

  async function submit(status) {
    if (status === 'saltado' && !(await ui.confirm(t('log.confirmSkip'), { confirmLabel: t('log.skip') }))) return
    setSaving(true)
    const { error } = await supabase.rpc('submit_session', buildSubmitParams(session, { status, rpe, notes, link }))
    setSaving(false)
    if (error) {
      ui.error(t('log.error', { msg: error.message }))
      return
    }
    notifyPush(status === 'completado' ? 'session_completed' : 'session_skipped', { sessionId: session.id })
    ui.success(status === 'completado' ? t('log.saved') : t('log.skippedMsg'))
    onSaved()
  }

  return (
    <div className="mt-4 rounded-lg bg-bg-dim p-4 space-y-4">
      <RpeSelector value={rpe} onChange={setRpe} />
      <label className="block">
        <span className="block font-mono text-[11px] uppercase text-navy-light mb-1">{t('card.link')}</span>
        <input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://..."
          inputMode="url"
          className="w-full border border-mist rounded-md px-3 py-3 text-base"
        />
      </label>
      <label className="block">
        <span className="block font-mono text-[11px] uppercase text-navy-light mb-1">{t('card.notes')}</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          maxLength={2000}
          className="w-full border border-mist rounded-md px-3 py-3 text-base resize-none"
        />
      </label>
      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => submit('completado')}
          className="flex-1 inline-flex items-center justify-center gap-2 bg-brand hover:bg-brand-deep text-white font-semibold rounded-md py-3.5 disabled:opacity-60"
        >
          <IconCheck width={18} height={18} /> {saving ? t('common.saving') : t('log.done')}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => submit('saltado')}
          className="sm:w-auto px-4 py-3.5 text-sm text-slate border border-mist rounded-md hover:text-navy hover:border-navy-light disabled:opacity-60"
        >
          {t('log.skip')}
        </button>
      </div>
    </div>
  )
}

function SessionBlock({ session, discipline, color, evaluations, onUpdated, today, quick = true, showDate = false, manualZones = {}, intervalsActivities = [], athleteId }) {
  const t = useT()
  const [details, setDetails] = useState(false)
  const pending = session.status === 'pendiente'
  const meta = [
    sessionKm(session) ? `${Math.round(sessionKm(session) * 10) / 10} km` : null,
    session.duration_planned_min ? t('today.plannedMin', { min: session.duration_planned_min }) : null,
  ].filter(Boolean)

  return (
    <article className="bg-surface border border-mist rounded-xl overflow-hidden" style={{ borderLeft: `4px solid ${color}` }}>
      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase text-navy-light">
              {disciplineName(discipline) || t('common.session')}
              {showDate && session.session_date ? ` · ${longDayTitle(session.session_date)}` : ''}
            </p>
            <h3 className="font-display text-xl text-navy mt-0.5">{session.session_type || t('common.session')}</h3>
          </div>
          <StatusBadge status={session.status} />
        </div>
        {session.description && <p className="text-sm text-ink/90 mt-2 whitespace-pre-line">{session.description}</p>}
        {meta.length > 0 && <p className="font-mono text-xs text-navy-light mt-2">{meta.join(' · ')}</p>}
        {session.hr_zone_target && <p className="mt-2 inline-flex rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">{session.hr_zone_target}{manualZones[session.hr_zone_target] ? ` · ${manualZones[session.hr_zone_target].lo}–${manualZones[session.hr_zone_target].hi} bpm` : ''}</p>}
        {intervalsActivities.length > 0 && <div className="mt-3 rounded-lg bg-brand/15 border border-brand/40 p-3">
          <p className="font-mono text-[11px] uppercase font-semibold text-navy">{t('intervals.synced')}</p>
          <p className="mt-1 text-sm text-ink">
            {[session.distance_actual_km != null ? `${Number(session.distance_actual_km).toFixed(2)} km` : null,
              session.duration_actual_min != null ? `${Math.round(session.duration_actual_min)} min` : null,
              session.distance_actual_km > 0 && session.duration_actual_min > 0 ? formatPace(session.duration_actual_min, session.distance_actual_km) : null,
              session.avg_hr_actual ? `${session.avg_hr_actual} bpm` : null].filter(Boolean).join(' · ')}
          </p>
          <IntervalsSessionActivities activities={intervalsActivities} sessionId={session.id} athleteId={athleteId} editable onChanged={onUpdated} />
        </div>}

        {pending && quick && <QuickLog session={session} onSaved={onUpdated} />}

        <button
          type="button"
          onClick={() => setDetails((v) => !v)}
          aria-expanded={details}
          className="mt-3 text-sm font-semibold text-navy-light hover:text-navy underline-offset-4 hover:underline"
        >
          {details ? t('log.hideDetails') : t('log.details')}
        </button>
      </div>
      {details && (
        <div className="border-t border-mist">
          <SessionCard session={session} discipline={discipline} evaluations={evaluations} onUpdated={onUpdated} manualZones={manualZones} intervalsActivities={intervalsActivities} athleteId={athleteId} />
        </div>
      )}
    </article>
  )
}

function AttachActivity({ activity, sessions, athleteId, onChanged }) {
  const t = useT()
  const [sessionId, setSessionId] = useState(sessions.length === 1 ? sessions[0].id : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function attach() {
    if (!sessionId || !athleteId) return
    setSaving(true)
    setError('')
    const { data: linked } = await supabase.from('intervals_activities')
      .select('provider_activity_id')
      .eq('profile_id', athleteId)
      .eq('session_id', sessionId)
    const { error: updateError } = await supabase.from('intervals_activities')
      .update({ session_id: sessionId, session_detached: false, activity_order: linked?.length || 0 })
      .eq('profile_id', athleteId)
      .eq('provider_activity_id', activity.provider_activity_id)
      .is('session_id', null)
    setSaving(false)
    if (updateError) { setError(updateError.message); return }
    ui.success(t('intervals.attached'))
    onChanged?.()
  }

  return <div className="mt-3 flex flex-col gap-2 sm:flex-row">
    <label className="sr-only" htmlFor={`intervals-session-${activity.provider_activity_id}`}>{t('intervals.chooseSession')}</label>
    {sessions.length > 1 && <select id={`intervals-session-${activity.provider_activity_id}`} value={sessionId} onChange={(event) => setSessionId(event.target.value)} className="min-h-11 flex-1 rounded-lg border border-mist bg-surface px-3 text-sm text-ink">
      <option value="">{t('intervals.chooseSession')}</option>
      {sessions.map((session) => <option key={session.id} value={session.id}>{session.session_type || t('common.session')} · {session.km_estimated ? `${session.km_estimated} km` : ''}</option>)}
    </select>}
    <button type="button" onClick={attach} disabled={!sessionId || saving} className="min-h-11 rounded-lg bg-brand px-4 text-sm font-semibold text-navy hover:bg-brand-deep disabled:opacity-50">{saving ? t('common.saving') : t('intervals.attach')}</button>
    {error && <p role="alert" className="text-xs text-red-700">{t('intervals.attachFailed', { message: error })}</p>}
  </div>
}

// Pantalla «Hoy»: lo que el atleta necesita al abrir la app, en una sola columna.
export default function TodayView({ today, athleteId, profile, plan, race, sessions, intervalsActivities = [], wellnessSummary = null, intervalsRefresh = {}, onRefreshIntervals, disciplines, evaluationsBySession, unread, onUpdated, onNavigate, manualZones = {} }) {
  const t = useT()

  const data = useMemo(() => {
    const todays = sessions.filter((s) => s.session_date === today)
    const overdue = sessions
      .filter((s) => s.session_date && s.session_date < today && s.status === 'pendiente')
      .sort((a, b) => (a.session_date < b.session_date ? 1 : -1))
      .slice(0, 5)
    const upcoming = sessions
      .filter((s) => s.session_date && s.session_date > today && s.status === 'pendiente')
      .sort((a, b) => (a.session_date > b.session_date ? 1 : a.session_date < b.session_date ? -1 : (a.block_order || 0) - (b.block_order || 0)))
    const monday = mondayOf(today)
    const sunday = addDays(monday, 6)
    const week = sessions.filter((s) => s.session_date && s.session_date >= monday && s.session_date <= sunday)
    return {
      todays,
      overdue,
      next: upcoming[0] || null,
      week: {
        total: week.length,
        done: week.filter((s) => s.status === 'completado').length,
        km: week.reduce((n, s) => n + sessionKm(s), 0),
        kmDone: week.reduce((n, s) => n + sessionKmDone(s), 0),
      },
    }
  }, [sessions, today])

  const firstName = (profile?.full_name || '').trim().split(/\s+/)[0] || ''
  const raceName = race?.name || plan?.custom_race_name
  const daysToRace = plan?.race_date ? diffDays(plan.race_date, today) : null
  const allDone = data.todays.length > 0 && data.todays.every((s) => s.status !== 'pendiente')

  const activitiesBySession = useMemo(() => {
    const map = new Map()
    intervalsActivities.forEach((activity) => {
      if (!activity.session_id) return
      if (!map.has(activity.session_id)) map.set(activity.session_id, [])
      map.get(activity.session_id).push(activity)
    })
    return map
  }, [intervalsActivities])

  const renderSession = (s, extra = {}) => {
    const d = findDiscipline(disciplines, s.discipline_id)
    return (
      <SessionBlock
        key={s.id}
        session={s}
        discipline={d}
        color={disciplineColor(d, disciplines)}
        evaluations={evaluationsBySession[s.id] || []}
        onUpdated={onUpdated}
        today={today}
        manualZones={manualZones}
        athleteId={athleteId}
        intervalsActivities={activitiesBySession.get(s.id) || []}
        {...extra}
      />
    )
  }

  const pct = data.week.total ? Math.round((data.week.done / data.week.total) * 100) : 0
  const importedToday = intervalsActivities.filter((activity) =>
    !activity.session_id && (activity.activity_local_date || activity.start_date_local?.slice(0, 10)) === today
  )

  return (
    <div className="space-y-6 max-w-3xl mx-auto md:mx-0">
        <header className="xr-rise flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase text-navy-light">{longDayTitle(today)}</p>
            <h1 className="font-display text-3xl sm:text-4xl text-navy mt-1">
              {firstName ? t('today.hello', { name: firstName }) : t('today.title')}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onRefreshIntervals && <button type="button" onClick={onRefreshIntervals} disabled={intervalsRefresh.status === 'loading'} aria-label={t('intervals.refreshNow')} title={t('intervals.refreshNow')} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-brand bg-brand px-3 text-sm font-semibold text-navy shadow-sm transition hover:bg-brand-deep disabled:cursor-wait disabled:opacity-60"><span aria-hidden="true" className={intervalsRefresh.status === 'loading' ? 'animate-spin' : ''}>↻</span><span className="hidden sm:inline">{intervalsRefresh.status === 'loading' ? t('intervals.refreshing') : t('intervals.refreshNow')}</span></button>}
            {profile && <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('xr:open-account'))}
              aria-label={t('mobile.openAccount')}
              aria-haspopup="dialog"
              className="md:hidden grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-mist bg-surface text-navy shadow-sm transition hover:bg-bg-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
            >
              <IconUser width={22} height={22} />
            </button>}
          </div>
      </header>

      {intervalsRefresh.status === 'success' && <p role="status" className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{t('intervals.refreshComplete', { count: intervalsRefresh.count })}</p>}
      {intervalsRefresh.status === 'error' && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{t('intervals.refreshFailed', { message: intervalsRefresh.message })}</p>}

      {unread > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('chat')}
          className="w-full flex items-center justify-between gap-3 text-left bg-surface border border-brand/60 rounded-xl px-4 py-3"
        >
          <span className="text-sm text-ink">{t('today.unread', { count: unread })}</span>
          <span className="font-semibold text-sm text-red whitespace-nowrap">{t('today.openChat')} →</span>
        </button>
      )}

      {data.todays.length > 0 ? (
        <section className="space-y-4" aria-label={t('today.title')}>
          {allDone && (
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--st-done)]">
              <IconCheck width={18} height={18} /> {t('today.allDone')}
            </p>
          )}
          {data.todays.map((s) => renderSession(s))}
        </section>
      ) : (
        <section className="bg-surface border border-mist rounded-xl p-6 text-center">
          <h2 className="font-display text-2xl text-navy">{t('today.rest')}</h2>
          <p className="text-sm text-slate mt-1">{t('today.restBody')}</p>
        </section>
      )}

      {importedToday.length > 0 && <section className="space-y-3" aria-label={t('intervals.imported')}>
        <h2 className="font-display text-xl text-navy">{t('intervals.unassignedTitle')}</h2>
        {importedToday.map((activity) => {
          const km = Number(activity.distance_m || 0) / 1000
          const minutes = Number(activity.moving_time_s || 0) / 60
          const attachableSessions = sessions.filter((session) => session.session_date === today && session.status !== 'saltado')
          return <article key={activity.provider_activity_id} className="bg-brand/10 border border-brand/50 rounded-xl p-4">
            <p className="font-mono text-[11px] uppercase text-navy-light">Intervals.icu · {activity.activity_type || t('intervals.run')}</p>
            <h3 className="font-display text-lg text-navy mt-1">{activity.activity_name || t('intervals.run')}</h3>
            <p className="text-sm text-ink mt-2">{[
              km > 0 ? `${km.toFixed(2)} km` : null,
              minutes > 0 ? `${Math.round(minutes)} min` : null,
              km > 0 && minutes > 0 ? formatPace(minutes, km) : null,
              activity.average_hr ? `${activity.average_hr} bpm` : null,
            ].filter(Boolean).join(' · ')}</p>
            <IntervalsActivityAnalysis activityId={activity.provider_activity_id} />
            {attachableSessions.length > 0 ? <AttachActivity activity={activity} sessions={attachableSessions} athleteId={athleteId} onChanged={onUpdated} /> : <p className="mt-3 text-xs text-slate">{t('intervals.noSessionsToAttach')}</p>}
          </article>
        })}
      </section>}

      <section className="rounded-xl border border-mist bg-surface p-4" aria-label={t('wellness.title')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="font-mono text-[11px] uppercase text-navy-light">{t('wellness.title')}</p>
            {wellnessSummary ? <p className="mt-1 text-xs text-slate">{t('wellness.lastUpdate', { date: new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(`${wellnessSummary.wellness_date}T12:00:00`)) })}</p> : <p className="mt-1 text-xs text-slate">{t('wellness.empty')}</p>}
          </div>
          {onNavigate && <button type="button" onClick={() => onNavigate('bienestar')} className="min-h-10 rounded-lg bg-bg-dim px-3 py-2 text-sm font-semibold text-navy hover:bg-brand/20">{t('wellness.viewDetails')}</button>}
        </div>
        {wellnessSummary && <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <span><strong className="font-semibold text-purple-700">{t('wellness.hrv')}:</strong> {wellnessSummary.hrv_rmssd != null ? `${wellnessSummary.hrv_rmssd} ms` : '—'}</span>
          <span><strong className="font-semibold text-red-600">{t('wellness.restingHr')}:</strong> {wellnessSummary.resting_hr != null ? `${wellnessSummary.resting_hr} bpm` : '—'}</span>
          <span><strong className="font-semibold text-blue-700">{t('wellness.sleep')}:</strong> {wellnessSummary.sleep_seconds != null ? `${Math.floor(wellnessSummary.sleep_seconds / 3600)} h ${Math.floor((wellnessSummary.sleep_seconds % 3600) / 60)} min` : '—'}</span>
        </div>}
      </section>

      {onNavigate && <button type="button" onClick={() => onNavigate('quedadas')} className="group w-full rounded-xl border border-brand/60 bg-brand/10 p-4 text-left transition hover:border-brand hover:bg-brand/20 sm:flex sm:items-center sm:justify-between sm:gap-4 sm:p-5">
        <span><span className="block font-display text-xl text-navy">{t('today.findGroup')}</span><span className="mt-1 block text-sm text-slate">{t('today.findGroupHelp')}</span></span>
        <span aria-hidden="true" className="mt-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-brand font-display text-xl text-navy transition group-hover:translate-x-1 sm:mt-0">→</span>
      </button>}

      {data.overdue.length > 0 && (
        <section className="space-y-3" aria-label={t('today.overdue')}>
          <div>
            <h2 className="font-display text-xl text-navy">{t('today.overdue')}</h2>
            <p className="text-xs text-slate">{t('today.overdueHelp')}</p>
          </div>
          {data.overdue.map((s) => renderSession(s, { showDate: true }))}
        </section>
      )}

      {data.next && (data.todays.length === 0 || allDone) && (
        <section className="space-y-3" aria-label={t('today.next')}>
          <h2 className="font-display text-xl text-navy">{t('today.next')}</h2>
          {renderSession(data.next, { showDate: true, quick: false })}
        </section>
      )}

      <section className="grid sm:grid-cols-2 gap-4" aria-label={t('today.week')}>
        <div className="bg-surface border border-mist rounded-xl p-4">
          <p className="font-mono text-[11px] uppercase text-navy-light">{t('today.week')}</p>
          <p className="font-display text-3xl text-navy mt-1">
            {data.week.done}<span className="text-slate text-xl"> / {data.week.total}</span>
          </p>
          <div className="mt-2 h-2 rounded-full bg-bg-dim overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-brand rounded-full transition-[width] duration-500" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-slate mt-2">
            {t('today.weekSessions', { done: data.week.done, total: data.week.total })} ·{' '}
            {t('today.weekKm', { done: Math.round(data.week.kmDone * 10) / 10, total: Math.round(data.week.km * 10) / 10 })}
          </p>
        </div>

        {raceName && (
          <div className="bg-navy-deep text-white rounded-xl p-4">
            <p className="font-mono text-[11px] uppercase text-navy-light">{t('today.race')}</p>
            <p className="font-display text-xl mt-1 leading-tight">{raceName}</p>
            {daysToRace !== null && (
              <p className="mt-2 text-sm text-white/80">
                {daysToRace === 0
                  ? t('today.raceToday')
                  : daysToRace > 0
                    ? t('today.daysToRace', { count: daysToRace })
                    : ''}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
