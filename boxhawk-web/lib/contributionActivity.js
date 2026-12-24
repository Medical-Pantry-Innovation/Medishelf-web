const pad = value => String(value).padStart(2, '0')

export function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export async function loadContributions(client, user, year, signal) {
  const role = user?.app_metadata?.role
  const admin = role === 'admin' || role === 'superadmin'
  if (!user?.id || (!admin && role !== 'photouser')) throw new Error('Access denied')

  const rows = []
  const limit = 500
  for (;;) {
    let query = client.from('photo_submissions')
      .select('id,created_by,created_at,status,photos:photo_submission_images(count)')
      .eq('photos.status', 'active')
      .gte('created_at', new Date(year, 0, 1).toISOString())
      .lt('created_at', new Date(year + 1, 0, 1).toISOString())
      .order('created_at').order('id')
      .range(rows.length, rows.length + limit - 1)
    if (!admin) query = query.eq('created_by', user.id)
    const { data, error } = await query.abortSignal(signal)
    if (error) throw error
    if (!data.length) break
    rows.push(...data)
    if (data.length < limit) break
  }
  return { admin, rows }
}

export function aggregateContributionActivity(rows) {
  const days = { submitted: {}, verified: {}, photos: {} }
  const totals = { submitted: 0, verified: 0, photos: 0 }
  const contributors = new Map()
  for (const row of rows) {
    const date = localDateKey(row.created_at)
    const id = row.created_by || 'Unassigned'
    const entry = contributors.get(id) || {
      id, submitted: 0, verified: 0, photos: 0, active: new Set(), latest: ''
    }
    entry.active.add(date)
    if (date > entry.latest) entry.latest = date
    const counts = {
      submitted: 1,
      verified: Number(row.status === 'complete'),
      photos: row.photos[0]?.count ?? 0
    }
    for (const [metric, value] of Object.entries(counts)) {
      days[metric][date] = (days[metric][date] || 0) + value
      totals[metric] += value
      entry[metric] += value
    }
    contributors.set(id, entry)
  }
  return {
    days, totals,
    contributors: [...contributors.values()].sort((a, b) => b.submitted - a.submitted || a.id.localeCompare(b.id)),
    verificationRate: totals.submitted ? Math.round(100 * totals.verified / totals.submitted) : 0,
    currentStreak: calculateCurrentStreak(days.submitted)
  }
}

export function contributionCsv(contributors) {
  const header = ['Contributor ID', 'Submissions', 'Verified', 'Photos', 'Active days', 'Last submission']
  const rows = contributors.map(c => [c.id, c.submitted, c.verified, c.photos, c.active.size, c.latest])
  return [header, ...rows].map(row => row.map(value => {
    const text = String(value).replace(/^\s*[=+@-]/, "'$&")
    return '"' + text.replaceAll('"', '""') + '"'
  }).join(',')).join('\r\n')
}

export function calculateCurrentStreak(days, now = new Date()) {
  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let streak = 0

  if (!days[localDateKey(cursor)]) {
    cursor.setDate(cursor.getDate() - 1)
  }

  while (days[localDateKey(cursor)]) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export function buildCalendarWeeks(year) {
  const start = new Date(year, 0, 1)
  start.setDate(start.getDate() - start.getDay())
  const end = new Date(year, 11, 31)
  end.setDate(end.getDate() + (6 - end.getDay()))

  const weeks = []
  const cursor = new Date(start)
  while (cursor <= end) {
    const week = []
    for (let day = 0; day < 7; day += 1) {
      week.push({
        date: new Date(cursor),
        key: localDateKey(cursor),
        inYear: cursor.getFullYear() === year
      })
      cursor.setDate(cursor.getDate() + 1)
    }
    weeks.push(week)
  }
  return weeks
}

export function monthLabels(weeks, year) {
  const labels = []
  let previousMonth = -1
  weeks.forEach((week, index) => {
    const firstInYear = week.find(day => day.inYear)
    if (!firstInYear) return
    const month = firstInYear.date.getMonth()
    if (month !== previousMonth) {
      labels.push({
        week: index,
        label: firstInYear.date.toLocaleDateString('en-AU', { month: 'short' })
      })
      previousMonth = month
    }
  })
  return labels
}
