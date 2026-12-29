import "server-only"
import type { FeatureVideoSlug } from "./feature-videos"

/** Object keys in the private Railway bucket. Never sent to the client; a missing slug fails the typecheck. */
export const FEATURE_VIDEO_KEYS: Record<FeatureVideoSlug, string> = {
  enrollment: "EnrollmentStory.mp4",
  roster: "RosterStory.mp4",
  supervision: "SupervisionStory.mp4",
  classes: "ClassesStory.mp4",
}
