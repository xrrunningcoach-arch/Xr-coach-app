export async function emitSystemPush(supabaseUrl: string, serviceKey: string, payload: Record<string, unknown>) {
  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/send-push`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
    if (!response.ok) console.error('System push dispatch failed with status', response.status)
  } catch (error) {
    console.error('System push dispatch failed:', error instanceof Error ? error.message : 'unknown error')
  }
}
