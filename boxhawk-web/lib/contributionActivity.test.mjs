import test from 'node:test'
import assert from 'node:assert/strict'
import {
  aggregateContributionActivity, buildCalendarWeeks, calculateCurrentStreak,
  contributionCsv, loadContributions, localDateKey
} from './contributionActivity.js'

function row(id, count, status = 'in_review', day = 1) {
  return { id, created_by: 'alex', created_at: new Date(2026, 0, day), photos: [{ count }], status }
}

test('review follows the submission date, even after edits in another year', () => {
  const record = { ...row(1, 4, 'complete'), updated_at: '2027-02-01' }
  const report = aggregateContributionActivity([record, row(2, 0, 'rejected')])
  assert.deepEqual(report.totals, { submitted: 2, verified: 1, photos: 4 })
  assert.deepEqual(report.days.verified, { '2026-01-01': 1 })
  assert.equal(report.contributors[0].active.size, 1)
  assert.equal(report.verificationRate, 50)
})

test('contributor totals stay separate, including records without owners', () => {
  const report = aggregateContributionActivity([row(1, 3), { ...row(2, 2), created_by: null }])
  assert.equal(report.contributors.length, 2)
  assert.match(contributionCsv(report.contributors), /"Unassigned","1","0","2"/)
  assert.equal(aggregateContributionActivity([]).verificationRate, 0)
})

test('calendar includes leap day and local year boundaries', () => {
  const days = buildCalendarWeeks(2024).flat().filter(d => d.inYear)
  assert.equal(days.length, 366)
  assert.equal(days.at(-1).key, '2024-12-31')
  assert.equal(localDateKey(new Date(2026, 0, 1, 0, 1)), '2026-01-01')
  assert.equal(calculateCurrentStreak({ '2024-02-29': 1, '2024-02-28': 2 }, new Date(2024, 2, 1)), 2)
})

function fixture(role, error = null) {
  const calls = []
  const client = new Proxy({}, { get: (_, key) => (...args) => {
    calls.push([key, ...args])
    if (key !== 'abortSignal') return client
    const offset = calls.filter(([name]) => name === 'range').at(-1)[1]
    return { data: Array.from({ length: Math.min(500, 1003 - offset) }, (_, i) => row(offset + i, 1)), error }
  } })
  const run = () => loadContributions(client, { id: 'alex', app_metadata: { role } }, 2026, new AbortController().signal)
  return { run, calls }
}

test('all pages use owner and active image filters for contributors', async () => {
  const { run, calls } = fixture('photouser')
  assert.equal((await run()).rows.length, 1003)
  for (const [field, value] of [['created_by', 'alex'], ['photos.status', 'active']]) {
    assert.equal(calls.filter(([key, f, v]) => key === 'eq' && f === field && v === value).length, 3)
  }
})

test('admin reads across contributors; expert is refused before fetching', async () => {
  const admin = fixture('admin')
  assert.equal((await admin.run()).admin, true)
  assert.equal(admin.calls.some(([, field]) => field === 'created_by'), false)
  const expert = fixture('expert')
  await assert.rejects(expert.run, /Access denied/)
  assert.equal(expert.calls.length, 0)
})

test('a failed query never produces an empty report', async () => {
  await assert.rejects(fixture('superadmin', new Error('offline')).run, /offline/)
})
