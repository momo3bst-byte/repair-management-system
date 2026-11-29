import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
function secretKeyFetch(secretKey: string): typeof fetch {
  if (!secretKey.startsWith('sb_secret_')) return fetch
  return (input, init = {}) => {
    const headers = new Headers(init.headers)
    if (headers.get('Authorization') === `Bearer ${secretKey}`) headers.delete('Authorization')
    return fetch(input, { ...init, headers })
  }
}
function defaultKeyMapValue(name: string): string | undefined {
  const raw = Deno.env.get(name)
  if (!raw) return undefined
  try { return (JSON.parse(raw) as Record<string, string>).default } catch { return undefined }
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405)
  const url = Deno.env.get('SUPABASE_URL')
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? defaultKeyMapValue('SUPABASE_PUBLISHABLE_KEYS')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? defaultKeyMapValue('SUPABASE_SECRET_KEYS')
  if (!url || !anon || !service) return reply({ error: 'Authentication service is not configured.' }, 500)
  let input: { username?: string; password?: string }
  try { input = await request.json() } catch { return reply({ error: 'Invalid request.' }, 400) }
  const username = input.username?.trim().toLowerCase()
  const password = input.password ?? ''
  if (!username || !password) return reply({ error: 'Invalid username or password.' }, 400)

  const admin = createClient(url, service, { global: { fetch: secretKeyFetch(service) }, auth: { persistSession: false, autoRefreshToken: false } })
  const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: profile } = await admin.from('profiles').select('id,is_active').eq('username', username).maybeSingle()
  if (!profile?.id || !profile.is_active) return reply({ error: 'Invalid username or password.' }, 401)
  const { data: userData, error: userError } = await admin.auth.admin.getUserById(profile.id)
  const email = userData.user?.email
  if (userError || !email) return reply({ error: 'Invalid username or password.' }, 401)
  const { data, error } = await auth.auth.signInWithPassword({ email, password })
  if (error || !data.session) return reply({ error: 'Invalid username or password.' }, 401)
  return reply({ access_token: data.session.access_token, refresh_token: data.session.refresh_token, expires_in: data.session.expires_in, token_type: data.session.token_type })
})
