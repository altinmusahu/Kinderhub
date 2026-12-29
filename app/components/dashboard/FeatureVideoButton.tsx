"use client"

import { useCallback, useRef, useState } from "react"
import { CirclePlay, Loader2 } from "lucide-react"
import { Modal } from "@/components/ui/Modal"
import { FEATURE_VIDEOS, type FeatureVideoSlug } from "@/lib/feature-videos"

/** "Watch how it works": opens the module's explainer video. The video is only requested while open. */
export function FeatureVideoButton({ slug }: { slug: FeatureVideoSlug }) {
  const { title, durationLabel } = FEATURE_VIDEOS[slug]
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const close = useCallback(() => {
    // Esc in full screen only leaves full screen.
    if (document.fullscreenElement) return
    setOpen(false)
    buttonRef.current?.focus()
  }, [])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="kh-btn kh-video-btn"
        aria-haspopup="dialog"
        aria-label={`Watch how it works: ${title} (${durationLabel})`}
        onClick={() => setOpen(true)}
      >
        <CirclePlay size={14} />
        <span>Watch<span className="kh-video-btn-more"> how it works</span></span>
        <span className="kh-video-btn-more kh-video-btn-time">{durationLabel}</span>
      </button>
      <Modal open={open} onClose={close} title={title} sub={`How it works · ${durationLabel}`} width={960}>
        <FeatureVideoPlayer slug={slug} title={title} />
      </Modal>
    </>
  )
}

/** Mounted only while the modal is open, so closing it stops the sound and resets the state. */
function FeatureVideoPlayer({ slug, title }: { slug: FeatureVideoSlug; title: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")

  return (
    <div className="kh-video-frame">
      {status === "error" ? (
        <div role="alert" className="kh-video-overlay">
          <span>The video couldn&apos;t be loaded. Please try again.</span>
          <button type="button" className="kh-btn" onClick={() => setStatus("loading")}>Retry</button>
        </div>
      ) : (
        <>
          <video
            src={`/api/feature-videos/${slug}`}
            aria-label={`${title}: how it works`}
            controls
            autoPlay
            playsInline
            preload="metadata"
            onLoadedMetadata={() => setStatus("ready")}
            onError={() => setStatus("error")}
          />
          {status === "loading" && (
            <div role="status" className="kh-video-overlay kh-video-overlay--loading">
              <Loader2 size={22} className="kh-spin" aria-hidden />
              <span>Loading video…</span>
            </div>
          )}
        </>
      )}
    </div>
  )
}
