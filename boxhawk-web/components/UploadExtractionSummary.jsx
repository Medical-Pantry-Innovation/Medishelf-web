'use client'

import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'

import { supabase } from '@/lib/supabaseClient'
import { ExtractionField, REVIEW_FIELDS } from './ExtractionFields'

/**
 * Shows and lets the volunteer correct what was read off the packaging.
 *
 * Corrections are saved to the submission without moving the volunteer into
 * the reviewer queue.
 */
export default function UploadExtractionSummary() {
  const searchParams = useSearchParams()
  const submissionId = searchParams.get('submission')

  const [state, setState] = useState('idle') // idle | reading | done | failed
  const [saving, setSaving] = useState(false)
  const [columns, setColumns] = useState(null)
  const [formData, setFormData] = useState({})
  const [message, setMessage] = useState(null)
  const [saveMessage, setSaveMessage] = useState(null)
  const started = useRef(false)

  useEffect(() => {
    if (!submissionId || started.current) return
    started.current = true

    setState('reading')

    const loadAndExtract = async () => {
      let savedFields = {}
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!session?.access_token) throw new Error('Please sign in again to view this submission.')

        const headers = { Authorization: `Bearer ${session.access_token}` }
        const savedResponse = await fetch(
          `/api/photo-submissions/save-fields?submissionId=${encodeURIComponent(submissionId)}`,
          { headers }
        )
        const savedResult = await savedResponse.json()
        if (!savedResponse.ok) throw new Error(savedResult.error || 'Could not load saved details.')
        savedFields = savedResult.fields || {}
        setFormData(savedFields)

        const response = await fetch('/api/photo-submissions/ai-image-analysis', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ submission_id: submissionId })
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Extraction failed')

        const nextColumns = data.columns || {}
        setColumns(nextColumns)
        setFormData(Object.fromEntries(
          REVIEW_FIELDS.map(field => [
            field.name,
            nextColumns[field.name] || savedFields[field.name] || ''
          ])
        ))
        setState('done')
      } catch (err) {
        setMessage(err.message)
        setFormData(previous => Object.keys(previous).length > 0 ? previous : Object.fromEntries(
          REVIEW_FIELDS.map(field => [field.name, savedFields[field.name] || ''])
        ))
        setState('failed')
      }
    }

    loadAndExtract()
  }, [submissionId])

  const handleInputChange = (event) => {
    const { name, value } = event.target
    setFormData(previous => ({ ...previous, [name]: value }))
    setSaveMessage(null)
  }

  const saveChanges = async () => {
    if (!submissionId) return
    const missingRequired = REVIEW_FIELDS
      .filter(field => field.required && !formData[field.name]?.trim())
    if (missingRequired.length > 0) {
      setSaveMessage('Product name and manufacturer are required.')
      return
    }

    setSaving(true)
    setSaveMessage(null)

    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      if (!session?.access_token) throw new Error('Please sign in again before saving.')

      const response = await fetch('/api/photo-submissions/save-fields', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ submissionId, fields: formData })
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Could not save your changes.')

      setSaveMessage('Changes saved.')
    } catch (err) {
      setSaveMessage(err.message || 'Could not save your changes.')
    } finally {
      setSaving(false)
    }
  }

  if (!submissionId || state === 'idle') return null

  return (
    <div
      style={{
        maxWidth: '480px',
        width: '100%',
        margin: '0 auto 32px',
        backgroundColor: '#ffffff',
        border: '1px solid #e9ecef',
        borderRadius: '16px',
        padding: '20px 22px',
        textAlign: 'left',
        boxShadow: '0 2px 8px rgba(15, 23, 42, 0.06)'
      }}
    >
      {state === 'reading' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Spinner />
          <span style={{ fontSize: '15px', fontWeight: '600', color: '#101828' }}>
            Reading the label…
          </span>
        </div>
      )}

      {state === 'failed' && (
        <>
          <div style={{ fontSize: '15px', fontWeight: '600', color: '#101828', marginBottom: '6px' }}>
            Your photos are saved
          </div>
          <p style={{ fontSize: '13.5px', color: '#667085', margin: '0 0 14px', lineHeight: 1.6 }}>
            The label could not be read automatically, so enter or confirm the details below.
            {message ? <span style={{ display: 'block', marginTop: '6px', color: '#98a2b3' }}>{message}</span> : null}
          </p>
          <EditableFields
            formData={formData}
            extracted={null}
            onChange={handleInputChange}
          />
          <SaveButton onClick={saveChanges} saving={saving} message={saveMessage} />
        </>
      )}

      {state === 'done' && columns && (
        <>
          <EditableFields
            formData={formData}
            extracted={columns}
            onChange={handleInputChange}
          />
          <SaveButton onClick={saveChanges} saving={saving} message={saveMessage} />
        </>
      )}
    </div>
  )
}

function EditableFields({ formData, extracted, onChange }) {
  const readCount = extracted
    ? REVIEW_FIELDS.filter(field => extracted[field.name]).length
    : 0

  return (
    <>
      <div style={{ fontSize: '15px', fontWeight: '600', color: '#101828', marginBottom: '4px' }}>
        {extracted ? 'Read from your photos — please confirm' : 'Enter the label details'}
      </div>
      <p style={{ fontSize: '13px', color: '#667085', margin: '0 0 14px', lineHeight: 1.6 }}>
        {extracted
          ? `${readCount} of ${REVIEW_FIELDS.length} details came off the packaging. Edit anything that is incorrect.`
          : 'Nothing was lost. You can enter the packaging details manually before continuing.'}
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {REVIEW_FIELDS.map(field => (
          <ExtractionField
            key={field.name}
            name={field.name}
            label={field.label}
            required={field.required}
            multiline={field.multiline}
            value={formData[field.name] ?? ''}
            extracted={extracted ? extracted[field.name] : undefined}
            onChange={onChange}
          />
        ))}
      </div>
    </>
  )
}

function SaveButton({ onClick, saving, message }) {
  return (
    <div>
      <button
        type="button"
        onClick={onClick}
        disabled={saving}
        style={{
          width: '100%',
          marginTop: '16px',
          padding: '12px 16px',
          backgroundColor: saving ? '#667085' : '#101828',
          color: '#ffffff',
          border: 'none',
          borderRadius: '999px',
          fontSize: '15px',
          fontWeight: '700',
          cursor: saving ? 'wait' : 'pointer'
        }}
      >
        {saving ? 'Saving…' : 'Save changes'}
      </button>
      {message && (
        <p role="status" style={{ fontSize: '13px', color: message === 'Changes saved.' ? '#0f766e' : '#b42318', margin: '8px 0 0' }}>
          {message}
        </p>
      )}
    </div>
  )
}

function Spinner() {
  return (
    <>
      <span
        aria-hidden="true"
        style={{
          width: '16px',
          height: '16px',
          borderRadius: '50%',
          border: '2px solid #e9ecef',
          borderTopColor: '#6c5ce7',
          display: 'inline-block',
          animation: 'boxhawk-spin 0.8s linear infinite',
          flexShrink: 0
        }}
      />
      <style>{`
        @keyframes boxhawk-spin { to { transform: rotate(360deg) } }
        @media (prefers-reduced-motion: reduce) {
          [style*="boxhawk-spin"] { animation: none !important }
        }
      `}</style>
    </>
  )
}
