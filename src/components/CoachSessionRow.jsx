import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useAuth } from '../auth/AuthProvider'
import { suggestedSessionTypes } from '../lib/planGenerator'
import { toSafeHref } from '../lib/safeUrl'
import { disciplineName, findDiscipline } from '../lib/disciplines'
import { placementFor } from '../lib/dates'
import { cycleForDate } from '../lib/cycles'
import StatusBadge from './StatusBadge'
import CoachStatusControl from './CoachStatusControl'
import DisciplineFields from './DisciplineFields'
import StrengthExercises from './StrengthExercises'
import { ui } from '../ui/ui'
import { useT } from '../i18n'
import IntervalsSessionActivities from './IntervalsSessionActivities'
import { notifyPush } from '../lib/pushEvents'

// Fila de edición de una sesión (vista del entrenador). Movida desde
// CoachAthlete.jsx para poder usarla también desde el calendario; añade el
// campo «Fecha» (la que coloca la tarjeta en el calendario del atleta) y el
// botón «Guardar en biblioteca».
export default function CoachSessionRow({ session, athleteId, disciplines, intervalsActivities = [], mesocycles = [], planStart = null, onChanged, onSaveToLibrary, manualZones = {}, isReviewed = false, onReviewMarked }) {
  const t = useT()
  const { user } = useAuth()
  const [type, setType] = useState(session.session_type || '')
  const [description, setDescription] = useState(session.description || '')
  const [km, setKm] = useState(session.km_estimated ?? '')
  const [hrZoneTarget, setHrZoneTarget] = useState(session.hr_zone_target || '')
  const [disciplineId, setDisciplineId] = useState(session.discipline_id || '')
  const [durationPlanned, setDurationPlanned] = useState(session.duration_planned_min ?? '')
  const [metrics, setMetrics] = useState(session.metrics || {})
  const [date, setDate] = useState(session.session_date || '')
  const [saving, setSaving] = useState(false)
  const [evaluations, setEvaluations] = useState(null)
  const [showEval, setShowEval] = useState(false)
  const [reviewed, setReviewed] = useState(isReviewed)
  const [reviewSaving, setReviewSaving] = useState(false)

  useEffect(() => setReviewed(isReviewed), [isReviewed])

  const discipline = findDiscipline(disciplines, disciplineId)

  async function handleSave() {
    setSaving(true)
    // Si cambia la fecha, la sesión se recoloca: semana del plan, día de la
    // semana y mesociclo se recalculan a partir del día elegido.
    let placement = {}
    if (date && date !== session.session_date) {
      placement = placementFor(date, planStart, session)
      const meso = cycleForDate(mesocycles, date, planStart)
      if (meso) placement.mesocycle_id = meso.id
    } else if (!date && session.session_date) {
      placement = { session_date: null }
    }
    const { error } = await supabase
      .from('sessions')
      .update({
        ...placement,
        session_type: type,
        description,
        km_estimated: km === '' ? null : Number(km),
        hr_zone_target: hrZoneTarget || null,
        discipline_id: disciplineId || null,
        duration_planned_min: durationPlanned === '' ? null : Number(durationPlanned),
        metrics,
        updated_at: new Date().toISOString(),
      })
      .eq('id', session.id)
    setSaving(false)
    if (error) ui.error(error.message)
    else {
      notifyPush('session_changed', { athleteId, sessionId: session.id })
      onChanged()
    }
  }

  async function handleDelete() {
    if (!(await ui.confirm(t('csr.confirmDelete'), { danger: true, confirmLabel: t('c.delete') }))) return
    const { error } = await supabase.from('sessions').delete().eq('id', session.id)
    if (error) ui.error(error.message)
    else {
      notifyPush('session_cancelled', { athleteId, sessionId: session.id, sessionType: session.session_type })
      onChanged()
    }
  }

  async function loadEvaluations() {
    const { data } = await supabase
      .from('session_evaluations')
      .select('*')
      .eq('session_id', session.id)
      .order('created_at', { ascending: false })
    setEvaluations(data || [])
  }

  async function markReviewed() {
    if (!user?.id || reviewed || reviewSaving) return
    setReviewSaving(true)
    const { error } = await supabase.from('coach_session_reviews').upsert({
      session_id: session.id,
      coach_id: user.id,
      reviewed_at: new Date().toISOString(),
    }, { onConflict: 'session_id,coach_id' })
    setReviewSaving(false)
    if (error) {
      ui.error(error.message)
      return
    }
    setReviewed(true)
    onReviewMarked?.(session.id)
    notifyPush('session_reviewed', { athleteId, sessionId: session.id })
  }

  function toggleEval() {
    setShowEval((v) => !v)
    if (!evaluations) loadEvaluations()
  }

  return (
    <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <span className="font-mono text-xs text-slate">{t('common.day', { n: session.day_number })}</span>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          aria-label={t('csr.dateAria')}
          title={t('csr.dateTitle')}
          className="min-h-11 border border-mist rounded-sm px-2 py-2 text-sm bg-surface"
        />
        <select
          value={disciplineId}
          onChange={(e) => setDisciplineId(e.target.value)}
          className="min-h-11 max-w-full border border-mist rounded-sm px-2 py-2 text-sm bg-surface"
        >
          <option value="">{t('csr.discipline')}</option>
          {disciplines.map((d) => (
            <option key={d.id} value={d.id}>{disciplineName(d)}</option>
          ))}
        </select>
        <input
          type="number"
          value={durationPlanned}
          onChange={(e) => setDurationPlanned(e.target.value)}
          placeholder={t('csr.durationPh')}
          className="min-h-11 w-full max-w-44 border border-mist rounded-sm px-2 py-2 text-sm"
        />
        {session.session_load != null && (
          <span className="font-mono text-[11px] text-navy-light ml-auto">
            {t('csr.load', { load: Math.round(session.session_load), impact: Math.round(session.impact_load) })}
          </span>
        )}
      </div>

      {discipline && (
        <div className="mb-3">
          <DisciplineFields discipline={discipline} values={metrics} onChange={setMetrics} />
          {discipline.metrics_schema?.has_exercises && (
            <div className="mt-3">
              <StrengthExercises sessionId={session.id} />
            </div>
          )}
        </div>
      )}

      <div className="grid sm:grid-cols-12 gap-3 items-start">
        <div className="sm:col-span-4">
          <input
            list="session-types"
            value={type}
            onChange={(e) => setType(e.target.value)}
            placeholder={t('csr.typePh')}
            className="w-full border border-mist rounded-sm px-3 py-2 text-sm"
          />
          <datalist id="session-types">
            {suggestedSessionTypes(t).map((ty) => <option key={ty} value={ty} />)}
          </datalist>
        </div>

        <div className="sm:col-span-4">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('csr.descPh')}
            rows={2}
            className="w-full border border-mist rounded-sm px-3 py-2 text-sm resize-none"
          />
        </div>

        <div className="sm:col-span-1">
          <input
            type="number"
            step="0.1"
            value={km}
            onChange={(e) => setKm(e.target.value)}
            placeholder="Km"
            className="w-full border border-mist rounded-sm px-2 py-2 text-sm"
          />
        </div>

        {discipline?.code === 'running' && <div className="sm:col-span-2">
          <label className="mb-1 block font-mono text-[10px] uppercase text-slate">{t('zones.title')}</label>
          <select value={hrZoneTarget} onChange={(e) => setHrZoneTarget(e.target.value)} className="w-full border border-mist rounded-sm bg-surface px-2 py-2 text-sm">
            <option value="">{t('coach.noHrTarget')}</option>
            {!Object.keys(manualZones).length && <option value="" disabled>{t('coach.defineZonesFirst')}</option>}
            {['Z1','Z2','Z3','Z4','Z5'].filter((zone) => manualZones[zone] || zone === hrZoneTarget).map((zone) => <option key={zone} value={zone}>{zone}{manualZones[zone] ? ` · ${manualZones[zone].lo}–${manualZones[zone].hi} bpm` : ` · ${t('zones.missing')}`}</option>)}
          </select>
        </div>}

        <div className="sm:col-span-2 flex flex-col items-end gap-1.5">
          <button
            onClick={handleSave}
            disabled={saving}
            className="min-h-11 text-sm font-semibold text-white bg-primary hover:bg-primary-hover px-4 py-2 rounded-lg disabled:opacity-60 w-full sm:w-auto"
          >
            {saving ? t('common.saving') : t('common.save')}
          </button>
          {onSaveToLibrary && (
            <button type="button" onClick={() => onSaveToLibrary(session)} className="text-xs font-semibold text-navy hover:text-red">
              {t('csr.toLibrary')}
            </button>
          )}
          <button onClick={handleDelete} className="text-xs text-red hover:text-red-deep">
            {t('c.delete')}
          </button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-3 pl-0 sm:pl-[calc(8.3%)]">
        <StatusBadge status={session.status} />
        {session.status === 'completado' && (
          <button
            type="button"
            onClick={markReviewed}
            disabled={reviewed || reviewSaving}
            className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${reviewed ? 'border-brand/40 bg-brand/10 text-navy' : 'border-mist bg-white text-navy hover:border-brand hover:bg-brand/10'} disabled:cursor-default`}
          >
            {reviewed ? t('coach.reviewed') : reviewSaving ? t('common.saving') : t('coach.markReviewed')}
          </button>
        )}
        <CoachStatusControl session={session} onChanged={onChanged} />
        {session.hr_zone_target && <span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">{session.hr_zone_target}{manualZones[session.hr_zone_target] ? ` · ${manualZones[session.hr_zone_target].lo}–${manualZones[session.hr_zone_target].hi} bpm` : ''}</span>}
        {toSafeHref(session.link_url) && (
          <a href={toSafeHref(session.link_url)} target="_blank" rel="noreferrer" className="text-xs text-navy underline underline-offset-2">
            {t('csr.viewTraining')}
          </a>
        )}
        {session.athlete_notes && <span className="text-xs text-slate italic">"{session.athlete_notes}"</span>}
        <button onClick={toggleEval} className="text-xs font-semibold text-red hover:text-red-deep ml-auto">
          {showEval ? t('csr.hideEval') : t('csr.eval')}
        </button>
      </div>

      {intervalsActivities.length > 0 && <div className="mt-3 rounded-lg border border-brand/50 bg-brand/10 p-3 sm:ml-[8.3%]">
        <p className="font-mono text-[11px] font-semibold uppercase text-navy">{t('intervals.synced')}</p>
        <p className="mt-1 text-sm text-ink">{[
          session.distance_actual_km != null ? `${Number(session.distance_actual_km).toFixed(2)} km` : null,
          session.duration_actual_min != null ? `${Math.round(session.duration_actual_min)} min` : null,
          session.avg_hr_actual != null ? `${session.avg_hr_actual} bpm` : null,
        ].filter(Boolean).join(' · ') || t('intervals.run')}</p>
        <IntervalsSessionActivities activities={intervalsActivities} sessionId={session.id} athleteId={athleteId} />
      </div>}

      {showEval && <EvaluationBox sessionId={session.id} evaluations={evaluations} onAdded={loadEvaluations} />}
    </div>
  )
}

export function EvaluationBox({ sessionId, evaluations, onAdded }) {
  const t = useT()
  const { user } = useAuth()
  const [rating, setRating] = useState(3)
  const [comment, setComment] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleAdd() {
    setSaving(true)
    const { data: evaluation, error } = await supabase.from('session_evaluations').insert({
      session_id: sessionId,
      coach_id: user.id,
      rating: Number(rating),
      comment,
    }).select('id').single()
    setSaving(false)
    if (error) {
      ui.error(error.message)
      return
    }
    setComment('')
    if (evaluation?.id) {
      supabase.functions.invoke('send-push', { body: { kind: 'evaluation', evaluationId: evaluation.id } }).then(({ error: pushError }) => {
        if (pushError) console.info('Evaluation push could not be sent:', pushError.message)
      }).catch((pushError) => console.info('Evaluation push could not be sent:', pushError.message))
    }
    onAdded()
  }

  return (
    <div className="mt-3 bg-bg-dim rounded-sm p-4 space-y-3">
      {evaluations === null ? (
        <p className="text-xs text-slate">{t('csr.loadingEvals')}</p>
      ) : evaluations.length === 0 ? (
        <p className="text-xs text-slate">{t('csr.noEvals')}</p>
      ) : (
        <div className="space-y-2">
          {evaluations.map((ev) => (
            <div key={ev.id} className="text-sm">
              <span className="font-mono text-xs text-navy-light">{'★'.repeat(ev.rating)}{'☆'.repeat(5 - ev.rating)}</span>
              <p className="text-slate">{ev.comment}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center">
        <select value={rating} onChange={(e) => setRating(e.target.value)} className="border border-mist rounded-sm px-2 py-1.5 text-sm">
          {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} ★</option>)}
        </select>
        <input
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={t('csr.commentPh')}
          className="flex-1 min-w-[180px] border border-mist rounded-sm px-3 py-1.5 text-sm"
        />
        <button
          onClick={handleAdd}
          disabled={saving || !comment}
          className="text-xs font-semibold text-white bg-brand hover:bg-brand-deep px-3 py-1.5 rounded-sm disabled:opacity-60"
        >
          {t('csr.addEval')}
        </button>
      </div>
    </div>
  )
}

