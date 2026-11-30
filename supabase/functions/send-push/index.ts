import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function readDefaultKey(mapName: string, legacyName: string) {
  const rawMap = Deno.env.get(mapName)
  if (rawMap) {
    try {
      const keys = JSON.parse(rawMap)
      if (typeof keys?.default === 'string' && keys.default) return keys.default
      console.error(`${mapName} is present but has no default key`)
    } catch (error) {
      console.error(`${mapName} is not valid JSON:`, error instanceof Error ? error.message : 'invalid JSON')
    }
  }
  return Deno.env.get(legacyName)
}

const clipped = (value: unknown, max = 120) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max)
const dateTime = (value: string) => new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid' }).format(new Date(value))

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: corsHeaders })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = readDefaultKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
  const serviceKey = readDefaultKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')
  const vapidSubject = Deno.env.get('VAPID_SUBJECT')
  const missingRuntime = [!supabaseUrl && 'SUPABASE_URL', !anonKey && 'SUPABASE_PUBLISHABLE_KEYS/default', !serviceKey && 'SUPABASE_SECRET_KEYS/default'].filter(Boolean)
  if (missingRuntime.length) {
    console.error('Push server runtime configuration missing:', missingRuntime)
    return Response.json({ error: 'Push server is not configured' }, { status: 500, headers: corsHeaders })
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: corsHeaders })
  const payload = await request.json().catch(() => null)
  const admin = createClient(supabaseUrl!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } })
  const internal = authorization === `Bearer ${serviceKey}`
  let userId: string | null = null
  let sender: any = null
  let profile: any = null
  if (!internal) {
    const userClient = createClient(supabaseUrl!, anonKey!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authorization } } })
    const { data: { user }, error: authError } = await userClient.auth.getUser()
    if (authError || !user) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: corsHeaders })
    userId = user.id
    const [{ data: senderRow }, { data: profileRow }] = await Promise.all([
      admin.from('profiles').select('id,role,full_name,coach_id').eq('id', user.id).maybeSingle(),
      admin.from('social_profiles').select('community_id,display_name,is_active').eq('user_id', user.id).maybeSingle(),
    ])
    sender = senderRow
    profile = profileRow
    if (!sender) return Response.json({ error: 'Profile not found' }, { status: 403, headers: corsHeaders })
  }

  let title = ''
  let body = ''
  let tag = ''
  let url = './'
  let recipientIds: string[] = []
  const recipientCategories: Record<string, string[]> = {}
  let eventKey: string | null = null
  const kind = payload?.kind || 'chat'
  const actorId = userId || ''

  if (kind === 'chat') {
    const messageId = payload?.messageId
    if (typeof messageId !== 'string') return Response.json({ error: 'messageId is required' }, { status: 400, headers: corsHeaders })
    const { data: message, error } = await admin.from('messages').select('id,athlete_id,sender_id,body').eq('id', messageId).maybeSingle()
    if (error || !message || message.sender_id !== actorId) return Response.json({ error: 'Message not found or not owned by sender' }, { status: 403, headers: corsHeaders })
    if (sender.role === 'athlete' && message.athlete_id === actorId) recipientIds = sender.coach_id ? [sender.coach_id] : []
    else if (sender.role === 'coach') {
      const { data: athlete } = await admin.from('profiles').select('id,coach_id').eq('id', message.athlete_id).maybeSingle()
      if (athlete?.coach_id === actorId) recipientIds = [athlete.id]
    }
    title = sender.role === 'athlete' ? `Mensaje de ${sender.full_name || 'tu atleta'}` : `Mensaje de ${sender.full_name || 'tu entrenador'}`
    body = clipped(message.body) || 'Tienes un mensaje nuevo.'
    tag = `xr-chat-${message.athlete_id}`
    url = sender.role === 'athlete' ? `./#/coach/atleta/${message.athlete_id}` : './#/atleta'
    for (const recipientId of recipientIds) recipientCategories[recipientId] = ['new_message']
  } else if (kind === 'evaluation') {
    const evaluationId = payload?.evaluationId
    if (typeof evaluationId !== 'string' || sender.role !== 'coach') return Response.json({ error: 'Invalid evaluation request' }, { status: 400, headers: corsHeaders })
    const { data: evaluation } = await admin.from('session_evaluations').select('id,session_id,coach_id,rating,comment').eq('id', evaluationId).maybeSingle()
    if (!evaluation || evaluation.coach_id !== actorId) return Response.json({ error: 'Evaluation not found or not owned by sender' }, { status: 403, headers: corsHeaders })
    const { data: session } = await admin.from('sessions').select('id,plan_id,session_type,session_date').eq('id', evaluation.session_id).maybeSingle()
    if (!session) return Response.json({ error: 'Session not found' }, { status: 404, headers: corsHeaders })
    const { data: plan } = await admin.from('training_plans').select('athlete_id,coach_id').eq('id', session.plan_id).maybeSingle()
    if (!plan || plan.coach_id !== actorId) return Response.json({ error: 'Not authorized for this athlete' }, { status: 403, headers: corsHeaders })
    recipientIds = [plan.athlete_id]
    recipientCategories[plan.athlete_id] = ['coach_feedback']
    title = 'Nueva valoración de tu entrenador'
    body = [session.session_type, evaluation.rating ? `${evaluation.rating}/5` : null, clipped(evaluation.comment)].filter(Boolean).join(' · ') || 'Tu entrenador ha valorado un entrenamiento.'
    tag = `xr-evaluation-${evaluation.id}`
    url = './#/atleta'
  } else if (kind === 'session_created' || kind === 'session_changed' || kind === 'session_cancelled' || kind === 'session_reviewed' || kind === 'plan_updated') {
    if (!sender || sender.role !== 'coach') return Response.json({ error: 'Coach account required' }, { status: 403, headers: corsHeaders })
    const athleteId = String(payload?.athleteId || '')
    if (!athleteId) return Response.json({ error: 'athleteId is required' }, { status: 400, headers: corsHeaders })
    const { data: athlete } = await admin.from('profiles').select('id,coach_id,full_name').eq('id', athleteId).eq('role', 'athlete').maybeSingle()
    if (!athlete || athlete.coach_id !== actorId) return Response.json({ error: 'Not authorized for this athlete' }, { status: 403, headers: corsHeaders })
    let session: any = null
    if (kind !== 'plan_updated' && kind !== 'session_cancelled') {
      if (typeof payload?.sessionId !== 'string') return Response.json({ error: 'sessionId is required' }, { status: 400, headers: corsHeaders })
      const { data } = await admin.from('sessions').select('id,plan_id,session_type,session_date').eq('id', payload.sessionId).maybeSingle()
      session = data
      if (!session) return Response.json({ error: 'Session not found' }, { status: 404, headers: corsHeaders })
      const { data: plan } = await admin.from('training_plans').select('athlete_id,coach_id').eq('id', session.plan_id).maybeSingle()
      if (plan?.athlete_id !== athleteId || plan?.coach_id !== actorId) return Response.json({ error: 'Session is not assigned to this athlete' }, { status: 403, headers: corsHeaders })
    }
    recipientIds = [athleteId]
    recipientCategories[athleteId] = [kind === 'session_created' ? 'workout_new' : kind === 'session_reviewed' ? 'session_reviewed' : kind === 'plan_updated' ? 'plan_updated' : 'workout_changed']
    const sessionName = clipped(session?.session_type || payload?.sessionType || 'entrenamiento', 70)
    if (kind === 'session_created') { title = 'Nuevo entrenamiento planificado'; body = `${sessionName}${session?.session_date ? ` · ${session.session_date}` : ''}` }
    else if (kind === 'session_changed') { title = 'Tu entrenamiento ha cambiado'; body = `${sessionName}${session?.session_date ? ` · ${session.session_date}` : ''}` }
    else if (kind === 'session_cancelled') { title = 'Entrenamiento cancelado'; body = clipped(payload?.sessionType || 'Tu entrenador ha quitado un entrenamiento de tu plan.') }
    else if (kind === 'session_reviewed') { title = 'Entrenamiento revisado'; body = `Tu entrenador ha revisado ${sessionName}.` }
    else { title = 'Tu plan de entrenamiento se ha actualizado'; body = clipped(payload?.message || 'Abre XR para consultar los cambios.') }
    tag = `xr-${kind}-${payload?.sessionId || athleteId}-${Date.now()}`
    url = './#/atleta'
    eventKey = payload?.eventKey || null
  } else if (kind === 'session_completed' || kind === 'session_skipped') {
    if (!sender || sender.role !== 'athlete' || typeof payload?.sessionId !== 'string') return Response.json({ error: 'Athlete session is required' }, { status: 403, headers: corsHeaders })
    const { data: session } = await admin.from('sessions').select('id,plan_id,session_type,session_date').eq('id', payload.sessionId).maybeSingle()
    if (!session) return Response.json({ error: 'Session not found' }, { status: 404, headers: corsHeaders })
    const { data: plan } = await admin.from('training_plans').select('athlete_id').eq('id', session.plan_id).maybeSingle()
    if (plan?.athlete_id !== actorId) return Response.json({ error: 'Session is not yours' }, { status: 403, headers: corsHeaders })
    const { data: athlete } = await admin.from('profiles').select('coach_id').eq('id', actorId).maybeSingle()
    recipientIds = athlete?.coach_id ? [athlete.coach_id] : []
    recipientCategories[athlete?.coach_id || ''] = kind === 'session_completed'
      ? ['athlete_completed', 'pending_review']
      : ['athlete_skipped', 'athlete_workout_changed']
    title = kind === 'session_completed' ? 'Entrenamiento completado, pendiente de revisar' : 'Entrenamiento omitido'
    body = `${clipped(session.session_type || 'Entrenamiento')}${session.session_date ? ` · ${session.session_date}` : ''} · ${sender.full_name || 'Tu atleta'}`
    tag = `xr-${kind}-${session.id}`
    url = `./#/coach/atleta/${actorId}?review=${encodeURIComponent(session.id)}`
  } else if (kind === 'goal_updated') {
    if (!sender || sender.role !== 'athlete') return Response.json({ error: 'Athlete account required' }, { status: 403, headers: corsHeaders })
    const { data: athlete } = await admin.from('profiles').select('coach_id').eq('id', actorId).maybeSingle()
    recipientIds = athlete?.coach_id ? [athlete.coach_id] : []
    recipientCategories[athlete?.coach_id || ''] = ['athlete_goal_updated']
    title = 'Tu atleta ha actualizado sus objetivos'
    body = clipped(payload?.title || sender.full_name || 'Se han modificado objetivos, pruebas o marcas.')
    tag = `xr-goal-${payload?.eventKey || Date.now()}`
    url = `./#/coach/atleta/${actorId}`
    eventKey = payload?.eventKey || null
  } else if (kind === 'sync_failed') {
    if (!sender || sender.role !== 'athlete') return Response.json({ error: 'Athlete account required' }, { status: 403, headers: corsHeaders })
    const { data: athlete } = await admin.from('profiles').select('id,coach_id,full_name').eq('id', actorId).maybeSingle()
    recipientIds = [actorId, athlete?.coach_id].filter(Boolean) as string[]
    recipientCategories[actorId] = ['sync_failed']
    if (athlete?.coach_id) recipientCategories[athlete.coach_id] = ['athlete_sync_failed']
    title = 'No se pudo sincronizar con Intervals.icu'
    body = clipped(payload?.message || 'Comprueba la conexión y vuelve a intentarlo.')
    tag = `xr-sync-failed-${payload?.eventKey || Date.now()}`
    url = `./#/atleta`
    eventKey = payload?.eventKey || null
  } else if (kind === 'internal_activity_synced' || kind === 'internal_wellness_updated' || kind === 'internal_sync_failed') {
    if (!internal) return Response.json({ error: 'Internal authorization required' }, { status: 403, headers: corsHeaders })
    const athleteId = String(payload?.athleteId || '')
    if (!athleteId) return Response.json({ error: 'athleteId is required' }, { status: 400, headers: corsHeaders })
    const { data: athlete } = await admin.from('profiles').select('id,coach_id,full_name').eq('id', athleteId).eq('role', 'athlete').maybeSingle()
    if (!athlete) return Response.json({ error: 'Athlete not found' }, { status: 404, headers: corsHeaders })
    if (kind === 'internal_activity_synced') {
      const activityId = String(payload?.activityId || '')
      const { data: activity } = await admin.from('intervals_activities').select('provider_activity_id,session_id,activity_name,activity_type').eq('profile_id', athleteId).eq('provider_activity_id', activityId).maybeSingle()
      if (!activity?.session_id) return Response.json({ sent: 0, skipped: 'no matching session' }, { headers: corsHeaders })
      recipientIds = [athleteId, athlete.coach_id].filter(Boolean) as string[]
      recipientCategories[athleteId] = ['activity_synced']
      if (athlete.coach_id) recipientCategories[athlete.coach_id] = ['activity_synced']
      title = 'Entrenamiento sincronizado'
      body = clipped(activity.activity_name || activity.activity_type || 'Actividad vinculada al entrenamiento diario')
      tag = `xr-activity-${activity.provider_activity_id}`
      url = `./#/coach/atleta/${athleteId}?review=${encodeURIComponent(activity.session_id)}`
      eventKey = `intervals-activity-${activity.provider_activity_id}`
    } else if (kind === 'internal_wellness_updated') {
      if (athlete.coach_id) {
        recipientIds = [athlete.coach_id]
        recipientCategories[athlete.coach_id] = ['athlete_wellness']
      }
      title = 'Bienestar actualizado'
      body = `${athlete.full_name || 'Tu atleta'} ha sincronizado nuevos datos de bienestar.`
      tag = `xr-wellness-${athleteId}-${payload?.date || new Date().toISOString().slice(0, 10)}`
      url = `./#/coach/atleta/${athleteId}`
      eventKey = `intervals-wellness-${athleteId}-${payload?.date || new Date().toISOString().slice(0, 10)}`
    } else {
      recipientIds = [athleteId, athlete.coach_id].filter(Boolean) as string[]
      recipientCategories[athleteId] = ['sync_failed']
      if (athlete.coach_id) recipientCategories[athlete.coach_id] = ['athlete_sync_failed']
      title = 'Error al sincronizar con Intervals.icu'
      body = clipped(payload?.message || 'Revisa la conexión de Intervals.icu y sus permisos.')
      tag = `xr-sync-failed-${payload?.eventKey || athleteId}`
      url = `./#/atleta`
      eventKey = payload?.eventKey || null
    }
  } else if (kind === 'meetup_created' || kind === 'meetup_joined') {
    if (!sender || !userId) return Response.json({ error: 'User authorization required' }, { status: 403, headers: corsHeaders })
    const meetupId = payload?.meetupId
    if (typeof meetupId !== 'string' || !profile?.is_active) return Response.json({ error: 'Invalid meetup request' }, { status: 400, headers: corsHeaders })
    const { data: meetup } = await admin.from('meetups').select('id,organizer_id,community_id,title,starts_at,place_name,status').eq('id', meetupId).maybeSingle()
    if (!meetup || meetup.status !== 'open') return Response.json({ error: 'Meetup not found' }, { status: 404, headers: corsHeaders })
    const { data: membership } = await admin.from('social_profiles').select('community_id,is_active').eq('user_id', actorId).maybeSingle()
    if (!membership?.is_active || membership.community_id !== meetup.community_id) return Response.json({ error: 'Not authorized for this community' }, { status: 403, headers: corsHeaders })
    if (kind === 'meetup_created') {
      if (meetup.organizer_id !== actorId) return Response.json({ error: 'Only the organizer can announce a meetup' }, { status: 403, headers: corsHeaders })
      const { data: members } = await admin.from('social_profiles').select('user_id').eq('community_id', meetup.community_id).eq('is_active', true).neq('user_id', actorId)
      recipientIds = (members || []).map((member) => member.user_id)
      title = 'Nueva quedada en tu comunidad'
      body = `${clipped(meetup.title, 70)} · ${dateTime(meetup.starts_at)}. Abre XR Running Coach para ver el lugar y apuntarte.`
    } else {
      const { data: attendee } = await admin.from('meetup_participants').select('user_id').eq('meetup_id', meetupId).eq('user_id', actorId).maybeSingle()
      if (!attendee || meetup.organizer_id === actorId) return Response.json({ error: 'Only a participant can notify the organizer' }, { status: 403, headers: corsHeaders })
      recipientIds = [meetup.organizer_id]
      title = 'Alguien se ha unido a tu quedada'
      body = `${profile.display_name || 'Un atleta'} se ha apuntado a «${clipped(meetup.title, 70)}».`
    }
    tag = `xr-meetup-${meetupId}`
    url = './#/coach/quedadas'
    for (const recipientId of recipientIds) recipientCategories[recipientId] = ['community_updates']
  } else {
    return Response.json({ error: 'Unsupported notification type' }, { status: 400, headers: corsHeaders })
  }

  const uniqueRecipients = [...new Set(recipientIds)].filter((id) => id !== actorId)
  if (!uniqueRecipients.length) return Response.json({ sent: 0 }, { headers: corsHeaders })
  const [{ data: subscriptions, error: subscriptionError }, { data: recipientProfiles }] = await Promise.all([
    admin.from('push_subscriptions').select('id,user_id,endpoint,subscription,hide_preview,notification_preferences').in('user_id', uniqueRecipients),
    admin.from('profiles').select('id,role').in('id', uniqueRecipients),
  ])
  if (subscriptionError) {
    console.error('Unable to load push subscriptions:', subscriptionError.message)
    return Response.json({ error: 'Unable to load subscriptions' }, { status: 500, headers: corsHeaders })
  }
  if (!subscriptions?.length) return Response.json({ sent: 0 }, { headers: corsHeaders })
  const roles = new Map((recipientProfiles || []).map((row) => [row.id, row.role]))
  const eligibleSubscriptions = subscriptions.filter((row) => {
    const prefs = row.notification_preferences || {}
    const categories = recipientCategories[row.user_id] || []
    if (!categories.length) return true
    return categories.some((category) => prefs[category] !== false)
  })
  if (!eligibleSubscriptions.length) return Response.json({ sent: 0, skipped: 'notification disabled by recipient preferences' }, { headers: corsHeaders })
  const missingVapid = [!vapidPublic && 'VAPID_PUBLIC_KEY', !vapidPrivate && 'VAPID_PRIVATE_KEY', !vapidSubject && 'VAPID_SUBJECT'].filter(Boolean)
  if (missingVapid.length) {
    console.error('Push VAPID configuration missing:', missingVapid)
    return Response.json({ error: 'VAPID keys are not configured' }, { status: 500, headers: corsHeaders })
  }
  try { webpush.setVapidDetails(vapidSubject!, vapidPublic!, vapidPrivate!) }
  catch (error) {
    console.error('Invalid VAPID configuration:', error instanceof Error ? error.message : 'invalid VAPID values')
    return Response.json({ error: 'VAPID configuration is invalid' }, { status: 500, headers: corsHeaders })
  }

  let sent = 0
  let failed = 0
  const expired: string[] = []
  await Promise.all(eligibleSubscriptions.map(async (row) => {
    if (eventKey) {
      const { data: existing } = await admin.from('push_event_deliveries').select('event_key').eq('user_id', row.user_id).eq('endpoint', row.endpoint).eq('event_key', eventKey).maybeSingle()
      if (existing) return
    }
    const recipientUrl = kind === 'internal_activity_synced'
      ? (roles.get(row.user_id) === 'coach' ? `./#/coach/atleta/${payload.athleteId}?review=${encodeURIComponent(payload.sessionId || '')}` : './#/atleta')
      : kind === 'internal_wellness_updated'
        ? `./#/coach/atleta/${payload.athleteId}`
        : kind === 'internal_sync_failed' && roles.get(row.user_id) === 'coach'
          ? `./#/coach/atleta/${payload.athleteId}`
        : url
    const notification = JSON.stringify(row.hide_preview
      ? { title: 'XR Running Coach', body: 'Tienes una nueva notificación.', url: recipientUrl, tag }
      : { title, body, url: recipientUrl, tag })
    try {
      await webpush.sendNotification(row.subscription, notification, { TTL: 60 * 60 })
      sent += 1
      if (eventKey) await admin.from('push_event_deliveries').upsert({ user_id: row.user_id, endpoint: row.endpoint, event_key: eventKey }, { onConflict: 'user_id,endpoint,event_key' })
    }
    catch (error) {
      const pushError = error as { statusCode?: number; message?: string }
      if (pushError.statusCode === 404 || pushError.statusCode === 410) expired.push(row.id)
      else { failed += 1; console.error('Push delivery failed:', pushError.statusCode || pushError.message || error) }
    }
  }))
  if (expired.length) await admin.from('push_subscriptions').delete().in('id', expired)
  return Response.json({ sent, failed }, { status: failed ? 502 : 200, headers: corsHeaders })
})
