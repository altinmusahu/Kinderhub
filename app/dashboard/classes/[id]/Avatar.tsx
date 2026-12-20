import { NoPhoto } from "@/components/consent/Badges"
import { initialsFromName } from "@/components/ui/helper"

export function Avatar({ name, size = 28, noPhoto }: { name: string; size?: number; noPhoto?: boolean }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      position: "relative", width: size, height: size, borderRadius: Math.round(size * 0.3),
      background: "var(--kh-peach-bg)", color: "var(--kh-peach-d)",
      fontSize: size * 0.38, fontWeight: 700, flexShrink: 0,
    }}>
      {initialsFromName(name)}
      {noPhoto && <NoPhoto />}
    </span>
  )
}
