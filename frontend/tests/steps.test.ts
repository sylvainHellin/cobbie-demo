// Unit tests for the step timeline helpers: node --test tests/ (Node 23.6+ strips the types).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { errorLine, isErrorOutput, stepRows, stepSummary, timelineSummary } from '../src/chat/steps.ts'

const TRACEBACK = [
  'IFC2X3',
  '14',
  '---------------------------------------------------------------------------',
  'AttributeError                            Traceback (most recent call last)',
  'Cell In[3], line 5',
  '----> 5     print(d.GlobalId, d.Name, d.Width)',
  '',
  "AttributeError: entity instance of type 'IFC2X3.IfcDoor' has no attribute 'Width'",
  '',
].join('\n')

test('summary prefers the first # comment over the first code line', () => {
  assert.equal(stepSummary("doors = model.by_type('IfcDoor')\n# Count doors per storey\nprint(len(doors))"), 'Count doors per storey')
})

test('summary falls back to the first non-empty line, trimmed', () => {
  assert.equal(stepSummary("\n\n   print(model.schema)\nx = 1"), 'print(model.schema)')
})

test('a shebang-like or empty comment is skipped for the summary', () => {
  assert.equal(stepSummary('#\nwalls = model.by_type("IfcWall")\n#   Walls by storey  '), 'Walls by storey')
})

test('a traceback is an error and its last exception line is reported', () => {
  assert.equal(isErrorOutput(TRACEBACK), true)
  assert.equal(errorLine(TRACEBACK), "AttributeError: entity instance of type 'IFC2X3.IfcDoor' has no attribute 'Width'")
})

test('a bare Error: line is an error', () => {
  assert.equal(isErrorOutput('some output\nError: model not loaded\n'), true)
  assert.equal(errorLine('some output\nError: model not loaded\n'), 'Error: model not loaded')
})

test('a timeout is an error', () => {
  const out = '[Timeout] Execution exceeded 60s and was interrupted.'
  assert.equal(isErrorOutput(out), true)
  assert.equal(errorLine(out), out)
})

test('normal output mentioning errors mid-line is fine', () => {
  const out = '1hOSvn6df7F8 M_Single-Flush 0.864 2.032\nno Error: here because it is mid-line\nErrorCount 0'
  assert.equal(isErrorOutput(out), false)
  assert.equal(errorLine(out), null)
})

test('rows pair code with output; the last unanswered code is running only while the turn runs', () => {
  const steps = [
    { kind: 'code' as const, text: 'print(model.schema)' },
    { kind: 'output' as const, text: 'IFC2X3\n' },
    { kind: 'code' as const, text: '# Door sizes\nfor d in doors: print(d.Width)' },
    { kind: 'output' as const, text: TRACEBACK },
    { kind: 'code' as const, text: 'print(1)' },
  ]
  const live = stepRows(steps, true)
  assert.deepEqual(
    live.map((r) => [r.summary, r.status, r.error ?? null]),
    [
      ['print(model.schema)', 'ok', null],
      ['Door sizes', 'error', "AttributeError: entity instance of type 'IFC2X3.IfcDoor' has no attribute 'Width'"],
      ['print(1)', 'running', null],
    ],
  )
  assert.equal(live[1].output, TRACEBACK)
  assert.equal(stepRows(steps, false)[2].status, 'none')
})

test('parallel tool calls: outputs pair with their codes in call order', () => {
  const steps = [
    { kind: 'code' as const, text: '# A\nprint(1)' },
    { kind: 'code' as const, text: '# B\nprint(2)' },
    { kind: 'output' as const, text: '1\n' },
  ]
  const live = stepRows(steps, true)
  assert.deepEqual(live.map((r) => [r.summary, r.status, r.output ?? null]), [
    ['A', 'ok', '1\n'],
    ['B', 'running', null],
  ])
  const done = stepRows([...steps, { kind: 'output' as const, text: TRACEBACK }], false)
  assert.deepEqual(done.map((r) => [r.summary, r.status]), [
    ['A', 'ok'],
    ['B', 'error'],
  ])
})

test('summary line counts steps, rounds seconds and mentions recovered errors only when there are some', () => {
  assert.equal(timelineSummary(6, 0, 23.4, true), 'Worked through 6 steps \u00b7 23 s')
  assert.equal(timelineSummary(1, 0, 4.6, true), 'Worked through 1 step \u00b7 5 s')
  assert.equal(timelineSummary(6, 2, 23.4, true), 'Worked through 6 steps \u00b7 23 s \u00b7 2 errors recovered')
  assert.equal(timelineSummary(3, 1, undefined, true), 'Worked through 3 steps \u00b7 1 error recovered')
  assert.equal(timelineSummary(3, 1, 10, false), 'Worked through 3 steps \u00b7 10 s \u00b7 1 error')
})
