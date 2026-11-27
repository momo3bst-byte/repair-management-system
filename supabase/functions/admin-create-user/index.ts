import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

function defaultKeyMapValue(name: string): string | undefined {
  const raw = Deno.env.get(name)
  if (!raw) return undefined
  try {
    const values = JSON.parse(raw) as Record<string, string>
    return values.default
  } catch {
    return undefined
  }
}

function secretKeyFetch(secretKey: string): typeof fetch {
  if (!secretKey.startsWith('sb_secret_')) return fetch
  return (input, init = {}) => {
    const headers = new Headers(init.headers)
    if (headers.get('Authorization') === `Bearer ${secretKey}`) headers.delete('Authorization')
    return fetch(input, { ...init, headers })
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return response({ error: 'Authentication required.' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const publishableKey = Deno.env.get('SUPABASE_ANON_KEY') ?? defaultKeyMapValue('SUPABASE_PUBLISHABLE_KEYS')
  const secretKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? defaultKeyMapValue('SUPABASE_SECRET_KEYS')
  if (!supabaseUrl || !publishableKey || !secretKey) return response({ error: 'Supabase function keys are not configured.' }, 500)

  const callerClient = createClient(supabaseUrl, publishableKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } })
  const serviceClient = createClient(supabaseUrl, secretKey, { global: { fetch: secretKeyFetch(secretKey) }, auth: { persistSession: false, autoRefreshToken: false } })
  const { data: userData, error: userError } = await callerClient.auth.getUser()
  if (userError || !userData.user) return response({ error: 'The session is invalid or expired.' }, 401)

  const { data: actor, error: actorError } = await serviceClient.from('profiles').select('role,is_active').eq('id', userData.user.id).maybeSingle()
  if (actorError || actor?.role !== 'owner' || !actor.is_active) return response({ error: 'Only the owner can create accounts.' }, 403)

  let input: { email?: string; full_name?: string; role?: string; commission_rate?: number; can_view_financials?: boolean; can_manage_payments?: boolean; can_change_employee_rates?: boolean }
  try { input = await request.json() } catch { return response({ error: 'Invalid request body.' }, 400) }
  const email = input.email?.trim().toLowerCase()
  const fullName = input.full_name?.trim()
  const role = input.role
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return response({ error: 'Enter a valid email address.' }, 400)
  if (!fullName || fullName.length < 2 || fullName.length > 120) return response({ error: 'Enter a name between 2 and 120 characters.' }, 400)
  if (role !== 'employee' && role !== 'admin') return response({ error: 'Only employee and manager accounts can be invited.' }, 400)
  const rate = input.commission_rate ?? 0
  if (role === 'employee' && (!Number.isFinite(rate) || rate < 0 || rate > 100)) return response({ error: 'The employee rate must be between 0 and 100.' }, 400)

  const { data: invitation, error: inviteError } = await serviceClient.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName } })
  if (inviteError || !invitation.user) return response({ error: inviteError?.message ?? 'Could not send the invitation.' }, 400)

  const accountId = invitation.user.id
  const { error: profileError } = await serviceClient.from('profiles').insert({
    id: accountId,
    full_name: fullName,
    role,
    is_active: true,
    can_view_financials: role === 'admin' && input.can_view_financials === true,
    can_manage_payments: role === 'admin' && input.can_manage_payments === true,
    can_change_employee_rates: role === 'admin' && input.can_change_employee_rates === true,
  })
  if (profileError) {
    return response({ error: 'The invitation was created, but its profile could not be saved. Ask the owner to review this account before retrying.' }, 500)
  }

  if (role === 'employee') {
    const { error: employeeError } = await serviceClient.from('employees').insert({ profile_id: accountId, commission_rate: rate })
    if (employeeError) {
      return response({ error: 'The invitation and profile were created, but employee setup is incomplete. Ask the owner to review this account before retrying.' }, 500)
    }
  }

  const { error: auditError } = await serviceClient.from('activity_logs').insert({
    actor_profile_id: userData.user.id,
    action: 'account_invited',
    entity_type: 'profile',
    entity_id: accountId,
    details: { full_name: fullName, role },
  })
  if (auditError) return response({ error: 'The account was created, but its activity record could not be saved. Ask the owner to review the activity log.' }, 500)

  return response({ id: accountId, full_name: fullName, role, invited: true }, 201)
})
