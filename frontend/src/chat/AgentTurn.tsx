import { useEffect, useState } from 'react'
import { AnswerMarkdown } from './AnswerMarkdown'
import { ElementChip } from './ElementChip'
import { CheckIcon, ChevronIcon, CobbieMark, CrossIcon } from './icons'
import { stepRows, timelineSummary, type StepRow } from './steps'
import { chipKey, type AgentMessage, type ChipKey } from './types'

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  return <span className="elapsed">{((now - since) / 1000).toFixed(0)} s</span>
}

export function Avatar() {
  return (
    <span className="avatar" aria-hidden="true">
      <CobbieMark size={15} />
    </span>
  )
}

function StepIcon({ status }: { status: StepRow['status'] }) {
  return (
    <span className={`step-icon is-${status}`}>
      {status === 'running' ? <span className="spinner tiny" /> : status === 'ok' ? <CheckIcon /> : status === 'error' ? <CrossIcon /> : null}
    </span>
  )
}

function StepItem({ row }: { row: StepRow }) {
  const [open, setOpen] = useState(false)
  return (
    <li className={`step-row is-${row.status}${open ? ' open' : ''}`}>
      <button className="step-head" onClick={() => setOpen(!open)} aria-expanded={open} title={open ? 'Hide code and output' : 'Show code and output'}>
        <StepIcon status={row.status} />
        <span className="step-text">
          <span className="step-summary">{row.summary || '(empty step)'}</span>
          {row.error && <span className="step-error">{row.error}</span>}
        </span>
        <span className="step-chevron">
          <ChevronIcon />
        </span>
      </button>
      {open && (
        <div className="step-detail">
          {row.code && (
            <pre className="step-code">
              <code>{row.code}</code>
            </pre>
          )}
          {row.output !== undefined ? (
            <pre className={`step-output${row.status === 'error' ? ' failed' : ''}`}>{row.output || '(no output)'}</pre>
          ) : (
            <div className="step-pending muted">{row.status === 'running' ? 'Running\u2026' : 'No output'}</div>
          )}
        </div>
      )}
    </li>
  )
}

function Timeline({ msg }: { msg: AgentMessage }) {
  const [open, setOpen] = useState(false)
  const rows = stepRows(msg.steps, msg.running)
  const thinking = msg.running && rows.every((r) => r.status !== 'running')

  if (msg.running) {
    return (
      <div className="timeline live">
        <div className="running">
          <span className="live-dot" />
          <span>Working{rows.length > 0 ? `, step ${rows.length}` : ''}</span>
          <Elapsed since={msg.startedAt} />
        </div>
        <ol className="steps-body">
          {rows.map((r, i) => (
            <StepItem key={i} row={r} />
          ))}
          {thinking && (
            <li className="step-row thinking">
              <div className="step-head">
                <StepIcon status="running" />
                <span className="step-text">
                  <span className="step-summary muted">{rows.length > 0 ? 'Planning the next step' : 'Reading the question'}</span>
                </span>
              </div>
            </li>
          )}
        </ol>
      </div>
    )
  }

  if (rows.length === 0) return null
  const errors = rows.filter((r) => r.status === 'error').length
  return (
    <div className={`timeline${open ? ' open' : ''}`}>
      <button className="steps-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="step-chevron">
          <ChevronIcon />
        </span>
        <span>{timelineSummary(rows.length, errors, msg.elapsedS, msg.answer !== undefined)}</span>
      </button>
      {open && (
        <ol className="steps-body">
          {rows.map((r, i) => (
            <StepItem key={i} row={r} />
          ))}
        </ol>
      )}
    </div>
  )
}

interface Props {
  msg: AgentMessage
  activeChip: ChipKey | null
  onChip: (key: ChipKey, globalIds: string[], label: string) => void
  onElementClick: (globalId: string) => void
}

export function AgentTurn({ msg, activeChip, onChip, onElementClick }: Props) {
  // The timeline summary carries the time when there are steps; otherwise the header does.
  const meta = !msg.running && !msg.steps.some((s) => s.kind === 'code') ? msg.elapsedS : undefined
  return (
    <div className="msg agent" data-testid="agent-message">
      <div className="agent-head">
        <Avatar />
        <span className="agent-name">Cobbie</span>
        {meta !== undefined && <span className="meta">{meta.toFixed(1)} s</span>}
      </div>
      <div className="agent-body">
        <Timeline msg={msg} />
        {msg.answer && (
          <div className="answer" data-testid="answer">
            <div className="answer-text">
              <AnswerMarkdown text={msg.answer.text} />
            </div>
            {!msg.answer.sufficientInfo && (
              <div className="note">The agent reports that the model may not contain enough information for a full answer.</div>
            )}
            {msg.answer.groups.length > 0 && (
              <div className="chips">
                {msg.answer.groups.map((g, i) => {
                  const key = chipKey(msg.id, i)
                  return (
                    <ElementChip
                      key={key}
                      group={g}
                      active={activeChip === key}
                      onSelect={() =>
                        onChip(
                          key,
                          g.elements.map((e) => e.global_id),
                          g.label,
                        )
                      }
                      onElementClick={onElementClick}
                    />
                  )
                })}
              </div>
            )}
          </div>
        )}
        {msg.error && (
          <div className="error" role="alert">
            {msg.error}
          </div>
        )}
      </div>
    </div>
  )
}
