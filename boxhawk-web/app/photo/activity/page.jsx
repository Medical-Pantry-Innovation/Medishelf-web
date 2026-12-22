'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import RoleGuard from '@/components/RoleGuard'
import { supabase } from '@/lib/supabaseClient'
import {
  aggregateContributionActivity,
  buildCalendarWeeks,
  localDateKey,
  loadContributions,
  monthLabels
} from '@/lib/contributionActivity'
import ContributorReport from './ContributorReport'
import styles from './activity.module.css'

const metrics = {
  submitted: { label: 'Submissions', shortLabel: 'Submitted' },
  verified: { label: 'Verified submissions', shortLabel: 'Verified' },
  photos: { label: 'Photos', shortLabel: 'Photos' }
}

const currentYear = new Date().getFullYear()
const availableYears = Array.from({ length: 4 }, (_, index) => currentYear - index)

function intensity(count) {
  if (count <= 0) return 0
  if (count === 1) return 1
  if (count === 2) return 2
  if (count <= 4) return 3
  return 4
}

function formatDay(date) {
  return date.toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  })
}

export default function ActivityPage() {
  const [year, setYear] = useState(currentYear)
  const [metric, setMetric] = useState('submitted')
  const [rows, setRows] = useState([])
  const [month, setMonth] = useState(0)
  const [selected, setSelected] = useState('')
  const [attempt, retry] = useState(0)
  const activity = useMemo(() => aggregateContributionActivity(rows), [rows])
  const [viewScope, setViewScope] = useState('personal')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const router = useRouter()

  const weeks = useMemo(() => buildCalendarWeeks(year), [year])
  const labels = useMemo(() => monthLabels(weeks, year), [weeks, year])

  useEffect(() => {
    const abort = new AbortController()
    async function load() {
      setLoading(true)
      setError('')
      setSelected('')
      setMonth(0)
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (abort.signal.aborted) return
        if (!user) return router.replace('/login')
        const result = await loadContributions(supabase, user, year, abort.signal)
        if (abort.signal.aborted) return
        setRows(result.rows)
        setViewScope(result.admin ? 'site' : 'personal')
      } catch {
        if (!abort.signal.aborted) setError('Unable to load activity. Please try again.')
      } finally {
        if (!abort.signal.aborted) setLoading(false)
      }
    }
    load()
    return () => abort.abort()
  }, [router, year, attempt])

  const today = localDateKey(new Date())
  const activeDate = selected || Object.keys(activity.days.submitted).at(-1)
  const metricDays = activity?.days?.[metric] || {}
  const hasActivity = Boolean(activity && activity.totals.submitted > 0)

  return (
    <RoleGuard requiredRoles={['photouser', 'admin', 'superadmin']}>
      <div className={styles.page}>
        <header className={styles.header}>
          <div>
            <h1>{viewScope === 'site' ? 'Contribution activity' : 'Your activity'}</h1>
            <p className={styles.subtitle}>
              {viewScope === 'site'
                ? 'Contributor totals and review status by submission date.'
                : 'Photos and review status by submission date.'}
            </p>
          </div>
          <label className={styles.yearPicker}>
            <span>Year</span>
            <select value={year} onChange={event => { setLoading(true); setYear(Number(event.target.value)) }}>
              {availableYears.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
        </header>

        {loading ? (
          <div className={styles.state}>Loading your activity…</div>
        ) : error ? (
          <div className={`${styles.state} ${styles.error}`}>
            <p>{error}</p>
            <button type="button" onClick={() => retry(attempt + 1)}>Try again</button>
          </div>
        ) : !hasActivity ? (
          <div className={styles.empty}>
            <div className={styles.emptyIcon} aria-hidden>▦</div>
            <h2>{viewScope === 'site' ? 'Submission activity will appear here' : 'No submissions in this year'}</h2>
            <p>{viewScope === 'site' ? 'New product submissions will build this activity view.' : 'Select another year or add a new product.'}</p>
            {viewScope === 'personal' && <Link href="/photo/upload">Photograph a product</Link>}
          </div>
        ) : (
          <>
            <section className={styles.summary} aria-label="Contribution summary">
              <article><strong>{activity.totals.submitted}</strong><span>Submissions</span></article>
              <article><strong>{activity.totals.verified}</strong><span>Verified</span></article>
              <article><strong>{activity.totals.photos}</strong><span>Photos contributed</span></article>
              <article><strong>{year === currentYear ? activity.currentStreak : Object.keys(activity.days.submitted).length}</strong><span>{year === currentYear ? 'Day streak' : 'Active days'}</span></article>
            </section>

            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2>{activity.totals[metric]} {metrics[metric].label.toLowerCase()} in {year}</h2>
                </div>
                <div className={styles.metricTabs} aria-label="Heatmap metric">
                  {Object.entries(metrics).map(([key, details]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={metric === key}
                      onClick={() => setMetric(key)}
                    >
                      {details.shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.heatmapScroll} ref={node => {
                if (node && !node.dataset.positioned) {
                  node.scrollLeft = (node.querySelector('[aria-pressed="true"]')?.offsetLeft || 0) - node.clientWidth * 0.65
                  node.dataset.positioned = 'yes'
                }
              }}>
                <div className={styles.heatmap} role="group" aria-label={`${metrics[metric].label} in ${year}`}>
                  <div className={styles.months}>
                    {labels.map(label => (
                      <span key={`${label.label}-${label.week}`} style={{ gridColumnStart: label.week + 1 }}>{label.label}</span>
                    ))}
                  </div>
                  <div className={styles.weekdays} aria-hidden>
                    <span>Mon</span><span>Wed</span><span>Fri</span>
                  </div>
                  <div className={styles.weeks}>
                    {weeks.map((week, weekIndex) => (
                      <div className={styles.week} key={weekIndex}>
                        {week.map(day => {
                          const available = day.inYear && day.key <= today
                          const count = day.inYear ? (metricDays[day.key] || 0) : 0
                          return (
                            <button type="button"
                              key={day.key}
                              className={styles.day}
                              data-level={available ? intensity(count) : 'outside'}
                              disabled={!available}
                              aria-pressed={activeDate === day.key}
                              tabIndex={activeDate === day.key ? 0 : -1}
                              onClick={() => setSelected(day.key)}
                              onKeyDown={event => {
                                const delta = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[event.key]
                                if (!delta) return
                                event.preventDefault()
                                const index = weekIndex * 7 + day.date.getDay() + delta
                                const next = weeks[Math.floor(index / 7)]?.[index % 7]
                                if (!next?.inYear || next.key > today) return
                                setSelected(next.key)
                                event.currentTarget.closest('[role="group"]').querySelectorAll('button')[index].focus()
                              }}
                              aria-label={day.inYear ? `${count} ${metrics[metric].label.toLowerCase()} on ${formatDay(day.date)}` : undefined}
                              title={day.inYear ? `${count} ${metrics[metric].label.toLowerCase()} on ${formatDay(day.date)}` : ''}
                            />
                          )
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className={styles.legend} aria-label="Contribution intensity">
                <span>Less</span>
                {[0, 1, 2, 3, 4].map(level => <i key={level} data-level={level} />)}
                <span>More</span>
              </div>
              {activeDate && <p aria-live="polite" className={styles.detail}>
                <strong>{formatDay(new Date(activeDate + 'T12:00:00'))}</strong>
                {' '}Submitted: {activity.days.submitted[activeDate] || 0}
                {' · '}Verified: {activity.days.verified[activeDate] || 0}
                {' · '}Photos: {activity.days.photos[activeDate] || 0}
              </p>}
            </section>

            <section className={styles.progressCard}>
              <div>
                <span>Verified</span>
                <strong>{activity.verificationRate}%</strong>
              </div>
              <div className={styles.progressTrack} aria-label={`${activity.verificationRate}% of submitted products verified`}>
                <span style={{ width: `${Math.min(activity.verificationRate, 100)}%` }} />
              </div>
              <p>{activity.totals.verified} of {activity.totals.submitted} submissions in {year} have completed review.</p>
            </section>
            {viewScope === 'site' && <ContributorReport rows={rows} year={year} month={month} setMonth={setMonth} />}
          </>
        )}
      </div>
    </RoleGuard>
  )
}
