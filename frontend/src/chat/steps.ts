// Turns the agent's streamed code and output events into timeline rows.
import type { Step } from './types'

export type StepStatus = 'running' | 'ok' | 'error' | 'none'

export interface StepRow {
  code: string
  output?: string
  status: StepStatus
  summary: string
  /** Last exception line of a failed step. */
  error?: string
}

// An exception line at the start of a line: "AttributeError: ...", "Error: ...", "KeyboardInterrupt".
const EXCEPTION_LINE = /^\s*(?:[A-Za-z_][\w.]*(?:Error|Exception)|Error|KeyboardInterrupt|SystemExit)\b(?::.*)?$/
const ERROR_MARK = /^\s*[\w.]*(?:Error|Exception):/m
const TRACEBACK = 'Traceback (most recent call last)'
const TIMEOUT = /^\[Timeout\]/m

export function stepSummary(code: string): string {
  const lines = code.split('\n').map((l) => l.trim())
  const comment = lines.find((l) => l.startsWith('#') && l.replace(/^#+/, '').trim() !== '')
  if (comment) return comment.replace(/^#+/, '').trim()
  return lines.find((l) => l !== '') ?? ''
}

export function isErrorOutput(output: string): boolean {
  return output.includes(TRACEBACK) || ERROR_MARK.test(output) || TIMEOUT.test(output)
}

export function errorLine(output: string): string | null {
  if (!isErrorOutput(output)) return null
  const lines = output.split('\n').map((l) => l.trimEnd())
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]
    if (TIMEOUT.test(l) || (EXCEPTION_LINE.test(l) && !l.includes(TRACEBACK))) return l.trim()
  }
  return lines.filter((l) => l.trim() !== '').pop()?.trim() ?? null
}

export function stepRows(steps: Step[], running: boolean): StepRow[] {
  const rows: StepRow[] = []
  for (const s of steps) {
    if (s.kind === 'code') {
      rows.push({ code: s.text, status: 'none', summary: stepSummary(s.text) })
    } else {
      let row = rows[rows.length - 1]
      if (!row || row.output !== undefined) {
        row = { code: '', status: 'none', summary: '(output)' }
        rows.push(row)
      }
      row.output = s.text
      const err = errorLine(s.text)
      row.status = err === null ? 'ok' : 'error'
      if (err !== null) row.error = err
    }
  }
  const last = rows[rows.length - 1]
  if (running && last && last.output === undefined) last.status = 'running'
  return rows
}

export function timelineSummary(steps: number, errors: number, elapsedS: number | undefined, answered: boolean): string {
  const parts = [`Worked through ${steps} step${steps === 1 ? '' : 's'}`]
  if (elapsedS !== undefined) parts.push(`${Math.round(elapsedS)} s`)
  if (errors > 0) parts.push(`${errors} error${errors === 1 ? '' : 's'}${answered ? ' recovered' : ''}`)
  return parts.join(' \u00b7 ')
}
