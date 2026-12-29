import { NextRequest, NextResponse } from "next/server"
import { getTenant } from "@/lib/get-tenant"
import { isFeatureVideoSlug } from "@/lib/feature-videos"
import { FEATURE_VIDEO_KEYS } from "@/lib/feature-videos.server"
import { presignedGetUrl } from "@/lib/railway-bucket"

type Params = { params: Promise<{ slug: string }> }

const EXPIRES_IN_SECONDS = 6 * 60 * 60
const NO_STORE = { "Cache-Control": "no-store" }

/** Redirects to a temporary bucket URL: the browser loads the video from the bucket, so seeking works. */
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    await getTenant()
    const { slug } = await params
    if (!isFeatureVideoSlug(slug)) return NextResponse.json({ error: "Video not found" }, { status: 404, headers: NO_STORE })

    const url = await presignedGetUrl(FEATURE_VIDEO_KEYS[slug], { expiresInSeconds: EXPIRES_IN_SECONDS, contentType: "video/mp4" })
    return NextResponse.redirect(url, { status: 302, headers: NO_STORE })
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE })
    }
    console.error("[feature-videos]", error instanceof Error ? error.message : "Unknown error")
    return NextResponse.json({ error: "Video is unavailable right now" }, { status: 503, headers: NO_STORE })
  }
}
