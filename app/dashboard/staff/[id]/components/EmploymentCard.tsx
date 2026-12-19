"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import type { UserById } from "./types"
import { Field, SaveBar } from "./Field"
import { WorkHistoryModal } from "./WorkHistoryModal"
import { KhTooltip } from "@/components/ui/KhTooltip"
import { permissionSummary } from "@/app/dashboard/settings/roles/PermissionMatrix"
import type { RoleWithPermissions } from "@/app/api/modules/roles/roles.types"

// The role shown comes from the server (UserById.permission_role, joined in the same query as
// the user). It used to be looked up in a separate client fetch of all roles, so the card said
// "Not assigned" while that fetch was in flight or whenever it failed — even for an Admin.
export function EmploymentCard({ user, userId, canManageRoles, editRequest = 0 }: {
  user: UserById; userId: string; canManageRoles: boolean; editRequest?: number
}) {
  const router = useRouter()
  const cardRef = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  const [saving, startSave] = useTransition()
  const [error, setError] = useState("")
  const [showHistory, setShowHistory] = useState(false)
  const [roles, setRoles] = useState<RoleWithPermissions[]>([])
  const [rolesError, setRolesError] = useState(false)
  const [roleId, setRoleId] = useState(user.permission_role?.id ?? "")

  // Role options are only needed to change the role.
  useEffect(() => {
    if (!editing || !canManageRoles || roles.length > 0) return
    fetch("/api/roles")
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then((data: RoleWithPermissions[]) => { setRoles(Array.isArray(data) ? data : []); setRolesError(false) })
      .catch(() => setRolesError(true))
  }, [editing, canManageRoles, roles.length])

  // "Assign role" on the missing-role banner opens this card in edit mode (state adjusted
  // during render when the request counter changes; the scroll is the only effect).
  const [handledRequest, setHandledRequest] = useState(editRequest)
  if (editRequest !== handledRequest) {
    setHandledRequest(editRequest)
    setEditing(true)
  }
  useEffect(() => {
    if (editRequest === 0) return
    cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
  }, [editRequest])

  const assignedRole = user.permission_role

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const body: { is_active: boolean; role_id?: string | null } = {
      is_active: fd.get("is_active") === "true",
    }
    if (canManageRoles) body.role_id = roleId || null
    startSave(async () => {
      const res = await fetch(`/api/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (res.ok) { setEditing(false); setError(""); router.refresh() }
      else setError("Failed to save. Please try again.")
    })
  }

  const rowStyle: React.CSSProperties = {
    display: "grid", gridTemplateColumns: "140px 1fr", gap: 10,
    padding: "9px 0", borderTop: "1px solid var(--kh-border-soft)", fontSize: 12.5,
  }
  const inputStyle: React.CSSProperties = {
    background: "var(--kh-ink-50)", border: "1px solid var(--kh-border)",
    borderRadius: 6, padding: "5px 9px", fontSize: 12.5,
    fontFamily: "inherit", outline: "none", width: "100%",
  }

  return (
    <>
      {showHistory && <WorkHistoryModal userId={userId} onClose={() => setShowHistory(false)} />}

      <div className="kh-card" ref={cardRef}>
        <div className="kh-card-header">
          <span className="kh-card-title">Employment</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="kh-btn" style={{ fontSize: 12 }} onClick={() => setShowHistory(true)}>
              History
            </button>
            {!editing && (
              <button className="kh-btn" style={{ fontSize: 12 }} onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ padding: "4px 18px 4px" }}>
            <Field label="Company"    name="_company"    value={user.tenant_name    ?? "—"} disabled />
            <Field label="Department" name="_department" value={user.department_name ?? "—"} disabled />
            <Field label="Position"   name="_position"   value={user.position_name  ?? "—"} disabled />
            <Field label="Start date" name="_start_date" value={user.start_date     ?? "—"} disabled />

            {!editing ? (
              <>
                <div style={rowStyle}>
                  <span style={{ color: "var(--kh-ink-400)" }}>
                    Status
                    <KhTooltip label="What does Inactive mean?">
                      Inactive is just a label for record-keeping — it doesn&apos;t block their login or remove them from any list. To fully remove someone, delete their profile instead.
                    </KhTooltip>
                  </span>
                  <span style={{ color: user.user.is_active ? "#3A8C50" : "var(--kh-ink-500)" }}>
                    {user.user.is_active ? "Active" : "Inactive"}
                  </span>
                </div>
                <div style={rowStyle}>
                  <span style={{ color: "var(--kh-ink-400)" }}>
                    Permissions role
                    <KhTooltip label="Role vs. Permissions role">
                      This is different from the "Role" job title above — it&apos;s what actually controls what this person can see and do in Kinderhub. Managed under Settings → Roles &amp; permissions.
                    </KhTooltip>
                  </span>
                  {assignedRole ? (
                    <span style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--kh-ink-800)" }}>
                      <span style={{ width: 7, height: 7, borderRadius: "50%", background: assignedRole.color ?? "var(--kh-ink-300)", flexShrink: 0 }} />
                      {assignedRole.name}
                    </span>
                  ) : (
                    <span style={{ color: "#B07A1A", fontWeight: 500 }}>⚠ Not assigned</span>
                  )}
                </div>
              </>
            ) : (
              <>
                <div style={rowStyle}>
                  <label htmlFor="is_active" style={{ color: "var(--kh-ink-400)", alignSelf: "center" }}>Status</label>
                  <select id="is_active" name="is_active" defaultValue={user.user.is_active ? "true" : "false"} style={inputStyle}>
                    <option value="true">Active</option>
                    <option value="false">Inactive</option>
                  </select>
                </div>
                <div style={rowStyle}>
                  <label htmlFor="role_id" style={{ color: "var(--kh-ink-400)", alignSelf: "center" }}>
                    Permissions role
                  </label>
                  {canManageRoles ? (
                    <select id="role_id" name="role_id" value={roleId} onChange={e => setRoleId(e.target.value)} style={inputStyle} disabled={roles.length === 0 && !rolesError}>
                      <option value="">{roles.length === 0 && !rolesError ? "Loading roles…" : "Not assigned"}</option>
                      {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  ) : (
                    <span style={{ color: assignedRole ? "var(--kh-ink-800)" : "var(--kh-ink-300)", alignSelf: "center" }}>
                      {assignedRole?.name ?? "Not assigned"}
                    </span>
                  )}
                </div>
                {canManageRoles && rolesError && (
                  <div style={{ padding: "0 0 6px", fontSize: 11.5, color: "#D2592F" }}>Couldn&apos;t load roles. Close and try again.</div>
                )}
                {canManageRoles && roleId && (
                  <div style={{ padding: "0 0 6px", fontSize: 11.5, color: "var(--kh-ink-400)" }}>
                    {permissionSummary(roles.find(r => r.id === roleId)?.permissions ?? [])}
                  </div>
                )}
              </>
            )}
          </div>
          {error && <p style={{ padding: "0 18px", fontSize: 12, color: "#D2592F" }}>{error}</p>}
          {editing && <SaveBar saving={saving} onCancel={() => { setEditing(false); setError("") }} />}
        </form>
      </div>
    </>
  )
}
