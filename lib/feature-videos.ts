// "Watch how it works" explainer videos. Safe to import in client components: no object keys here.
// Adding a video = one entry here + its object key in lib/feature-videos.server.ts + the button on its page.

export type FeatureVideo = { title: string; durationLabel: string }

export const FEATURE_VIDEOS = {
  enrollment: { title: "Enrollment", durationLabel: "1:22" },
  roster: { title: "Staff roster", durationLabel: "1:11" },
  supervision: { title: "Supervision report", durationLabel: "1:14" },
  classes: { title: "Classes", durationLabel: "1:25" },
} as const satisfies Record<string, FeatureVideo>

export type FeatureVideoSlug = keyof typeof FEATURE_VIDEOS

export function isFeatureVideoSlug(slug: string): slug is FeatureVideoSlug {
  return Object.hasOwn(FEATURE_VIDEOS, slug)
}
