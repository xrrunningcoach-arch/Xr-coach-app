import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'

function defaultKey(mapName: string, legacyName: string) {
  try {
    const map = JSON.parse(Deno.env.get(mapName) || '{}')
    if (typeof map.default === 'string') return map.default
  } catch { /* legacy projects may not expose key maps */ }
  return Deno.env.get(legacyName) || ''
}

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const secretKey = defaultKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
  if (!secretKey || request.headers.get('apikey') !== secretKey) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: cors })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')
  const vapidSubject = Deno.env.get('VAPID_SUBJECT')
  if (!supabaseUrl || !vapidPublic || !vapidPrivate || !vapidSubject) return Response.json({ error: 'Push is not configured' }, { status: 500, headers: cors })

  const admin = createClient(supabaseUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const now = new Date()
  const { data: subscriptions, error } = await admin.from('push_subscriptions').select('user_id,endpoint,timezone,reminder_hour,hide_preview,subscription,notification_preferences')
  if (error) return Response.json({ error: 'Could not read subscriptions' }, { status: 500, headers: cors })
  const subscribedUsers = [...new Set((subscriptions || []).map((row) => row.user_id))]
  const { data: profiles } = subscribedUsers.length
    ? await admin.from('profiles').select('id,role').in('id', subscribedUsers)
    : { data: [] }
  const roleByUser = new Map((profiles || []).map((profile) => [profile.id, profile.role]))
  const { data: intervalConnections } = subscribedUsers.length
    ? await admin.from('intervals_connections').select('profile_id').in('profile_id', subscribedUsers)
    : { data: [] }
  const connectedIntervalsUsers = new Set((intervalConnections || []).map((row) => row.profile_id))
  const dueByAthlete = new Map<string, any[]>()
  for (const row of subscriptions || []) {
    const tz = row.timezone || 'Europe/Madrid'
    let parts: Record<string, string>
    try { parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((p) => [p.type, p.value])) }
    catch { continue }
    const reminderHour = String(row.reminder_hour ?? 8).padStart(2, '0')
    if (parts.hour !== reminderHour) continue
    const day = `${parts.year}-${parts.month}-${parts.day}`
    const current = dueByAthlete.get(row.user_id) || []
    current.push({ ...row, role: roleByUser.get(row.user_id), localDate: day, timezone: tz })
    dueByAthlete.set(row.user_id, current)
  }
  if (!dueByAthlete.size) return Response.json({ sent: 0 }, { headers: cors })

  const userIds = [...dueByAthlete.keys()]
  const { data: plans } = await admin.from('training_plans').select('id,athlete_id,coach_id,race_date,custom_race_name,races(name)').in('athlete_id', userIds).eq('status', 'active')
  const planIds = (plans || []).map((plan) => plan.id)
  const { data: sessions } = planIds.length
    ? await admin.from('sessions').select('id,plan_id,session_date,session_type,description,km_estimated,status').in('plan_id', planIds).eq('status', 'pendiente')
    : { data: [] }
  const planById = new Map((plans || []).map((plan) => [plan.id, plan]))
  let sent = 0
  let failed = 0
  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate)

  for (const session of sessions || []) {
    const plan = planById.get(session.plan_id)
    const user = plan?.athlete_id
    const rows = user ? (dueByAthlete.get(user) || []).filter((row) => row.localDate === session.session_date && row.notification_preferences?.workout_reminder !== false) : []
    if (!rows.length || !session.session_date) continue
    const sessionName = String(session.session_type || 'Entrenamiento').replace(/\s+/g, ' ').trim().slice(0, 70)
    const distance = session.km_estimated ? ` · ${session.km_estimated} km` : ''
    const description = String(session.description || '').replace(/\s+/g, ' ').trim().slice(0, 90)
    const body = `${sessionName}${distance}${description ? ` · ${description}` : ''}`
    const expiredEndpoints: string[] = []
    await Promise.all(rows.map(async (row) => {
      const { data: logged } = await admin.from('push_reminder_log').select('session_id').eq('user_id', user).eq('session_date', row.localDate).eq('session_id', session.id).eq('endpoint', row.endpoint).maybeSingle()
      if (logged) return
      const notification = JSON.stringify(row.hide_preview
        ? { title: 'XR Running Coach', body: 'Tienes un recordatorio de entrenamiento.', url: './#/atleta', tag: `xr-workout-${session.id}` }
        : { title: 'Tu entrenamiento de hoy', body, url: './#/atleta', tag: `xr-workout-${session.id}` })
      try {
        await webpush.sendNotification(row.subscription, notification, { TTL: 60 * 60 * 12 })
        sent += 1
        await admin.from('push_reminder_log').upsert({ user_id: user, session_date: row.localDate, session_id: session.id, endpoint: row.endpoint }, { onConflict: 'user_id,session_date,session_id,endpoint' })
      }
      catch (pushError) {
        const e = pushError as { statusCode?: number; message?: string }
        if (e.statusCode === 404 || e.statusCode === 410) expiredEndpoints.push(row.endpoint)
        else { failed += 1; console.error('Workout reminder delivery failed:', e.statusCode || e.message) }
      }
    }))
    if (expiredEndpoints.length) await admin.from('push_subscriptions').delete().eq('user_id', user).in('endpoint', expiredEndpoints)
  }

  // Avisa el día anterior solo a quien ya se ha apuntado (incluida la persona organizadora).
  const until = new Date(now.getTime() + 48 * 60 * 60 * 1000).toISOString()
  const { data: meetups } = await admin.from('meetups')
    .select('id,organizer_id,title,starts_at,place_name,status,meetup_participants(user_id)')
    .eq('status', 'open').gte('starts_at', now.toISOString()).lte('starts_at', until)
  for (const meetup of meetups || []) {
    const attendeeIds = [...new Set([meetup.organizer_id, ...(meetup.meetup_participants || []).map((row: any) => row.user_id)].filter(Boolean))]
    for (const attendeeId of attendeeIds) {
      const dayRows = (dueByAthlete.get(attendeeId) || []).filter((row) => row.notification_preferences?.appointment_reminder !== false && (() => {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: row.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(meetup.starts_at)).map((p) => [p.type, p.value]))
        const tomorrow = new Date(`${row.localDate}T12:00:00.000Z`)
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
        return `${parts.year}-${parts.month}-${parts.day}` === tomorrow.toISOString().slice(0, 10)
      })())
      if (!dayRows.length) continue
      const expired: string[] = []
      await Promise.all(dayRows.map(async (row) => {
        const { data: logged } = await admin.from('push_meetup_reminder_log').select('meetup_id').eq('user_id', attendeeId).eq('meetup_id', meetup.id).eq('endpoint', row.endpoint).maybeSingle()
        if (logged) return
        try {
          const when = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: row.timezone }).format(new Date(meetup.starts_at))
          const place = String(meetup.place_name || '').replace(/\s+/g, ' ').trim().slice(0, 70)
          const body = `${when}${place ? ` · ${place}` : ''}`
          const notification = JSON.stringify(row.hide_preview
            ? { title: 'XR Running Coach', body: 'Tienes un recordatorio de quedada.', url: './#/', tag: `xr-meetup-reminder-${meetup.id}` }
            : { title: `Mañana: ${String(meetup.title || 'quedada').slice(0, 70)}`, body, url: './#/', tag: `xr-meetup-reminder-${meetup.id}` })
          await webpush.sendNotification(row.subscription, notification, { TTL: 60 * 60 * 12 })
          await admin.from('push_meetup_reminder_log').upsert({ user_id: attendeeId, meetup_id: meetup.id, endpoint: row.endpoint }, { onConflict: 'user_id,meetup_id,endpoint' })
        } catch (pushError) {
          const e = pushError as { statusCode?: number; message?: string }
          if (e.statusCode === 404 || e.statusCode === 410) expired.push(row.endpoint)
          else { failed += 1; console.error('Meetup reminder delivery failed:', e.statusCode || e.message) }
        }
      }))
      if (expired.length) await admin.from('push_subscriptions').delete().eq('user_id', attendeeId).in('endpoint', expired)
    }
  }

  // Reminder for a missing daily wellness record, sent at the same local hour
  // as the athlete's workout reminder and deduplicated per device and date.
  for (const [userId, rows] of dueByAthlete.entries()) {
    for (const row of rows) {
      if (row.role !== 'athlete' || !connectedIntervalsUsers.has(userId)) continue
      if (row.notification_preferences?.wellness_reminder === false) continue
      const [{ data: wellness }, { data: logged }] = await Promise.all([
        admin.from('intervals_wellness').select('wellness_date').eq('profile_id', userId).eq('wellness_date', row.localDate).maybeSingle(),
        admin.from('push_wellness_reminder_log').select('session_date').eq('user_id', userId).eq('session_date', row.localDate).eq('endpoint', row.endpoint).maybeSingle(),
      ])
      if (wellness || logged) continue
      const notification = JSON.stringify(row.hide_preview
        ? { title: 'XR Running Coach', body: 'Recuerda completar tu bienestar diario.', url: './#/atleta', tag: `xr-wellness-reminder-${row.localDate}` }
        : { title: 'Completa tu bienestar de hoy', body: 'Registra o sincroniza tus datos de recuperación para que tu entrenador pueda seguir tu evolución.', url: './#/atleta', tag: `xr-wellness-reminder-${row.localDate}` })
      try {
        await webpush.sendNotification(row.subscription, notification, { TTL: 60 * 60 * 12 })
        sent += 1
        await admin.from('push_wellness_reminder_log').upsert({ user_id: userId, session_date: row.localDate, endpoint: row.endpoint }, { onConflict: 'user_id,session_date,endpoint' })
      } catch (pushError) {
        const e = pushError as { statusCode?: number; message?: string }
        if (e.statusCode === 404 || e.statusCode === 410) await admin.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', row.endpoint)
        else { failed += 1; console.error('Wellness reminder delivery failed:', e.statusCode || e.message) }
      }
    }
  }

  // Seven-day and one-day notices for races, milestones, tests and marks.
  const goalDateLimit = new Date(now.getTime() + 9 * 86400000).toISOString().slice(0, 10)
  const [{ data: milestones }, { data: tests }] = planIds.length ? await Promise.all([
    admin.from('milestones').select('id,plan_id,event_date,title').in('plan_id', planIds).lte('event_date', goalDateLimit),
    admin.from('tests').select('id,plan_id,test_date,test_type,block_label').in('plan_id', planIds).lte('test_date', goalDateLimit),
  ]) : [{ data: [] }, { data: [] }]
  const goalsByPlan = new Map<string, any[]>()
  for (const plan of plans || []) {
    const list = goalsByPlan.get(plan.id) || []
    if (plan.race_date) list.push({ id: `race-${plan.id}`, date: plan.race_date, title: plan.races?.name || plan.custom_race_name || 'Carrera' })
    goalsByPlan.set(plan.id, list)
  }
  for (const milestone of milestones || []) {
    const list = goalsByPlan.get(milestone.plan_id) || []
    list.push({ id: `milestone-${milestone.id}`, date: milestone.event_date, title: milestone.title || 'Objetivo' })
    goalsByPlan.set(milestone.plan_id, list)
  }
  for (const test of tests || []) {
    const list = goalsByPlan.get(test.plan_id) || []
    list.push({ id: `test-${test.id}`, date: test.test_date, title: test.test_type || test.block_label || 'Prueba o marca' })
    goalsByPlan.set(test.plan_id, list)
  }
  const planByAthlete = new Map((plans || []).map((plan) => [plan.athlete_id, plan]))
  for (const [userId, rows] of dueByAthlete.entries()) {
    const plan = planByAthlete.get(userId)
    if (!plan) continue
    for (const row of rows) {
      if (row.notification_preferences?.goal_reminder === false) continue
      for (const goal of goalsByPlan.get(plan.id) || []) {
        if (!goal.date) continue
        const delta = Math.round((Date.parse(`${goal.date}T00:00:00Z`) - Date.parse(`${row.localDate}T00:00:00Z`)) / 86400000)
        if (delta !== 7 && delta !== 1) continue
        const { data: logged } = await admin.from('push_goal_reminder_log').select('goal_id').eq('user_id', userId).eq('reminder_date', row.localDate).eq('goal_id', goal.id).eq('endpoint', row.endpoint).maybeSingle()
        if (logged) continue
        const notification = JSON.stringify(row.hide_preview
          ? { title: 'XR Running Coach', body: 'Se acerca uno de tus objetivos.', url: './#/atleta', tag: `xr-goal-${goal.id}-${delta}` }
          : { title: delta === 1 ? 'Mañana tienes un objetivo' : 'Objetivo dentro de una semana', body: `${goal.title} · ${goal.date}`, url: './#/atleta', tag: `xr-goal-${goal.id}-${delta}` })
        try {
          await webpush.sendNotification(row.subscription, notification, { TTL: 60 * 60 * 12 })
          sent += 1
          await admin.from('push_goal_reminder_log').upsert({ user_id: userId, reminder_date: row.localDate, goal_id: goal.id, endpoint: row.endpoint }, { onConflict: 'user_id,reminder_date,goal_id,endpoint' })
        } catch (pushError) {
          const e = pushError as { statusCode?: number; message?: string }
          if (e.statusCode === 404 || e.statusCode === 410) await admin.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', row.endpoint)
          else { failed += 1; console.error('Goal reminder delivery failed:', e.statusCode || e.message) }
        }
      }
    }
  }
  return Response.json({ sent, failed }, { status: failed ? 502 : 200, headers: cors })
})
