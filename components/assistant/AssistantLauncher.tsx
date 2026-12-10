"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Sparkles, X } from "lucide-react"
import AssistantPanel from "./AssistantPanel"

const ENABLED = process.env.NEXT_PUBLIC_AI_ASSISTANT_ENABLED === "true"
const PANEL_ID = "kh-support-chat"

const noopSubscribe = () => () => {}
const useIsMac = () =>
  useSyncExternalStore(noopSubscribe, () => /Mac|iPhone|iPad/.test(navigator.platform), () => false)

// Support-chat bubble in the bottom-right corner. Click (or Ctrl/Cmd+J) opens the chat window
// above it; clicking again closes it. The window stays mounted after the first open so the
// conversation survives closing and reopening.
export default function AssistantLauncher() {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const isMac = useIsMac()

  const toggle = useCallback(() => {
    setMounted(true)
    setOpen((v) => !v)
  }, [])
  const hide = useCallback(() => setOpen(false), [])

  // Return focus to the bubble when the chat closes.
  useEffect(() => {
    if (wasOpen.current && !open) launcherRef.current?.focus()
    wasOpen.current = open
  }, [open])

  useEffect(() => {
    if (!ENABLED) return
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [toggle])

  if (!ENABLED) return null

  const shortcut = isMac ? "⌘J" : "Ctrl+J"

  return (
    <>
      {mounted && <AssistantPanel id={PANEL_ID} open={open} onClose={hide} />}
      <button
        ref={launcherRef}
        type="button"
        className={`kh-support-launcher${open ? " kh-support-launcher--open" : ""}`}
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={mounted ? PANEL_ID : undefined}
        aria-label={open ? "Close AI assistant" : `Open AI assistant (${shortcut})`}
        title={open ? "Close" : `Ask the AI assistant (${shortcut})`}
      >
        {open ? <X size={22} aria-hidden="true" /> : <Sparkles size={24} aria-hidden="true" />}
      </button>
    </>
  )
}
