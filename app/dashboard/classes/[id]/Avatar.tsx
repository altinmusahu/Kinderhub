import { initialsFromName } from "@/components/ui/helper"

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      width: size, height: size, borderRadius: Math.round(size * 0.3),
      background: "var(--kh-peach-bg)", color: "var(--kh-peach-d)",
      fontSize: size * 0.38, fontWeight: 700, flexShrink: 0,
    }}>
      {initialsFromName(name)}
    </span>
  )
}
