import { useEffect, useMemo, useState } from 'react'
import SessionCard from './SessionCard'
import { tr, useT } from '../i18n'
import CalendarToolbar from './calendar/CalendarToolbar'
import MonthGrid from './calendar/MonthGrid'
import SessionChip from './calendar/SessionChip'
import useToday from './calendar/useToday'
import { disciplineName, findDiscipline } from '../lib/disciplines'
import { disciplineColor } from '../lib/disciplineColors'
import { sessionKm } from '../lib/stats'
import { cycleForDate } from '../lib/cycles'
import {
  WEEKDAY_SHORT,
  addDays,
  dayNumber,
  longDayTitle,
  mondayOf,
  monthTitle,
  parseISO,
  shortDate,
  monthShort,
  toISO,
  weekDays,
  weekNumberFor,
  weekRangeTitle,
} from '../lib/dates'

const VIEWS = [
  { id: 'week', key: 'cal.week' },
  { id: 'month', key: 'cal.month' },
]
const VIEW_KEY = 'xr.calendar.view'

function readView() {
  try {
    const v = window.localStorage.getItem(VIEW_KEY)
    return v === 'month' || v === 'week' ? v : 'week'
  } catch {
    return 'week'
  }
}

function sortSessions(list) {
  return [...list].sort(
    (a, b) => (a.block_order || 1) - (b.block_order || 1) || (a.day_number || 0) - (b.day_number || 0) || String(a.created_at || '').localeCompare(String(b.created_at || ''))
  )
}

// Calendario dinámico del atleta. Sustituye a la lista estática de semanas:
// las sesiones se colocan en el día que les asignó el entrenador y las TARJETAS
// de actividad son exactamente las de siempre (SessionCard = la antigua
// SessionRow, sin cambios). Solo cambia el contenedor.
export default function AthleteCalendar({
  plan,
  sessions,
  intervalsActivities = [],
  mesocycles,
  disciplines,
  evaluationsBySession,
  milestones,
  manualZones = {},
  onUpdated,
  onProposeSession,
}) {
  const t = useT()
  const today = useToday()
  const [view, setView] = useState(readView)
  const [cursor, setCursor] = useState(() => today)
  const [selectedDay, setSelectedDay] = useState(() => view === 'month' ? today : null)

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_KEY, view)
    } catch {
      /* sin almacenamiento: se ignora */
    }
  }, [view])

  const planStart = plan?.start_date || null

  const byDate = useMemo(() => {
    const map = new Map()
    sessions.forEach((s) => {
      if (!s.session_date) return
      if (!map.has(s.session_date)) map.set(s.session_date, [])
      map.get(s.session_date).push(s)
    })
    map.forEach((list, key) => map.set(key, sortSessions(list)))
    return map
  }, [sessions])

  const undated = useMemo(() => sortSessions(sessions.filter((s) => !s.session_date)), [sessions])

  // Hitos del plan y fecha de la prueba, por día.
  const eventsByDate = useMemo(() => {
    const map = new Map()
    const push = (iso, ev) => {
      if (!iso) return
      const key = String(iso).slice(0, 10)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(ev)
    }
    milestones.forEach((m) => push(m.event_date, { id: m.id, title: m.title, kind: 'hito' }))
    if (plan?.race_date) {
      push(plan.race_date, { id: 'race', title: plan.races?.name || plan.custom_race_name || tr('today.race'), kind: 'prueba' })
    }
    return map
  }, [milestones, plan])

  const usedDisciplines = useMemo(() => {
    const ids = new Set(sessions.map((s) => s.discipline_id).filter(Boolean))
    return disciplines.filter((d) => ids.has(d.id))
  }, [sessions, disciplines])

  const weekMonday = mondayOf(cursor)
  const monthStart = toISO(new Date(Date.UTC(parseISO(cursor).getUTCFullYear(), parseISO(cursor).getUTCMonth(), 1)))

  function go(delta) {
    if (view === 'week') setCursor(addDays(weekMonday, delta * 7))
    else {
      const d = parseISO(monthStart)
      setCursor(toISO(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta, 1))))
      setSelectedDay(null)
    }
  }

  function goToday() {
    setCursor(today)
    if (view === 'month') setSelectedDay(today)
  }

  function changeView(next) {
    if (next === view) return
    if (next === 'week' && selectedDay) setCursor(selectedDay)
    if (next === 'month' && !selectedDay) setSelectedDay(today)
    setView(next)
  }

  const isCurrentPeriod = view === 'week' ? weekMonday === mondayOf(today) : monthStart.slice(0, 7) === today.slice(0, 7)
  const isCurrentWeek = weekMonday === mondayOf(today)

  const title = view === 'week' ? weekRangeTitle(weekMonday) : monthTitle(monthStart)
  const midWeek = addDays(weekMonday, 3)
  const planWeek = planStart ? weekNumberFor(weekMonday, planStart) : null
  const meso = view === 'week' ? cycleForDate(mesocycles, midWeek, planStart) : cycleForDate(mesocycles, today, planStart)
  const subtitle =
    view === 'week'
      ? [planWeek && planWeek >= 1 ? t('cal.weekOfPlan', { n: planWeek }) : null, meso?.name].filter(Boolean).join(' · ')
      : meso
        ? t('cal.now', { name: meso.name })
        : ''

  function renderCards(list) {
    return (
      <div className="divide-y divide-mist">
        {list.map((s) => (
          <div key={s.id}>
            <SessionCard
              session={s}
              discipline={findDiscipline(disciplines, s.discipline_id)}
              evaluations={evaluationsBySession[s.id] || []}
              onUpdated={onUpdated}
              manualZones={manualZones}
              intervalsActivities={intervalsActivities.filter((activity) => activity.session_id === s.id)}
            />
            {onProposeSession && s.session_date >= today && s.status === 'pendiente' && <div className="border-t border-mist bg-bg-dim px-4 py-2">
              <button type="button" onClick={() => onProposeSession(s)} className="inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-xs font-bold text-navy transition hover:bg-brand/20">
                <span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full bg-brand text-[11px]">+</span>{t('cal.proposeGroup')}
              </button>
            </div>}
          </div>
        ))}
      </div>
    )
  }

  function renderEvents(iso) {
    const list = eventsByDate.get(iso)
    if (!list) return null
    return list.map((ev) => (
      <span
        key={ev.id}
        title={ev.title}
        className="inline-block max-w-full truncate rounded-sm bg-red/10 text-red-deep px-1.5 py-0.5 font-mono text-[10px] sm:text-[10px]"
      >
        {ev.kind === 'prueba' ? t('cal.event.race') : t('cal.event.milestone')}: {ev.title}
      </span>
    ))
  }

  // ---------------- Vista SEMANA ----------------
  function renderWeek() {
    const days = weekDays(weekMonday)
    const items = days.flatMap((d) => byDate.get(d) || [])
    const done = items.filter((s) => s.status === 'completado').length
    const km = items.reduce((t, s) => t + sessionKm(s), 0)
    const previousDays = isCurrentWeek ? days.map((iso, i) => ({ iso, i })).filter(({ iso }) => iso < today) : []
    const upcomingDays = isCurrentWeek ? days.map((iso, i) => ({ iso, i })).filter(({ iso }) => iso >= today) : days.map((iso, i) => ({ iso, i }))
    const previousSessions = previousDays.reduce((count, { iso }) => count + (byDate.get(iso) || []).length, 0)
    const previousDone = previousDays.reduce((count, { iso }) => count + (byDate.get(iso) || []).filter((s) => s.status === 'completado').length, 0)

    const renderDay = ({ iso, i }) => {
      const list = byDate.get(iso) || []
      const isToday = iso === today
      const past = iso < today
      return (
        <section
          id={`athlete-calendar-day-${iso}`}
          key={iso}
          aria-label={longDayTitle(iso)}
          className={`grid grid-cols-[64px_minmax(0,1fr)] sm:grid-cols-[96px_minmax(0,1fr)] border-t border-mist ${isToday ? 'bg-red/[0.04]' : ''}`}
        >
          <div className={`px-2 sm:px-3 py-3 border-r border-mist text-center ${isToday ? 'border-r-2 border-r-red' : ''}`}>
            <p className="font-mono text-[11px] text-slate uppercase">{WEEKDAY_SHORT[i]}</p>
            <p className={`mx-auto mt-1 inline-flex items-center justify-center min-w-[32px] h-8 px-1 rounded-full font-display text-lg ${isToday ? 'bg-brand text-white' : past ? 'text-slate' : 'text-navy'}`}>
              {dayNumber(iso)}
            </p>
            {(dayNumber(iso) === 1 || i === 0) && <p className="font-mono text-[10px] text-navy-light uppercase mt-0.5">{monthShort(iso)}</p>}
          </div>
          <div className="min-w-0">
            {eventsByDate.has(iso) && <div className="px-5 pt-3 flex flex-wrap gap-1">{renderEvents(iso)}</div>}
            {list.length > 0 ? renderCards(list) : <p className={`px-5 py-4 text-xs italic ${past ? 'text-slate/60' : 'text-slate'}`}>{t('cal.noTraining')}</p>}
          </div>
        </section>
      )
    }

    return (
      <div className="bg-surface border border-mist rounded-sm overflow-hidden">
        <div className="bg-bg-dim px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg text-navy">
            {planWeek && planWeek >= 1 ? t('cal.weekN', { n: planWeek }) : t('cal.week')}
          </h3>
          <span className="font-mono text-[11px] text-slate">
            {t('cal.sessionsCount', { done, total: items.length, km: Math.round(km * 10) / 10 })}
          </span>
        </div>
        {previousDays.length > 0 && <details className="border-t border-mist">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate hover:bg-bg-dim">
            {t('cal.previousDays', { count: previousDays.length, sessions: previousSessions, done: previousDone })}
          </summary>
          {previousDays.map(renderDay)}
        </details>}
        {upcomingDays.map(renderDay)}
      </div>
    )
  }

  // ---------------- Vista MES ----------------
  function renderMonth() {
    const dayList = selectedDay ? byDate.get(selectedDay) || [] : []
    return (
      <div className="space-y-4">
        <MonthGrid
          cursor={monthStart}
          today={today}
          planStart={planStart}
          selectedDay={selectedDay}
          onSelectDay={(iso) => setSelectedDay(iso === selectedDay ? null : iso)}
          renderDay={(iso) => {
            const list = byDate.get(iso) || []
            const shown = list.slice(0, 3)
            return (
              <>
                {renderEvents(iso)}
                {shown.map((s) => {
                  const d = findDiscipline(disciplines, s.discipline_id)
                  return (
                    <SessionChip
                      key={s.id}
                      session={s}
                      discipline={d}
                      color={disciplineColor(d, disciplines)}
                      active={false}
                      onClick={() => setSelectedDay(iso)}
                    />
                  )
                })}
                {list.length > shown.length && (
                  <span className="font-mono text-[10px] text-slate">{t('cal.more', { n: list.length - shown.length })}</span>
                )}
              </>
            )
          }}
        />

        {selectedDay ? (
          <div className="bg-surface border border-mist rounded-sm overflow-hidden">
            <div className="bg-bg-dim px-5 py-3 flex items-center justify-between gap-2">
              <h3 className="font-display text-lg text-navy">{longDayTitle(selectedDay)}</h3>
              <button type="button" onClick={() => setSelectedDay(null)} className="text-xs font-semibold text-slate hover:text-red">
                {t('common.close')}
              </button>
            </div>
            {(eventsByDate.get(selectedDay) || []).length > 0 && (
              <div className="px-5 pt-3 flex flex-wrap gap-1">{renderEvents(selectedDay)}</div>
            )}
            {dayList.length > 0 ? (
              renderCards(dayList)
            ) : (
              <p className="px-5 py-5 text-sm text-slate">{t('cal.noneDay')}</p>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate">{t('cal.hint')}</p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <CalendarToolbar
        title={title}
        subtitle={subtitle}
        onPrev={() => go(-1)}
        onNext={() => go(1)}
        onToday={goToday}
        todayDisabled={isCurrentPeriod}
        view={view}
        views={VIEWS}
        onView={changeView}
      />

      {usedDisciplines.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label={t('cal.legend')}>
          {usedDisciplines.map((d) => (
            <li key={d.id} className="flex items-center gap-1.5 font-mono text-[11px] text-slate">
              <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: disciplineColor(d, disciplines) }} aria-hidden="true" />
              {disciplineName(d)}
            </li>
          ))}
        </ul>
      )}

      {view === 'week' ? renderWeek() : renderMonth()}

      {undated.length > 0 && (
        <div className="bg-surface border border-mist rounded-sm overflow-hidden">
          <div className="bg-bg-dim px-5 py-3">
            <h3 className="font-display text-lg text-navy">{t('cal.undated')}</h3>
            <p className="font-mono text-[11px] text-slate">{t('cal.undatedHelp')}</p>
          </div>
          {renderCards(undated)}
        </div>
      )}
    </div>
  )
}
