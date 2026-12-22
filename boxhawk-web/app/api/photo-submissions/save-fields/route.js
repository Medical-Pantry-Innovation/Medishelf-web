import { createClient } from '@supabase/supabase-js'

import { adminClient } from '@/lib/supabaseAdmin'

const FIELD_NAMES = [
  'name',
  'manufacturer',
  'barcode',
  'size',
  'date_of_manufacture',
  'expiration',
  'lot',
  'ref',
  'quantity',
  'manufacture_address',
  'manufacture_site',
  'sponsor',
  'notes'
]

async function getAuthenticatedUser(request) {
  const authorization = request.headers.get('authorization') || ''
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!accessToken) return null

  const authClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const { data: { user }, error } = await authClient.auth.getUser(accessToken)
  return error ? null : user
}

async function getOwnedSubmission(submissionId, userId) {
  return adminClient
    .from('photo_submissions')
    .select('id, created_by, name, manufacturer, barcode, size, date_of_manufacture, expiration, lot, ref, quantity, manufacture_address, manufacture_site, sponsor, notes')
    .eq('id', submissionId)
    .eq('created_by', userId)
    .maybeSingle()
}

export async function GET(request) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 })

    const submissionId = new URL(request.url).searchParams.get('submissionId')
    if (!submissionId) return Response.json({ error: 'submissionId is required' }, { status: 400 })

    const { data, error } = await getOwnedSubmission(submissionId, user.id)
    if (error) throw error
    if (!data) return Response.json({ error: 'Submission not found' }, { status: 404 })

    const fields = Object.fromEntries(FIELD_NAMES.map(name => [name, data[name] ?? '']))
    return Response.json({ fields })
  } catch (error) {
    console.error('load submission fields failed:', error)
    return Response.json({ error: 'Could not load submission fields' }, { status: 500 })
  }
}

export async function POST(request) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 })

    const body = await request.json()
    const submissionId = body?.submissionId
    const fields = body?.fields
    if (!submissionId || !fields || typeof fields !== 'object' || Array.isArray(fields)) {
      return Response.json({ error: 'submissionId and fields are required' }, { status: 400 })
    }

    const allowedFields = Object.fromEntries(
      FIELD_NAMES
        .filter(name => Object.hasOwn(fields, name))
        .map(name => [name, typeof fields[name] === 'string' ? fields[name].trim() : null])
    )
    if (Object.values(allowedFields).some(value => value === null)) {
      return Response.json({ error: 'All fields must be text values' }, { status: 400 })
    }
    if (!allowedFields.name?.trim() || !allowedFields.manufacturer?.trim()) {
      return Response.json({ error: 'Product name and manufacturer are required' }, { status: 400 })
    }
    if (Object.keys(allowedFields).length === 0) {
      return Response.json({ error: 'No editable fields were provided' }, { status: 400 })
    }

    const { data: submission, error: ownerError } = await adminClient
      .from('photo_submissions')
      .select('id')
      .eq('id', submissionId)
      .eq('created_by', user.id)
      .maybeSingle()

    if (ownerError) throw ownerError
    if (!submission) return Response.json({ error: 'Submission not found' }, { status: 404 })

    const { error: updateError } = await adminClient
      .from('photo_submissions')
      .update({ ...allowedFields, updated_at: new Date().toISOString() })
      .eq('id', submissionId)
      .eq('created_by', user.id)

    if (updateError) throw updateError
    return Response.json({ success: true })
  } catch (error) {
    console.error('save submission fields failed:', error)
    return Response.json({ error: 'Could not save submission fields' }, { status: 500 })
  }
}