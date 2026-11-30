import { supabase } from '../supabaseClient'

// Push failure should never make an otherwise successful training action fail.
export function notifyPush(kind, payload = {}) {
  return supabase.functions.invoke('send-push', { body: { kind, ...payload } })
    .then(({ error }) => {
      if (error) console.info(`Push event ${kind} could not be sent:`, error.message)
    })
    .catch((error) => console.info(`Push event ${kind} could not be sent:`, error.message))
}
