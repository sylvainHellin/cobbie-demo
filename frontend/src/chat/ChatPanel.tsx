import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { transcribe } from '../api'
import { AgentTurn } from './AgentTurn'
import type { ChipKey, Message } from './types'
import { MAX_SECONDS, startRecording, type Recording } from './voice'

type VoiceState = 'idle' | 'starting' | 'recording' | 'transcribing'

const SUGGESTIONS = [
  'How many doors are there and on which storeys?',
  'Show me all the walls',
  'What is the total floor area of the spaces?',
  'Which rooms are on the ground floor?',
]

interface Props {
  messages: Message[]
  running: boolean
  /** Why the input is disabled, or null when chatting is possible. */
  blocked: string | null
  activeChip: ChipKey | null
  onSend: (text: string) => void
  onNewChat: () => void
  onChip: (key: ChipKey, globalIds: string[], label: string) => void
  onElementClick: (globalId: string) => void
}

export function ChatPanel({ messages, running, blocked, activeChip, onSend, onNewChat, onChip, onElementClick }: Props) {
  const [text, setText] = useState('')
  const [voice, setVoice] = useState<VoiceState>('idle')
  const [seconds, setSeconds] = useState(0)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const recording = useRef<Recording | null>(null)
  const starting = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const disabled = running || blocked !== null

  // Release the microphone if the panel goes away mid-recording.
  useEffect(() => () => recording.current?.cancel(), [])

  const stopRecording = async () => {
    const rec = recording.current
    if (!rec) return
    recording.current = null
    setVoice('transcribing')
    try {
      const spoken = await transcribe(await rec.stop())
      if (spoken) setText((prev) => (prev.trim() ? `${prev.trimEnd()} ${spoken}` : spoken))
      else setVoiceError('No speech recognised.')
    } catch (e) {
      setVoiceError(e instanceof Error ? e.message : String(e))
    } finally {
      setVoice('idle')
      input.current?.focus()
    }
  }

  // Elapsed time while recording; the speech model takes at most MAX_SECONDS.
  useEffect(() => {
    if (voice !== 'recording') return
    const t0 = Date.now()
    const id = window.setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000)
      setSeconds(s)
      if (s >= MAX_SECONDS) void stopRecording()
    }, 250)
    return () => window.clearInterval(id)
  }, [voice])

  const toggleVoice = async () => {
    if (voice === 'recording') return stopRecording()
    // The ref blocks a second click while getUserMedia (or its permission prompt) is pending,
    // which would open a second stream and leak the first.
    if (voice !== 'idle' || disabled || starting.current) return
    starting.current = true
    setVoiceError(null)
    setVoice('starting')
    try {
      recording.current = await startRecording()
      setSeconds(0)
      setVoice('recording')
    } catch (e) {
      setVoiceError(e instanceof Error ? `Microphone: ${e.message}` : String(e))
      setVoice('idle')
    } finally {
      starting.current = false
    }
  }

  useEffect(() => {
    const el = list.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])

  const send = (value: string) => {
    const q = value.trim()
    if (!q || disabled || voice !== 'idle') return
    onSend(q)
    setText('')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send(text)
    }
  }

  return (
    <section className="chat">
      <header className="chat-head">
        <span className="chat-title">Ask about the model</span>
        <button className="btn" onClick={onNewChat} disabled={running || messages.length === 0}>
          New chat
        </button>
      </header>

      <div className="chat-list" ref={list}>
        {messages.length === 0 && (
          <div className="chat-empty">
            <p className="muted">{blocked ?? 'Try one of these questions:'}</p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="suggestion" onClick={() => send(s)} disabled={disabled}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="msg user">
              {m.text}
            </div>
          ) : (
            <AgentTurn key={m.id} msg={m} activeChip={activeChip} onChip={onChip} onElementClick={onElementClick} />
          ),
        )}
      </div>

      {voiceError && (
        <div className="voice-error" role="alert" data-testid="voice-error">
          {voiceError}
        </div>
      )}
      <div className="chat-input">
        <textarea
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={blocked ?? (running ? 'The agent is answering\u2026' : 'Ask a question (Enter to send, Shift+Enter for a new line)')}
          disabled={disabled}
          rows={2}
          data-testid="chat-input"
        />
        <button
          className={`btn mic ${voice}`}
          onClick={() => void toggleVoice()}
          disabled={voice === 'starting' || voice === 'transcribing' || (voice === 'idle' && disabled)}
          title={voice === 'recording' ? 'Stop and transcribe' : voice === 'transcribing' ? 'Transcribing\u2026' : `Speak your question (up to ${MAX_SECONDS} s)`}
          aria-label={voice === 'recording' ? 'Stop recording' : 'Voice input'}
          data-testid="mic"
        >
          {voice === 'recording' ? (
            <>
              <span className="mic-dot" />
              {`0:${String(seconds).padStart(2, '0')}`}
            </>
          ) : voice === 'transcribing' ? (
            <span className="spinner small" />
          ) : (
            <MicIcon />
          )}
        </button>
        <button className="btn primary" onClick={() => send(text)} disabled={disabled || !text.trim() || voice !== 'idle'}>
          Send
        </button>
      </div>
    </section>
  )
}

function MicIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="17" x2="12" y2="22" />
    </svg>
  )
}
