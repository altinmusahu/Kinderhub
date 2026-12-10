"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react"
import Link from "next/link"
import { ChevronDown, Sparkles, RotateCcw, Send } from "lucide-react"
import { parseSseBuffer } from "@/lib/assistant/sse"

type ChatLink = { knowledge_id: string; label: string; href: string }
type ChatMessage = {
  key: string
  role: "user" | "assistant"
  content: string
  links: ChatLink[]
  id?: string                     // DB id once the answer is saved (needed for feedback)
  feedback?: "up" | "down"
  streaming?: boolean
}
type Status = "idle" | "streaming" | "quota" | "error"

const STARTERS = [
  "Where do I change an employee's salary?",
  "How do I add a child to a class waitlist?",
  "Where can I export the families list?",
]

const MAX_CHARS = 1000

let keySeq = 0
const nextKey = () => `m${++keySeq}`

export default function AssistantPanel({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [input, setInput] = useState("")
  const [status, setStatus] = useState<Status>("idle")
  const [notice, setNotice] = useState<string | null>(null)
  const [commentFor, setCommentFor] = useState<string | null>(null)
  const [comment, setComment] = useState("")

  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [messages, notice])

  useEffect(() => () => abortRef.current?.abort(), [])

  // Focus trap + Esc to close.
  const onKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== "Tab" || !panelRef.current) return
    const focusables = panelRef.current.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
    if (!focusables.length) return
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }, [onClose])

  const patchAssistant = (key: string, fn: (m: ChatMessage) => ChatMessage) =>
    setMessages((ms) => ms.map((m) => (m.key === key ? fn(m) : m)))

  async function ask(question: string) {
    const text = question.trim()
    if (!text || status === "streaming") return
    setInput("")
    setNotice(null)
    setStatus("streaming")

    const assistantKey = nextKey()
    setMessages((ms) => [
      ...ms,
      { key: nextKey(), role: "user", content: text, links: [] },
      { key: assistantKey, role: "assistant", content: "", links: [], streaming: true },
    ])

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, ...(conversationId ? { conversationId } : {}) }),
        signal: controller.signal,
      })

      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}))
        setMessages((ms) => ms.filter((m) => m.key !== assistantKey))
        setNotice(body.error ?? "Something went wrong. Please try again.")
        setStatus(body.code === "quota_exceeded" ? "quota" : "error")
        return
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let failed = false
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const { events, rest } = parseSseBuffer(buffer)
        buffer = rest
        for (const { event, data } of events) {
          const d = data as Record<string, unknown>
          if (event === "meta") setConversationId(String(d.conversationId))
          else if (event === "delta") patchAssistant(assistantKey, (m) => ({ ...m, content: m.content + String(d.text ?? "") }))
          else if (event === "link") patchAssistant(assistantKey, (m) => ({ ...m, links: [...m.links, d as unknown as ChatLink] }))
          else if (event === "done") patchAssistant(assistantKey, (m) => ({ ...m, id: String(d.messageId), streaming: false }))
          else if (event === "error") { failed = true; setNotice(String(d.error ?? "Something went wrong.")) }
        }
      }
      patchAssistant(assistantKey, (m) => ({ ...m, streaming: false }))
      setMessages((ms) => ms.filter((m) => !(m.key === assistantKey && !m.content)))
      setStatus(failed ? "error" : "idle")
    } catch (e) {
      if ((e as Error).name === "AbortError") return
      setMessages((ms) => ms.filter((m) => !(m.key === assistantKey && !m.content)))
      patchAssistant(assistantKey, (m) => ({ ...m, streaming: false }))
      setNotice("Couldn't reach the assistant. Check your connection and try again.")
      setStatus("error")
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      inputRef.current?.focus()
    }
  }

  function newChat() {
    abortRef.current?.abort()
    setMessages([])
    setConversationId(null)
    setStatus("idle")
    setNotice(null)
    setCommentFor(null)
    setInput("")
    inputRef.current?.focus()
  }

  async function sendFeedback(msg: ChatMessage, feedback: "up" | "down", feedbackComment?: string) {
    if (!msg.id) return
    patchAssistant(msg.key, (m) => ({ ...m, feedback }))
    await fetch(`/api/assistant/messages/${msg.id}/feedback`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedback, ...(feedbackComment ? { comment: feedbackComment } : {}) }),
    }).catch(() => {})
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    ask(input)
  }

  const streaming = status === "streaming"
  const locked = status === "quota"

  return (
    <div
      id={id}
      ref={panelRef}
      className="kh-support-window"
      role="dialog"
      aria-modal="false"
      aria-labelledby="kh-support-title"
      hidden={!open}
      onKeyDown={onKeyDown}
    >
      <div className="kh-support-header">
        <span className="kh-support-avatar" aria-hidden="true"><Sparkles size={18} /></span>
        <div className="kh-support-heading">
          <h2 id="kh-support-title" className="kh-support-title">Kinderhub Assistant <span className="kh-support-ai-badge">AI</span></h2>
          <p className="kh-support-subtitle">Your AI assistant for using Kinderhub</p>
        </div>
        <button
          type="button"
          className="kh-support-header-btn"
          onClick={newChat}
          disabled={messages.length === 0 && !notice}
          aria-label="Start a new chat"
          title="New chat"
        >
          <RotateCcw size={15} aria-hidden="true" />
        </button>
        <button type="button" className="kh-support-header-btn" onClick={onClose} aria-label="Minimize AI assistant" title="Minimize">
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      </div>

      <div ref={logRef} className="kh-support-log" role="log" aria-live="polite" aria-busy={streaming}>
        <div className="kh-support-row kh-support-row--assistant">
          <div className="kh-support-bubble kh-support-bubble--assistant">
            Hi! 👋 I’m the Kinderhub AI assistant. I can help you find your way around the app. Ask me how to do something, in any language.
          </div>
        </div>

        {messages.length === 0 && (
          <div className="kh-support-chips" aria-label="Suggested questions">
            {STARTERS.map((q) => (
              <button key={q} type="button" className="kh-support-chip" onClick={() => ask(q)} disabled={locked}>
                {q}
              </button>
            ))}
          </div>
        )}

        {messages.map((m) => (
          <div key={m.key} className={`kh-support-row kh-support-row--${m.role}`}>
            <div className={`kh-support-bubble kh-support-bubble--${m.role}`}>
              {m.streaming && !m.content ? (
                <span className="kh-support-typing" aria-label="Assistant is typing"><i /><i /><i /></span>
              ) : (
                m.content
              )}

              {m.links.length > 0 && (
                <div className="kh-support-links">
                  {m.links.map((l) => (
                    <Link key={l.href} href={l.href} className="kh-support-link" onClick={onClose}>
                      {l.label} →
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {m.role === "assistant" && m.id && !m.streaming && (
              <>
                <div className="kh-support-feedback">
                  <button type="button" aria-label="Helpful" aria-pressed={m.feedback === "up"} onClick={() => sendFeedback(m, "up")}>👍</button>
                  <button
                    type="button"
                    aria-label="Not helpful"
                    aria-pressed={m.feedback === "down"}
                    onClick={() => { sendFeedback(m, "down"); setCommentFor(m.key); setComment("") }}
                  >👎</button>
                </div>
                {commentFor === m.key && (
                  <form
                    className="kh-support-feedback-form"
                    onSubmit={(e) => { e.preventDefault(); sendFeedback(m, "down", comment.trim()); setCommentFor(null) }}
                  >
                    <input
                      autoFocus
                      value={comment}
                      maxLength={1000}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="What was wrong? (optional)"
                      aria-label="What was wrong with this answer?"
                    />
                    <button type="submit" className="kh-btn" style={{ fontSize: 12 }}>Send</button>
                    <button type="button" className="kh-btn" style={{ fontSize: 12 }} onClick={() => setCommentFor(null)}>Skip</button>
                  </form>
                )}
              </>
            )}
          </div>
        ))}

        {notice && (
          <div className={`kh-support-alert${status === "error" ? " kh-support-alert--error" : ""}`} role="alert">
            {notice}
          </div>
        )}
      </div>

      <form className="kh-support-composer" onSubmit={onSubmit}>
        <textarea
          ref={inputRef}
          rows={1}
          value={input}
          maxLength={MAX_CHARS}
          disabled={locked}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(input) }
          }}
          placeholder={locked ? "Monthly question limit reached" : "Type your question…"}
          aria-label="Your question"
        />
        <button type="submit" className="kh-support-send" disabled={streaming || locked || !input.trim()} aria-label="Send question">
          <Send size={16} aria-hidden="true" />
        </button>
      </form>
      <p className="kh-support-footnote">
        AI answers can be wrong. The assistant cannot see your kindergarten&apos;s records.
      </p>
    </div>
  )
}
