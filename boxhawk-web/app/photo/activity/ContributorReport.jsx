import { useMemo } from 'react'
import { aggregateContributionActivity, contributionCsv } from '@/lib/contributionActivity'
import styles from './activity.module.css'

export default function ContributorReport({ rows, year, month, setMonth }) {
  const { contributors, totals } = useMemo(() => aggregateContributionActivity(
    month ? rows.filter(row => new Date(row.created_at).getMonth() + 1 === month) : rows
  ), [rows, month])

  function download() {
    const url = URL.createObjectURL(new Blob([contributionCsv(contributors)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'contributions-' + year + (month ? '-' + String(month).padStart(2, '0') : '') + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>Contributor report</h2>
        <div className={styles.filters}>
          <select aria-label="Report month" value={month} onChange={event => setMonth(Number(event.target.value))}>
            <option value={0}>All of {year}</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>{new Date(year, i, 1).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })}</option>
            ))}
          </select>
          <button type="button" disabled={!contributors.length} onClick={download}>Download CSV</button>
        </div>
      </div>
      {contributors.length ? (
        <div className={styles.report}>
          <table>
            <thead><tr>{['Contributor ID', 'Submitted', 'Verified', 'Photos', 'Active days', 'Last submission'].map(label =>
              <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{contributors.map(c => (
              <tr key={c.id}>
                <th scope="row">{c.id}</th>
                <td data-label="Submitted">{c.submitted}</td><td data-label="Verified">{c.verified}</td><td data-label="Photos">{c.photos}</td>
                <td data-label="Active days">{c.active.size}</td><td data-label="Last submission">{c.latest}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr><th scope="row">Total</th><td data-label="Submitted">{totals.submitted}</td>
              <td data-label="Verified">{totals.verified}</td><td data-label="Photos">{totals.photos}</td><td colSpan={2} /></tr></tfoot>
          </table>
        </div>
      ) : <p>No submissions this month.</p>}
    </section>
  )
}
