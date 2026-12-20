## Table `users`

Data table of user, that we register information, role and other properties

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary Unique |
| `name` | `varchar` |  |
| `lastname` | `varchar` |  |
| `phone_number` | `text` |  |
| `personal_number` | `text` |  |
| `created_at` | `date` |  |
| `is_active` | `bool` |  |
| `date_of_birth` | `date` |  |
| `tenant_id` | `uuid` |  |
| `password_hash` | `text` |  |
| `is_first_login_executed` | `bool` |  |
| `email` | `text` |  Unique |
| `role_id` | `uuid` | Nullable, references `roles(id)` — added via `supabase/migrations/20260714100342_add_users_role_id.sql` |
| `preferred_language` | `text` | Nullable, `de`/`fr`/`it`/`en` (check `users_preferred_language_valid`); null = the organisation's default — `20261221120000` |

> **Correction**: the old free-text `role` column documented here previously has since been **dropped** from the live table (confirmed by direct query — `select role from users` now fails with `column users.role does not exist`). `SessionPayload.role` (JWT claim) and code paths that still write/read `users.role` (`UserRepository.createWithId`, `user.types.ts`) are now out of sync with the schema — `POST /api/users` currently fails with `Could not find the 'role' column of 'users' in the schema cache`. See PROJECT_OVERVIEW.md Known Issues.

## Table `roles`

Tenant-editable role definitions for the Roles & Permissions system. See PROJECT_OVERVIEW.md → "Roles & Permissions System" for the full design.

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary Unique, default `gen_random_uuid()` |
| `tenant_id` | `uuid` |  |
| `name` | `text` |  |
| `color` | `text` | Nullable |
| `is_system` | `bool` | default `false` — true for the 5 seeded roles (Owner/Admin/Lead Teacher/Assistant/Staff); can't be deleted |
| `is_owner_role` | `bool` | default `false` — true only for the Owner role; immutable (can't be renamed, recolored, deleted, or have permissions changed) |
| `created_at` | `timestamptz` | default `now()` |

No `unique(tenant_id, name)` — enforced at the application layer instead (`RolesService`).

## Table `role_permissions`

One row per (role, resource) pair.

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary Unique, default `gen_random_uuid()` |
| `tenant_id` | `uuid` |  |
| `role_id` | `uuid` | FK → `roles(id)`, `ON DELETE CASCADE` |
| `resource` | `text` | One of the keys in `lib/permissions/resources.ts` (`RESOURCES`) |
| `level` | `text` | One of `none`/`view`/`edit`/`full`/`own_only`, default `'none'` |
| `updated_at` | `timestamptz` | default `now()` |

`UNIQUE(role_id, resource)` — one level per role per resource.

## Table `tenants`

Data table of tenant, that a client is registered

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `name` | `text` |  |
| `slug` | `text` |  Unique |
| `created_at` | `date` |  |

## Table `subscription_plans`

Data table of subscription plans

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `code` | `text` |  Unique |
| `Name` | `text` |  |
| `yearly_price` | `numeric` |  |
| `is_active` | `bool` |  Nullable |

## Table `tenant_subscriptions`

Data table of tenant who is subscribe in platform

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` |  |
| `plan_id` | `uuid` |  |
| `status` | `subscription_status` |  |
| `starts_at` | `date` |  |
| `ends_at` | `date` |  |
| `price_at_purchase` | `numeric` |  |
| `auto_renew` | `bool` |  Nullable |
| `created_at` | `timestamptz` |  |

## Table `departments`

Data table of departments in platform, based on Tenant Id

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `name` | `varchar` |  |
| `is_active` | `bool` |  |
| `tenant_id` | `uuid` |  |
| `location_id` | `uuid` |  Nullable |

## Table `locations`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` |  |
| `name` | `varchar` |  |
| `street` | `varchar` |  |
| `house_number` | `varchar` |  Nullable |
| `postal_code` | `varchar` |  Nullable |
| `city` | `varchar` |  |
| `country` | `varchar` |  |
| `licensed_places` | `integer` | Nullable, 1–1000 (check `locations_licensed_places_positive`). Places in the operating licence — `20261221120200` |

## Table `work_tracking`

Data table of work tracking for an user

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` |  |
| `department_id` | `uuid` |  Nullable |
| `start_date` | `date` |  |
| `end_date` | `date` |  Nullable |
| `responsible_user_id` | `uuid` |  Nullable |
| `user_id` | `uuid` |  |
| `position_name` | `text` |  Nullable |
| `qualification_level` | `text` | Nullable (= not set). `qualified / in_training / assistant / intern / other` (Zod). `20261220150000` |
| `counts_toward_ratio` | `boolean` | NOT NULL, default true |
| `employment_percentage` | `numeric(5,2)` | Nullable; > 0 and ≤ 100 (Pensum) |
| `thirteenth_salary` / `withholding_tax` | `boolean` | Payroll only. Both default to false |
| `withholding_canton` / `withholding_code` | `text` | Required when withholding is enabled |
| `children_allowances` | `integer` | Nonnegative count, default 0 |

## Table `families`

Data table of families

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `name` | `text` |  |
| `status` | `text` |  |
| `plan` | `text` |  |
| `balance` | `numeric` |  |
| `created_at` | `date` |  |
| `tenant_id` | `uuid` |  |

## Table `parents`

Data table of parents

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `family_id` | `uuid` |  |
| `firstname` | `text` |  |
| `lastname` | `text` |  |
| `date_of_birth` | `date` |  |
| `personal_number` | `text` |  |
| `is_active` | `bool` |  |
| `phone_number` | `text` |  |
| `address` | `text` |  |
| `created_at` | `date` |  |
| `pick_up` | `bool` |  |
| `tenant_id` | `uuid` |  |
| `preferred_language` | `text` | Nullable, `de`/`fr`/`it`/`en` (check `parents_preferred_language_valid`); null = the organisation's default — `20261221120000` |

## Table `documents`

Data table of documents per kids

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `file_url` | `text` |  |
| `created_at` | `date` |  |
| `kid_id` | `uuid` |  Nullable |
| `user_id` | `uuid` |  Nullable |
| `family_id` | `uuid` |  Nullable |
| `tenant_id` | `uuid` |  |
| `class_curriculum_id` | `uuid` |  Nullable |
| `class_id` | `uuid` |  Nullable |

## Table `classes`

Data table of classes that are kids registered to

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` | FK → `tenants(id)`. Added and backfilled (lead teacher → assistant → location tenant) by `20261219110000_classes_tenant_id.sql`; NOT NULL once every class has one. Every classes query filters on it |
| `name` | `text` |  |
| `average_year` | `text` | Nullable. **Deprecated** — replaced by the two columns below, no longer written (`20261219100000_class_age_range_months.sql`) |
| `min_age_months` | `int` | Nullable. Youngest admitted age in completed months, inclusive ("3–5" → 36) |
| `max_age_months` | `int` | Nullable. Oldest admitted age in completed months, inclusive ("3–5" → 71). Check: both null, or 0 ≤ min ≤ max ≤ 216 |
| `location_id` | `uuid` |  |
| `capacity` | `numeric` |  |
| `lead_user_id` | `uuid` |  |
| `assistant_user_id` | `uuid` |  |
| `schedule` | `json` |  |
| `starts_at` | `date` |  Nullable |
| `ends_at` | `date` |  Nullable |

## Table `waitlists`

Data table of waitlist classes

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `kid_id` | `uuid` |  |
| `class_id` | `uuid` | Nullable (since `20261220140100`): an enquiry for "any class" |
| `created_at` | `date` | When the child went on the list (waiting-time points) |
| `tenant_id` | `uuid` |  |
| `stage` | `text` | NOT NULL, default `'enquiry'`. `WAITLIST_STAGES` (Zod) |
| `desired_start_date` | `date` | Nullable |
| `desired_days` | `jsonb` | Nullable. Weekday → `full / half_am / half_pm / none` |
| `location_id` | `uuid` | Nullable, FK → `locations(id)` on delete set null |
| `source` | `text` | Nullable. `ENQUIRY_SOURCES` (Zod) |
| `sibling_enrolled` / `employer_partner` | `boolean` | NOT NULL, default false |
| `priority_score` | `integer` | NOT NULL, default 0. Snapshot at the last save; lists show the live score |
| `notes` | `text` | Nullable. No health details |
| `updated_at` | `timestamptz` | default `now()` |

This is the enrollment pipeline; see "Enrollment and weekday places" below.

## Table `kids`

Data table of kids per family

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `family_id` | `uuid` |  |
| `firstname` | `text` |  |
| `lastname` | `text` |  |
| `date_of_birth` | `date` |  |
| `personal_number` | `text` |  Nullable |
| `gender` | `text` |  |
| `created_at` | `date` |  |
| `class_id` | `uuid` |  Nullable |
| `tenant_id` | `uuid` |  |

## Table `billing`

Invoice header (one row per invoice). Since 20 Dec 2026 real invoicing: see **Invoicing** at the end.

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `invoice_number` | `text` | Unique per tenant (`billing_tenant_invoice_number_idx`). Null while draft; set only by `issue_invoice()` |
| `family_id` | `uuid` | Nullable (subsidy-programme invoices) |
| `amount` | `numeric` | **Legacy** (major units), still written = total; dropped by `20261220190100` |
| `due_date` | `date` |  |
| `status` | `text` | `draft, issued, partially_paid, paid, overdue, void` (Zod) |
| `tenant_id` | `uuid` | NOT NULL, FK |
| … | | invoicing columns: see **Invoicing** |

## Table `activities`

Data table of activities

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `executor_id` | `uuid` |  |
| `activity` | `text` |  |
| `created_at` | `timestamptz` |  |
| `tenant_id` | `uuid` |  |
| `entity_type` | `text` | Nullable. The `ActivityEntity` the row is about (`20261219100200_activities_entity_refs.sql`) |
| `entity_id` | `uuid` | Nullable. Id of the record the row is about; used to scope a detail page's feed (`ActivitiesRepository.findByEntityIds`). Null on rows logged before this column existed |

## Table `kid_attendance`

Data table of kid attendance

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `kid_id` | `uuid` |  |
| `class_id` | `uuid` |  |
| `date` | `date` |  |
| `check_in` | `timestamptz` |  Nullable |
| `check_out` | `timestamptz` |  Nullable |
| `checked_in_by` | `uuid` |  |
| `checked_out_by` | `uuid` |  Nullable |
| `check_out_to` | `uuid` |  Nullable |
| `back_up_check_out_to` | `text` |  Nullable |
| `pickup_note` | `text` |  Nullable |
| `status` | `text` |  Nullable |
| `absent_reason` | `text` |  Nullable |
| `tenant_id` | `uuid` |  |
| `created_at` | `timestamptz` |  |
| `picked_up_by_type` | `text` | Nullable. `'guardian'` or `'authorised_pickup'` (Zod). Required on check-out since `20261219120300_attendance_pickup_and_menu_allergens.sql` |
| `picked_up_by_id` | `uuid` | Nullable. `parents.id` or `kid_authorised_pickups.id` (no FK: either table) |
| `picked_up_by_name` | `text` | Nullable. Name at check-out time, kept if the person is later removed |

`check_out_to` and `back_up_check_out_to` are read-only legacy: never written, shown only for rows recorded before `picked_up_by_*`. New check-outs write only `picked_up_by_type/id/name`. The "released to" filter matches `picked_up_by_id` or, for old rows, `check_out_to`.

## Table `incidents`

One row per incident. Extended (not replaced) by `20261220130000_incidents_workflow_columns.sql`; type/severity normalised by `20261220130100`. Module: `app/api/modules/incidents/`. Text values are validated with Zod; legacy values are also normalised on read.

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` | FK → `tenants(id)` |
| `kid_id` | `uuid` |  |
| `class_id` | `uuid` | Nullable, FK → `classes(id)` on delete set null. Backfilled from the child's class at migration time |
| `reported_by` | `uuid` |  |
| `incident_type` | `text` | `injury, illness, behaviour, allergy_reaction, medication_error, near_miss, other`. The first four are **health types** |
| `severity` | `text` | `minor, moderate, serious` |
| `status` | `text` | NOT NULL default `'submitted'`. `draft, submitted, reviewed, acknowledged, closed` |
| `occurred_at` | `timestamptz` | NOT NULL default `now()` (backfilled from `created_at`) |
| `location_text`, `witnesses_text` | `text` | Nullable |
| `description` | `text` | Health detail* |
| `action_taken`, `first_aid_given`, `follow_up_notes` | `text` | Nullable. Health detail* |
| `follow_up_needed` | `bool` | NOT NULL default `false` |
| `parent_notified` | `bool` | Kept in step with `notified_at` (legacy) |
| `notified_at` | `timestamptz` | **Nullable** (was NOT NULL): set when a parent is notified |
| `notified_method` | `text` | Nullable. `in_person, phone, app, email` |
| `reviewed_by` / `reviewed_at` | `uuid` / `timestamptz` | Nullable. FK → `users(id)` on delete set null |
| `parent_ack_at` | `timestamptz` | Nullable |
| `parent_ack_by_parent_id` | `uuid` | Nullable, FK → `parents(id)` on delete set null |
| `parent_ack_comment` | `text` | Nullable. Health detail* |
| `created_at` | `date` |  |
| `updated_at` | `timestamptz` | default `now()` |

\* On **health types**, these fields are sensitive (resource `incident_health`, D6): returned only with `incident_health` view, every view / edit / export logged in `sensitive_data_access_log` (contexts `class_incidents`, `kid_incidents`, `incident_report`); otherwise `null` with `details_hidden: true`. Never in exports or AI calls; activity and notification texts name only the child.

**Workflow** (`IncidentsService`, enforced with a conditional UPDATE on `status`): `draft → submitted → reviewed` (class lead teacher or `incidents: full`) `→ parent notified` (sets `notified_*`, issues a `parent_action_tokens` link, purpose `incident_ack`, 14 days, single use) `→ acknowledged` (parent on `/p/<token>`: "I have read this report" + comment) `→ closed` (reviewer). Report fields are editable while draft/submitted; follow-up fields until closed; delete only before review. On submit, `serious`, `allergy_reaction` and `medication_error` notify the Owner and Admin roles (`notifications`, type `incident_review`). Attachments: `documents` with `entity_type = 'incident'` and no kid/family/class subject (so they never appear in other document lists); `DELETE /api/documents/:id` refuses them. Printable report: `/dashboard/incidents/[id]` (browser print → PDF).

## Table `contract_templates`

Data table of contract_templates

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` |  |
| `name` | `text` |  |
| `type` | `text` |  |
| `body` | `text` |  |
| `language` | `text` | NOT NULL default `'de'`, `de`/`fr`/`it`/`en` (check `contract_templates_language_valid`); index `(tenant_id, type, language)` — `20261221120100` |
| `is_default` | `bool` | One default per language is possible; the default lookup prefers the requested language, else German |
| `is_active` | `bool` |  |
| `created_at` | `timestamptz` |  |
| `updated_at` | `timestamptz` |  |

## Table `contracts`

Data table of contracts

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` |  |
| `family_id` | `uuid` |  |
| `kid_id` | `uuid` |  |
| `template_id` | `uuid` |  |
| `contract_number` | `text` |  |
| `generated_pdf` | `text` |  |
| `status` | `text` |  |
| `valid_from` | `date` |  |
| `valid_until` | `date` | Nullable = open-ended |
| `created_at` | `timestamptz` |  |
| `booking_id` | `uuid` | Nullable, FK → `kid_bookings(id)` on delete set null |
| `sent_at` / `signed_at` | `timestamptz` | Nullable |
| `signed_document_id` | `uuid` | Nullable, FK → `documents(id)`: the signed copy |
| `monthly_fee_minor` | `integer` | Nullable, ≥ 0. Minor units (Rappen) |
| `currency_id` | `uuid` | Nullable, FK → `currency(id)` |

`status`: `draft / sent / partially_signed / signed / void` (Zod). Old values map: `Pending Signature → sent`, `Signed → signed`, `Cancelled → void` (`20261220140300`; read as the new values in code until then).

## Table `class_checklist_items`

Data table of checklist items for kids

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `class_id` | `uuid` |  |
| `tenant_id` | `uuid` |  |
| `category` | `text` |  |
| `item_name` | `text` |  |
| `is_mandatory` | `bool` |  |
| `applies_to` | `text` |  |
| `sort_order` | `numeric` |  |
| `created_at` | `timestamptz` |  |

## Table `family_checklist_progress`

Data table of family checklist for class progress

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `kid_id` | `uuid` |  |
| `checklist_item_id` | `uuid` |  |
| `is_checked` | `bool` |  |
| `checked_at` | `timestamptz` |  |

## Table `tenant_legal_info`

Data table of tenant legal information

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` |  |
| `legal_entity_name` | `text` |  |
| `country` | `text` |  |
| `tax_id` | `text` |  |
| `registration_number` | `text` |  |
| `street` | `text` |  |
| `city` | `text` |  |
| `postal_code` | `text` |  |
| `rep_name` | `text` |  |
| `rep_title` | `text` |  |
| `rep_email` | `text` |  |
| `rep_phone` | `text` |  |
| `updated_by` | `uuid` |  Nullable |
| `updated_at` | `timestamptz` |  Nullable |
| `created_at` | `timestamptz` |  |

## Table `salary_tracking`

Data table of salary tracking per user

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `date` | `date` |  |
| `salary` | `numeric` |  |
| `pay_period` | `text` | `'monthly'` \| `'hourly'` \| `'yearly'` (Zod), default `'monthly'` (`20261219100300_salary_pay_period.sql`) |
| `is_active` | `bool` |  |
| `currency_id` | `uuid` |  |

## Table `leave_requests`

Data table of staff leave/vacation requests (annual, sick, unpaid, etc.), submitted by an employee and approved/rejected by a manager. Schema was authored and applied directly by the user (not via a migration file in `supabase/migrations/`).

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, default `gen_random_uuid()` |
| `tenant_id` | `uuid` |  |
| `user_id` | `uuid` | references `users(id)` |
| `leave_type` | `text` | One of `annual` / `sick` / `unpaid` / `maternity` / `paternity` / `bereavement` / `personal` |
| `start_date` | `date` |  |
| `end_date` | `date` |  |
| `total_days` | `numeric` | Computed at submission time by the app (weekdays only, weekends excluded — see `LeaveRequestsService`), not by a DB trigger |
| `reason` | `text` | Nullable |
| `status` | `text` | One of `pending` / `approved` / `rejected` / `cancelled`, default `pending` |
| `reviewed_by` | `uuid` | Nullable, references `users(id)` |
| `reviewed_at` | `timestamptz` | Nullable |
| `review_note` | `text` | Nullable |
| `created_at` | `timestamptz` | default `now()` |

## Table `leave_balances`

Per-employee, per-year annual leave entitlement. One row per `(user_id, year, leave_type)`. There's no seeding UI beyond the app get-or-create pattern described below — rows are created lazily.

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, default `gen_random_uuid()` |
| `tenant_id` | `uuid` |  |
| `user_id` | `uuid` | references `users(id)` |
| `year` | `integer` |  |
| `leave_type` | `text` | default `'annual'` — only `annual` is used by the app today |
| `entitled_days` | `numeric` |  |
| `carried_over` | `numeric` | default `0` — unused days brought forward from the prior year |
| `created_at` | `timestamptz` | default `now()` |

`UNIQUE(user_id, year, leave_type)`.

## Table `class_hub_posts`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `class_id` | `uuid` |  |
| `tenant_id` | `uuid` |  |
| `author_id` | `uuid` |  |
| `post_type` | `text` |  |
| `tagged_kid_ids` | `uuid[]` | Defaults to empty. Tags require current class membership and in-app photo permission. |
| `body` | `text` |  |
| `created_at` | `timestamptz` |  |

## Table `class_rules`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `class_id` | `uuid` |  |
| `tenant_id` | `uuid` |  |
| `rule_text` | `text` |  |
| `sort_order` | `numeric` |  |
| `created_at` | `timestamptz` |  |

## Table `class_events`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `class_id` | `uuid` |  |
| `tenant_id` | `uuid` |  |
| `title` | `text` |  |
| `location` | `text` |  Nullable |
| `starts_at` | `timestamptz` |  |
| `ends_at` | `timestamptz` |  Nullable |
| `created_at` | `timestamptz` |  |
| `requires_consent_purpose` | `text` | Optional purpose key. The hub warns about missing grants. |

## Table `class_curriculum`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `class_id` | `uuid` |  |
| `tenant_id` | `uuid` |  |
| `period_type` | `text` |  |
| `period_start` | `date` |  |
| `period_end` | `date` |  |
| `title` | `text` |  Nullable |
| `theme` | `text` |  Nullable |
| `status` | `text` |  |
| `created_by` | `uuid` |  |
| `updated_by` | `uuid` |  Nullable |
| `created_at` | `timestamptz` |  |
| `updated_at` | `timestamptz` |  Nullable |

## Table `class_curriculum_items`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `curriculum_id` | `uuid` |  |
| `tenant_id` | `uuid` |  |
| `specific_date` | `date` |  Nullable |
| `day_of_week` | `text` |  Nullable |
| `activity_name` | `text` |  |
| `description` | `text` |  Nullable |
| `learning_domain` | `text` |  Nullable |
| `materials_needed` | `text` |  Nullable |
| `sort_order` | `numeric` |  |
| `created_at` | `timestamptz` |  |

## Table `currency`

Data table of currency per tenant

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `currency` | `text` |  |
| `symbol` | `text` |  |
| `tenant_id` | `uuid` |  |

## Table `address`

Data table of address per employee

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `street` | `text` |  Nullable |
| `house_number` | `text` |  Nullable |
| `city` | `text` |  Nullable |
| `postal_code` | `text` |  Nullable |
| `country` | `text` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |
| `user_id` | `uuid` |  Nullable |

## Table `user_profiles`

Data table of user profiles

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `file_url` | `text` |  |
| `created_at` | `timestamptz` |  |

## Table `food_supplies`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` |  |
| `location_id` | `uuid` |  |
| `vendor_name` | `text` |  Nullable |
| `purchase_date` | `date` |  |
| `total_cost` | `numeric` |  |
| `receipt_storage_path` | `text` |  Nullable |
| `created_by` | `uuid` |  |
| `created_at` | `timestamptz` |  |

## Table `food_supply_items`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `supply_id` | `uuid` |  |
| `item_name` | `text` |  |
| `quantity` | `numeric` |  Nullable |
| `unit` | `text` |  Nullable |
| `unit_cost` | `numeric` |  Nullable |
| `line_total` | `numeric` |  |

## Table `class_menus`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` |  |
| `class_id` | `uuid` |  |
| `date` | `date` |  |
| `meal_type` | `text` |  |
| `description` | `text` |  |
| `created_by` | `uuid` |  |
| `created_at` | `timestamptz` |  |


## Table `ai_conversations`

AI assistant chat sessions — one per "New chat". Added via `supabase/migrations/20261210120000_ai_assistant.sql`. See `docs/ai-assistant.md`.

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, default `gen_random_uuid()` |
| `tenant_id` | `uuid` | FK → `tenants(id)` |
| `user_id` | `uuid` | FK → `users(id)` — conversations are only readable by their owner |
| `created_at` | `timestamptz` | default `now()` |
| `updated_at` | `timestamptz` | Nullable — bumped on every new message |

Index: `(tenant_id, user_id, created_at desc)`.

## Table `ai_messages`

One row per question (`role = 'user'`) and per answer (`role = 'assistant'`). User messages double as the monthly quota and per-minute rate-limit counters.

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, default `gen_random_uuid()` |
| `tenant_id` | `uuid` | FK → `tenants(id)` |
| `conversation_id` | `uuid` | FK → `ai_conversations(id)`, `ON DELETE CASCADE` |
| `role` | `text` | `user` / `assistant` (Zod-validated) |
| `content` | `text` | User text is stored after email/phone masking |
| `knowledge_ids` | `text[]` | Nullable — knowledge entries the answer used (`show_link` + `cite_knowledge`) |
| `links` | `jsonb` | Nullable — deep links shown with the answer `[{ knowledge_id, label, href }]` |
| `redacted_count` | `int` | default `0` — emails/phones masked in a user message |
| `feedback` | `text` | Nullable — `up` / `down` |
| `feedback_comment` | `text` | Nullable |
| `input_tokens` / `output_tokens` | `int` | Nullable — summed over the turn's model calls |
| `cache_read_tokens` / `cache_creation_tokens` | `int` | Nullable — prompt-cache usage |
| `model` | `text` | Nullable |
| `created_at` | `timestamptz` | default `now()` |

Indexes: `(tenant_id, created_at)`, `(conversation_id, created_at)`.

## Table `class_enrollment_overrides`

Audit trail for enrolling a child whose age is outside the class range — written only when a user with `classes:edit` ticks "Override age range" and gives a reason (`ClassEnrollmentService.enroll`). Migration: `20261219100100_class_enrollment_overrides.sql`.

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, default `gen_random_uuid()` |
| `tenant_id` | `uuid` | FK → `tenants(id)` |
| `class_id` | `uuid` | FK → `classes(id)`, `ON DELETE CASCADE` |
| `kid_id` | `uuid` | FK → `kids(id)`, `ON DELETE CASCADE` |
| `override_type` | `text` | `'age_range'` (Zod) |
| `reason` | `text` | Required. Not copied into `activities` (it may describe the child's health or development) |
| `kid_age_months` | `int` | Nullable. Age at `reference_date` |
| `min_age_months` / `max_age_months` | `int` | Class range at the time |
| `reference_date` | `date` | Class start date if still in the future, else the enrollment day |
| `created_by` | `uuid` | FK → `users(id)` |
| `created_at` | `timestamptz` | default `now()` |

Rows are written by `public.enroll_kid_in_class(...)` (`20261219110200_enroll_kid_function.sql`) in the same transaction as the enrollment. That function locks the class row (`FOR UPDATE`), re-counts enrolled children and returns `ENROLLED` / `ALREADY_ENROLLED` / `CLASS_FULL` / `CLASS_NOT_FOUND` / `KID_NOT_FOUND`, so two concurrent enrollments can't overfill a class. Execute is granted to `service_role` only.

## Table `sensitive_data_access_log`

**The one access log for sensitive personal data (nFADP).** Written only through `SensitiveAccessService.record()` (`app/api/modules/sensitive_access/`), always *before* the data is returned: if the row can't be written, nothing is shown. One row per access, listing the children whose data was returned. Read per child by `SensitiveAccessService.listForKid()` (Health tab → Access log, `kid_health: full`). Created in `20261219110100_…`; `action` added and `kid_health_access_log` folded in by `20261219130000_sensitive_access_action.sql`.

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, default `gen_random_uuid()` |
| `tenant_id` | `uuid` | FK → `tenants(id)` |
| `user_id` | `uuid` | FK → `users(id)` — who viewed it |
| `resource` | `text` | `'kid_health' \| 'incident_health' \| 'staff_checks' \| 'payroll'` (Zod). Rows before 19 Dec 2026 may say `'health'` (interim name) |
| `action` | `text` | `'view' \| 'edit' \| 'export'` (Zod), default `'view'` |
| `context` | `text` | Where it was shown: `profile, class_roster, menu, allergy_sheet, health_export` (Zod). Rows copied from `kid_health_access_log` without a context carry the action |
| `subject_type` / `subject_id` | `text` / `uuid` | `'kid'` + kid id, `'class'` + class id, `'incident'` + incident id, `'user'` + staff id, or `'tenant'` + tenant id (overviews, exports) |
| `kid_ids` | `uuid[]` | Children whose health notes were actually returned (GIN index) |
| `user_ids` | `uuid[]` | NOT NULL, default `'{}'`. Staff members whose checks or payroll records were accessed (GIN index). `20261220160100` |
| `created_at` | `timestamptz` | default `now()` |

`kid_health_access_log` (created in `20261219120100`) is **superseded**: its rows were copied here and nothing reads or writes it. Dropped by `20261220190000_drop_legacy.sql` (run only after confirmation).

## Child health tables (`20261219120100_kid_health_tables.sql`)

All are **sensitive** (permission resource `kid_health`), carry `tenant_id` + `kid_id` (FK `kids`, `ON DELETE CASCADE`) and `created_at`; ids default `gen_random_uuid()`. Never selected by bulk queries, never sent to the AI assistant.

| Table | Columns |
|------|---------|
| `kid_allergies` | `allergen` text, `allergen_category` text (`peanut, tree_nut, milk, egg, gluten, soy, fish, shellfish, sesame, other`), `severity` text (`mild, moderate, severe, anaphylaxis`), `reaction`, `action_plan` text nullable, `has_epipen` bool default false, `verified_by_doctor` bool default false, `created_by` FK users, `updated_at` |
| `kid_medical_notes` | `type` text (`condition, other, legacy_allergy, legacy_special`; `dietary` is read-only legacy, retyped to `condition` by `20261220100200`), `title`, `notes` nullable, `created_by`, `updated_at`. `legacy_*` rows were imported from the old `kids.allergy` / `kids.special` text (`20261219130100`) and show "Needs review" with a "Convert to allergy" action; staff can't create them. every type needs `kid_health` and every view is logged. Diet is read and written only via `kid_diet` |
| `kid_medication_plans` | `name`, `dose`, `route`, `schedule_text`, `as_needed` bool, `reason`, `start_date`, `end_date` (check `end_date >= start_date`), `authorised_by_parent_id` FK parents (set null), `authorisation_doc_id` FK documents (set null), `created_by`, `updated_at` |
| `kid_medication_logs` | `plan_id` FK plans **`ON DELETE RESTRICT`** (a plan with recorded doses can't be deleted — end it instead), `given_at` timestamptz, `dose_given`, `given_by_user_id` FK users, `witnessed_by_user_id` FK users nullable, `notes` |

Enum-like text columns are validated with Zod (`app/api/modules/kid_health/kid_health.validation.ts`), not Postgres enums.

## Diet, contacts and pickup tables (`20261219120200_kid_diet_and_pickups.sql`)

Not health data: readable by anyone who can see the child, editable with `families: edit`.

| Table | Columns |
|------|---------|
| `kid_diet` | `kid_id` **unique**, `preferences` text[] (`vegetarian, vegan, no_pork, no_beef, halal, kosher`), `notes`, `updated_by`, `updated_at` |
| `kid_emergency_contacts` | `name`, `relation`, `phone`, `alt_phone`, `notes`, `priority` int |
| `kid_authorised_pickups` | `name`, `relation`, `phone`, `photo_path` (private `documents` bucket, `pickups/<tenant>/<kid>/…`, signed URLs only), `id_check_note`, `valid_from` / `valid_until` (check until ≥ from), `created_by_parent_id` FK parents |
| `kid_pickup_restrictions` | `person_name`, `parent_id` FK parents nullable (restricts a guardian), `note`, `document_id` FK documents (set null), `created_by` |

## `class_menus.allergen_categories` (`20261219120300_…`)

`text[] not null default '{}'` — allergen categories a dish contains, same list as `kid_allergies.allergen_category`. The menu grid counts children in the class with a matching allergy (category `other` never matches automatically).


## Schema cleanup (19 Dec 2026, `20261219130000`–`130600`)

- **`documents.category`** `text` null: `custody | id | medical | contract | consent | other` (Zod). "Custody file uploaded" is derived (`lib/custody.ts`): a guardian is covered by a `custody` document attached to them, or to their family with no `parent_id`. `parents.has_legal_custody_file_uploaded` is no longer read or written.
- **No defaults on tenant / FK ids**: removed from `documents.tenant_id` (was a fixed tenant), `locations.tenant_id`, `work_tracking.tenant_id / user_id / department_id / responsible_user_id` (were `gen_random_uuid()`). `locations.house_number / postal_code` default to real `NULL` (was the text `'NULL'`).
- **`tenant_id → tenants(id)`** added on the tenant tables whose values were all valid (`20261219130400`); `roles` / `role_permissions` cascade (signup rollback), the rest block deleting a tenant with data. `work_tracking` was skipped (rows with made-up tenant ids); `20261220100100_work_tracking_repair_and_tenant_fk.sql` repairs those rows and adds its FK. `activities` gets its FK in `20261220100000_activities_tenant_fk.sql`.
- **`billing.tenant_id`, `family_checklist_progress.tenant_id`** added (NOT NULL, FK), filled from the family / child; every query filters on them.
- **`parents.personal_number`** nullable (optional "External reference"; never an AHV number — Zod).
- **`kids.allergy` / `kids.special`**: copied into `kid_medical_notes` and emptied; dropped by `20261220190000_drop_legacy.sql` (not yet run).

## Shared building blocks (20 Dec 2026, `20261220110000`–`110400`)

All additive. Run the migrations **before** deploying the code: the code writes `activities.action` / `metadata` and reads the new tables.

### Table `tenant_settings` (`20261220110000`)

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, default `gen_random_uuid()` |
| `tenant_id` | `uuid` | NOT NULL, FK → `tenants(id)` |
| `key` | `text` | NOT NULL. A key of `TENANT_SETTINGS` (`app/api/modules/tenant_settings/tenant_settings.validation.ts`) |
| `value` | `jsonb` | NOT NULL. Validated with that key's Zod schema |
| `updated_by` | `uuid` | Nullable, FK → `users(id)` on delete set null |
| `updated_at` | `timestamptz` | default `now()` |

`UNIQUE (tenant_id, key)`. Read through `TenantSettingsService.get(tenantId, key)` (typed): a missing row, or a stored value that no longer matches the schema, returns the default from code, so new keys need no seeding. `set()` validates the whole value; callers check the `settings` permission. Keys today: `parent_links` (`ttl_hours`, default 72), `notifications` (`email_enabled`, default false), `enrollment.priority_weights`, `booking.day_units` (see "Enrollment and weekday places").

### Table `notifications` (`20261220110100`)

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` | NOT NULL, FK → `tenants(id)` |
| `user_id` | `uuid` | Nullable, FK → `users(id)` on delete cascade |
| `role_id` | `uuid` | Nullable, FK → `roles(id)` on delete cascade |
| `type` | `text` | NOT NULL. `NOTIFICATION_TYPES` (Zod) |
| `title` / `body` | `text` | `body` nullable. Never sensitive data — name the record and link it |
| `entity_type` / `entity_id` | `text` / `uuid` | Nullable, set together. The record the bell item opens (`lib/notification-links.ts`) |
| `read_at` | `timestamptz` | Nullable |
| `created_at` | `timestamptz` | default `now()` |
| `dedupe_key` | `text` | Nullable. `UNIQUE (tenant_id, dedupe_key)`: `NotificationsService.createOnce()` inserts at most once per key and emails only when it inserted (scheduled jobs). `20261220160200` |

Check: exactly one of `user_id` / `role_id`. A role notification is one shared row: `read_at` means someone with that role has seen it. Created only via `NotificationsService.create()` (checks the recipient is in the tenant; optional email via `sendEmail`, `lib/email.ts`, a stub until a provider is set up, and only if `notifications.email_enabled`). Topbar bell: `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`.

### Table `parent_action_tokens` (`20261220110200`)

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` | NOT NULL, FK → `tenants(id)` |
| `parent_id` | `uuid` | NOT NULL, FK → `parents(id)` on delete cascade |
| `purpose` | `text` | NOT NULL. `contract_sign` / `incident_ack` / `consent` (Zod) |
| `entity_type` / `entity_id` | `text` / `uuid` | NOT NULL. The record the action is about |
| `token_hash` | `text` | NOT NULL, UNIQUE. SHA-256 hex of the token; the token itself is never stored |
| `expires_at` | `timestamptz` | NOT NULL |
| `used_at` / `used_ip` / `used_user_agent` | | Nullable. Set once, atomically, by `consume()` |
| `created_at` | `timestamptz` | default `now()` |

`ParentActionTokensService`: `issue()` (256-bit random token, returned once as `/p/<token>`; expiry from `parent_links.ttl_hours`), `verify()` (read-only), `consume()` (single use: the UPDATE only matches an unused, unexpired row). Public page `/p/[token]` only verifies, then dispatches by purpose; no purpose pages exist yet, so every link shows "This link is no longer valid". `/p/*` is `no-store`, `no-referrer`, `noindex`, and the token is redacted from analytics.

### `documents.entity_type` / `entity_id` (`20261220110300`)

Nullable, set together (check `documents_entity_ref_pair`), indexed on `(tenant_id, entity_type, entity_id)`. For records with **many** attachments (incidents; later compliance, subsidies): `DOCUMENT_ENTITY_TYPES` (Zod), `DocumentsRepository.findByEntity()`. A record with **one** file keeps a `*_document_id` FK on its own table (like `kid_medication_plans.authorisation_doc_id`). Don't add more per-module FK columns to `documents`.

### `activities.action` / `metadata` (`20261220110400`)

Nullable. `action`: machine-readable verb; `logActivity()` stores its `action` argument, or `extra.action` when given (e.g. `signed`). `metadata`: small flat jsonb (ids, statuses, counts), never sensitive data. Both validated by `activityExtraSchema`; invalid extras are dropped, never the row. Existing `logActivity()` calls are unchanged.

## Enrollment and weekday places (20 Dec 2026, `20261220140000`–`140400`)

Swiss Kitas sell places by weekday. Prospects are real `kids` / `families` rows; the pipeline is `waitlists`; places are `kid_bookings`; contracts are `contracts` + `contract_signatures`. Permission resource `enrollment` (Owner/Admin full by default).

- **`kids.status`** (`140000`): `prospect` (enquiry, no signed contract), `enrolled` (default), `left` (last booking ended). Backfill: kids with no class and a waitlist row → `prospect`.
- **`families.status`**: free text, now Zod-validated (`FAMILY_STATUSES`): `Active / Waitlist / Paused / Inactive / Prospect`. Stored capitalised like existing rows. Becomes `Active` when a contract is fully signed.
- **`waitlists`** (`140100`): the pipeline, see the table above. `/dashboard/enrollment` (board + table), class Waitlist tab = open stages for that class. Moving a stage is conditional on the stage the user saw (409 otherwise) and is logged as `activities.action = stage_changed` with `{from, to}`.
- **Priority score** (`lib/enrollment-priority.ts`): sibling enrolled + partner employer + `per_month_waiting` × full months on the list (capped at `max_waiting_months`) + `per_10_percent_care` × full 10 % of care wanted. Weights: `tenant_settings` key `enrollment.priority_weights` (defaults 30 / 20 / 2 / 24 / 1). The breakdown is shown with every score.

### Table `kid_bookings` (`20261220140200`)

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` | NOT NULL, FK → `tenants(id)` |
| `kid_id` | `uuid` | NOT NULL, FK → `kids(id)` on delete cascade |
| `class_id` | `uuid` | NOT NULL, FK → `classes(id)` |
| `valid_from` | `date` | NOT NULL |
| `valid_until` | `date` | Nullable = open-ended; ≥ `valid_from` |
| `days` | `jsonb` | NOT NULL. Weekday (`Monday`…`Sunday`, as `classes.schedule`) → `full / half_am / half_pm / none` |
| `care_percentage` | `numeric(5,1)` | NOT NULL, default 0. Derived in the service from `days` and `booking.day_units` |
| `status` | `text` | NOT NULL, default `'planned'`. `planned / active / ended` (Zod) |
| `migrated` | `boolean` | NOT NULL, default false. True for the backfilled rows until someone saves them |
| `created_at` / `updated_at` | `timestamptz` | default `now()` |

- **Capacity** is per weekday and per half day: on each booked weekday, mornings and afternoons taken by `active` bookings may not exceed `classes.capacity` on any date of the booking's period (a full day takes both halves; a morning and an afternoon child share one place). `planned` bookings (offers) don't count. Age range + `class_enrollment_overrides` work as before.
- All writes go through `save_kid_booking()` (plpgsql, service role only): locks the class, re-checks capacity, ends the child's previous active booking the day before, records an age override, and sets `kids.class_id` to the booking active today. A daily cron (`/api/cron/bookings`, `CRON_SECRET`) ends expired bookings and moves `kids.class_id` when a booking starts.
- **Day units**: `tenant_settings` key `booking.day_units` (default full 1, half 0.5, full week 5).
- **Backfill**: one `active`, `migrated = true` booking per child with a class, every class opening day `full`. The child's Bookings tab flags them for checking.
- `/dashboard/classes/forecast`: classes × weekdays × 12 months (peak places per month) plus enquiries in `offered` / `contract_sent`; click a number for the children.

### Table `contract_signatures` (`20261220140300`)

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` | NOT NULL, FK → `tenants(id)` |
| `contract_id` | `uuid` | NOT NULL, FK → `contracts(id)` on delete cascade |
| `parent_id` | `uuid` | NOT NULL, FK → `parents(id)` |
| `signed_name` | `text` | NOT NULL. The name the guardian typed |
| `signed_at` | `timestamptz` | NOT NULL |
| `ip` / `user_agent` | `text` | Nullable |

`UNIQUE (contract_id, parent_id)`. Simple electronic signature through a `parent_action_tokens` link (purpose `contract_sign`, 14 days); not a qualified e-signature (ZertES), as the signing page says. Guardians who must sign: the family's active parents whose `has_legal_custody` is not false. First signature → `partially_signed`; last → contract `signed`, booking `active`, child `enrolled`, family `Active`, enquiry `signed`, signed copy stored in `documents` (`contracts.signed_document_id`), Owner/Admin notified (`contract_signed`). Template variables added: `{{days}}`, `{{care_percentage}}`, `{{monthly_fee}}`, `{{guardian_names}}`, `{{class_name}}`.

## Roster and staff-to-child ratio (20 Dec 2026, `20261220150000`–`150200`)

Permission resource `roster` (Owner/Admin full, other system roles view; custom roles get their current `staff` level, own_only → view). Edit = plan shifts, full = also delete them. Changing the ratio rules needs roster **and** settings edit.

- **Ratio rules**: `tenant_settings` key `ratio.rules` (Zod `ratioRulesSchema`). Age bands in months (start at 0, no gaps, last open-ended), each with `children_per_staff` and `weight`; optional bands per location (`location_overrides`); `tight_threshold` (default 0.9); half-day times (`am_until` 13:00 / `pm_from` 12:00); `staff_factors` per qualification (intern 0.5, the rest 1); `require_qualified`; `default_hours` for classes without a schedule. The defaults are placeholders: each Kita sets the values of its cantonal permit.
- **Qualification**: on `work_tracking` (above). The row valid on the day counts; no qualification set = counted as 1 staff, not qualified (flagged in the roster).
- **Engine** (`lib/ratio-engine.ts`, `lib/ratio-day.ts`, pure; `RatioService`): per class, 30-minute slots in Europe/Zurich time between the class's opening and closing. Staff needed = Σ over children present of `weight ÷ children_per_staff` of the child's age band (unknown birth date → the most demanding band). Staff on the floor = Σ `staff_factors` of people on a non-cancelled shift *in that class* for the whole slot (breaks are placed mid-shift on a slot boundary; `counts_toward_ratio = false` → 0). A child counts if present for any part of the slot. Breach: staff < needed, or no qualified person while `require_qualified`. Tight: needed ≥ `tight_threshold` × staff. Planned = active `kid_bookings` (half days from the half-day times); actual = `kid_attendance` check-ins (still checked in → until closing; absent ignored); live (today) = actual up to now, planned after. Floaters (shift without class) count only in the whole-location strip.
- **Screens**: `/dashboard/staff/roster` (location × week; staff × day shift grid; planned heat strip for the location and each class; rules editor), class detail "Ratio now" card (`GET /api/classes/:id/ratio`, counts only), the Overview "All ratios met" pill (`RatioService.now`).
- **Report**: `/dashboard/staff/roster/report?month=YYYY-MM&location=` (print → PDF) and `GET /api/ratio/report?format=xlsx` (Summary + Days sheets; export logged as `activities` "Ratio report"). Per class and day up to today: source = check-ins if the day has any, else bookings. No child names.

### Table `staff_shifts` (`20261220150100`)

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` | NOT NULL, FK → `tenants(id)` |
| `user_id` | `uuid` | NOT NULL, FK → `users(id)` on delete cascade |
| `location_id` | `uuid` | NOT NULL, FK → `locations(id)` |
| `class_id` | `uuid` | Nullable (= floater), FK → `classes(id)` on delete set null |
| `starts_at` / `ends_at` | `timestamptz` | NOT NULL; ends after start, at most 16 h |
| `break_minutes` | `integer` | NOT NULL, default 0; ≥ 0 and shorter than the shift |
| `status` | `text` | NOT NULL, default `'planned'`. `planned / confirmed / cancelled` (Zod) |
| `notes` | `text` | Nullable. Seen by everyone with roster access: no health details |
| `created_by` | `uuid` | Nullable, FK → `users(id)` on delete set null |
| `created_at` / `updated_at` | `timestamptz` | default `now()` |

Indexes `(tenant_id, location_id, starts_at)`, `(tenant_id, user_id, starts_at)`, `(tenant_id, class_id, starts_at)`. The UI enters local date + start/end (one day). Saving checks `leave_requests` for that day: **approved** leave blocks (409 `ON_LEAVE`), **pending** leave saves with a warning; an overlapping shift of the same person is refused (409 `OVERLAP`); cancelled shifts are not checked. Every create/edit/cancel/delete is logged (`activities` entity "Shift").

## Staff checks (20 Dec 2026, `20261220160000`–`160300`)

Permission resource `staff_checks` (**sensitive**, D6): Owner/Admin full, every other role none; no "own only" (staff must not edit their own checks). Every view / edit / export is logged through `SensitiveAccessService.record()` (`resource 'staff_checks'`, `user_ids`; contexts `staff_profile`, `staff_compliance`, `new_hire_report`, `new_hire_export`) before anything is returned or written. Not in any default export, never sent to the AI assistant; activities name only the staff member (no type, no result).

### Table `staff_compliance_items` (`20261220160000`)

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `tenant_id` | `uuid` | NOT NULL, FK → `tenants(id)` |
| `user_id` | `uuid` | NOT NULL, FK → `users(id)` on delete cascade |
| `type` | `text` | NOT NULL. `diploma, first_aid, pediatric_first_aid, criminal_record_extract, special_criminal_record_extract, food_hygiene, work_permit, other` (Zod) |
| `title` | `text` | NOT NULL. The type's label for criminal-record types |
| `issued_on` | `date` | NOT NULL. Date of the certificate / extract; not in the future |
| `expires_on` | `date` | Nullable; ≥ `issued_on`. "Next due"; defaults to `issued_on` + the type's renewal interval |
| `verified_by` / `verified_at` | `uuid` / `timestamptz` | Nullable. "I have seen the original"; FK users on delete set null. Cleared when the dates of a verified certificate change |
| `result` | `text` | Nullable. Criminal-record types only (DB check): `no_entries / entries_reviewed` (Zod), required for them |
| `notes` | `text` | Nullable. Always null for criminal-record types (DB check) |
| `created_at` / `updated_at` | `timestamptz` | default `now()` |

- **Renewing** adds a row; the latest `issued_on` per type counts (`lib/staff-compliance.ts`). Status per check: `expired` (past `expires_on`) › `missing` (required, none recorded) › `unverified` › `expiring` (due within `expiring_within_days`) › `ok`.
- **Files**: `documents` with `entity_type = 'staff_compliance'`, `entity_id` = item id and no user/kid/family/class subject, so they never show in the staff Documents tab or the documents page; `DELETE /api/documents/:id` refuses them. **Criminal-record extracts are never uploaded**: the service refuses files for those types and only "checked (by, when), date, result, next due" is stored. Deleting a check deletes its files. (A staff member deleted from `users` cascades their checks but leaves their file rows/objects: they have no subject and are unreachable.)
- **Rules**: `tenant_settings` key `compliance.rules`: `required_for_all`, `required_by_role` (`roles.id` → types), `renewal_months` per type, `expiring_within_days` (60), `new_hire_days` (90). Defaults (placeholders): both criminal-record extracts and paediatric first aid for everyone; first aid 24 months, extracts 36 months. Editing needs `staff_checks` and `settings` edit.
- **Screens**: `/dashboard/staff/compliance` (needs attention: expired / missing / expiring / not verified; new-hire report by first `work_tracking.start_date`, incl. future starters, with Excel export), staff profile → Compliance tab (status per required check, history, verify, files, access log for `full`).
- **Daily job** `/api/cron/compliance` (`vercel.json`, 06:00 UTC, `CRON_SECRET`): tells each staff member once per item and milestone (missing / expiring / expired; `notifications.dedupe_key`, type `compliance_due`) and sends the roles with `staff_checks` access a digest (type `compliance_digest`, counts only) on days with a new milestone and on Mondays while anything is open; both also emailed when `notifications.email_enabled`. Idempotent: a second run the same day sends nothing.

## Invoicing (20 Dec 2026, `20261220170000`–`170400`)

Permission resource `billing` (existing): view = lists, invoices, PDFs, family Billing tab; edit = drafts, monthly run, issuing, payments, bank files; full = void, delete manual payments, tariffs, settings, accounting export. All money in **integer minor units** (Rappen) with `currency_id → currency`; the default currency is the tenant's CHF row (created per tenant if missing).

### `billing` — invoice header (`20261220170000`, `170100`)

Added: `currency_id` (FK currency), `period_start` / `period_end`, `issued_at`, `subtotal_minor` / `total_minor` / `paid_minor` (int ≥ 0), `qr_reference` (unique per tenant), `pdf_document_id` (FK documents, set null), `reminder_level` (0–3), `last_reminder_at`, `payer_type` (`family | subsidy_program`, default family), `payer_id` (no FK: a subsidy programme has no table yet), `updated_at`, `invoice_seq` / `invoice_seq_scope`. `family_id` nullable. Old statuses mapped (paid/settled → paid, overdue/late → overdue, partial… → partially_paid, void/cancel… → void, rest → issued); `total_minor` = `round(amount × 100)`. One non-void family invoice per `period_start` (unique index), so a monthly run can't bill a family twice.

- **Gap-free numbers**: `issue_invoice(tenant, id, scope, prefix, suffix, pad, issued_at)` (security definer, service role only) takes a per-tenant-and-scope advisory lock, numbers the draft with max(seq)+1 in its scope (skipping numbers already taken by imported invoices) and sets it `issued`, all in one transaction. Drafts have no number, so deleting a draft leaves no gap; trigger `billing_protect_numbers` refuses deleting a numbered invoice and changing its number/seq. A mistake is **voided** (number stays). Format in settings: `{YYYY}`, `{YY}`, `{SEQ:n}` (default `{YYYY}-{SEQ:5}`, yearly reset: scope = year).
- **QR reference**: with a QR-IBAN → QRR (26 digits: scope + seq, mod-10 recursive check digit); with a normal IBAN → SCOR (RF creditor reference, ISO 11649). Unique per tenant, used to match bank credits.
- **PDF**: A4 invoice + Swiss QR-bill (IG QR-bill v2.3, `swissqrbill` + `pdfkit`, structured "S" addresses). Stored as `documents` with `entity_type = 'invoice'`, `entity_id` = invoice id, no subject (hidden from document lists, not deletable via `/api/documents`). Generated on issue; if that fails, on the first download. The debtor is the family's first active parent; the address is shown structured when `parents.address` parses as "street no, NPA city", otherwise only the name. Reminder PDFs (open amount) are rendered on the fly, not stored.
- Status `overdue` / `partially_paid` / `paid` is derived from `paid_minor` and the due date (daily job + after every payment).

### `billing_lines` (`20261220170200`)

`id, tenant_id, billing_id (FK cascade), kid_id (set null), booking_id (set null), description, quantity numeric(12,4), unit_price_minor, amount_minor, line_type (tuition, meal, extra, discount, subsidy, fee), position, created_at`. DB check `amount_minor = round(quantity × unit_price_minor)`; discounts are negative unit prices. VAT (when enabled) = total − subtotal.

### `payments` (`20261220170200`)

`id, tenant_id, billing_id (set null), family_id (set null), amount_minor > 0, currency_id, paid_at date, method (qr_bill, bank_transfer, cash, card, other), bank_reference, source (manual, camt054, camt053), import_key (unique per tenant: bank entry ref, so a re-uploaded file books nothing twice), payer_name, created_by, created_at`. Both ids null = in the manual match queue; only `family_id` = credit on the family's account. Legacy invoices with status paid got one payment each (`import_key 'legacy:<id>'`).

**`families.balance`** is no longer written or read: the balance is computed = Σ `total_minor` of non-draft, non-void invoices − Σ payments, per family. Column dropped by `20261220190100`.

### `tariffs` (`20261220170300`)

`id, tenant_id, name, unit (day, half_day, percentage_month), price_minor ≥ 0, currency_id, valid_from, valid_until, location_id (FK locations), age_band jsonb {min_months, max_months}, income_bands jsonb [{label, max_income_minor, price_minor}], created_at, updated_at`. Every distinct `families.plan` was migrated as a tariff with **price 0** (flagged in the UI and run until priced); `families.plan` stays as the label that picks the tariff. `income_bands` are stored but not applied yet (no household income on families).

### Monthly run (`lib/billing/run.ts`)

Preview (writes nothing) → confirm (drafts for the chosen families, recomputed server-side) → issue (batches of 25). Per booking (`kid_bookings` active/ended overlapping the month): a **signed contract's `monthly_fee_minor`** wins, else the tariff named like the family's plan, else the most specific valid tariff (location, age band, newest). Pro-rata = booked day units in the month ÷ units if the booking covered the whole month (class open weekdays × booked full/half days, `booking.day_units`). `percentage_month`: price × care % × fraction; `day`: per booked day unit; `half_day`: per half day. Then meals (per booked day of the chosen kinds), absence credit for runs of ≥ N booked days absent in the **previous** month (`kid_attendance`), sibling discount on the 2nd / further child by tuition, VAT. A family with a total ≤ 0 is not invoiced.

### Settings (`tenant_settings`)

- `billing`: creditor (null = from `tenant_legal_info`), `iban`, `qr_iban`, `numbering {format, reset}`, `payment_terms_days` (30), `vat {enabled false, rate_percent 8.1, number}`, `language` (de/fr/it/en), `currency_id` (null = CHF row), `accounting` accounts (1100 / 3400 / 1020 / 2200 / 3800).
- `billing.rules`: `sibling_discount`, `absence`, `meals` (all off by default).
- `billing.dunning`: `enabled` (off), 3 levels `{days_after_due 10/30/50, fee_minor 0/20.00/30.00, subject, body}` with placeholders.

### Bank files, reminders, export

- **camt.054 / camt.053** upload (`lib/billing/camt.ts`): booked credits only (debits, reversals, pending skipped); amount, currency, booking date, QRR/SCOR reference (structured or found in the unstructured text), debtor name. Matched to the non-draft, non-void invoice with that reference in the same currency; everything else goes to the match queue (suggestions: open invoices with the same open amount).
- **Daily job** `/api/cron/billing` (`vercel.json`, 06:30 UTC, `CRON_SECRET`): marks past-due invoices overdue; with dunning on, sends the next level (one level at a time, with the days between levels since the last reminder), claimed by a conditional update on `reminder_level` (idempotent), adds the fee as a `fee` line, emails the family's active parents, and sends the billing roles a digest notification (`billing_reminders`, deduped per day).
- **Accounting export** `GET /api/billing/export?from&to`: CSV journal (UTF-8 BOM, `;`): invoices issued in the period (receivables / revenue, fees, VAT), voids reversed on the void date, payments (bank / receivables). Unmatched bank payments are left out until matched.


## Subsidies (20 Dec 2026, `20261220180000`–`180100`)

Childcare subsidies (Betreuungsgutscheine such as kiBon, municipal / cantonal subsidies). Permission: the existing `billing` resource (view: lists, child's Subsidies tab; edit: a child's decisions and letters; full: programmes). Not D6; activities name the child, never amounts.

### Table `subsidy_programs` (`20261220180000`)

`id, tenant_id (FK tenants), name (unique per tenant, case-insensitive), municipality, canton (2-letter code, Zod), payer_name, payer_address ("Street no, NPA City"; structured on the QR-bill when it parses), notes (no AHV numbers), created_at, updated_at`. Deleting is refused while children's subsidies (FK restrict) or invoices use the programme.

### Table `kid_subsidies` (`20261220180000`)

| Name | Type | Constraints |
|------|------|-------------|
| `id`, `tenant_id` | `uuid` | Primary; NOT NULL FK tenants |
| `kid_id` | `uuid` | NOT NULL, FK kids on delete cascade |
| `program_id` | `uuid` | NOT NULL, FK subsidy_programs on delete restrict |
| `booking_id` | `uuid` | Nullable, FK kid_bookings on delete set null. Null = all of the child's bookings |
| `valid_from` / `valid_until` | `date` | until nullable, ≥ from |
| `amount_type` | `text` | `fixed_month, per_day, percentage` (Zod) |
| `amount_minor` + `currency_id` | `integer` + `uuid` | fixed_month (per full month) / per_day (per booked day unit); null for percentage (DB check) |
| `percent` | `numeric(6,3)` | percentage only: share of the care fee, 0–100 |
| `reference_number` | `text` | The decision's number; Zod refuses AHV numbers (D7) |
| `confirmed_care_percentage` | `numeric(5,1)` | Nullable; warned when a booking's `care_percentage` differs |
| `status` | `text` | `pending, approved, ended` (Zod), default pending. Only **approved** is deducted |
| `created_at` / `updated_at` | `timestamptz` | |

The brief's single `amount numeric` is split (`amount_minor` + `currency_id` / `percent`) so money stays integer minor units (CLAUDE.md) and no column mixes francs and percentages. Two approved decisions of the same programme can't overlap for the same booking. A decision already on an invoice can't be deleted (set it to ended). **Decision letters**: `documents` with `entity_type = 'kid_subsidy'`, `entity_id` = the decision, no subject (hidden from document lists, follow billing access; PDF / photo ≤ 20 MB).

### `billing_lines` links (`20261220180100`)

`kid_subsidy_id` (FK kid_subsidies, set null) on both sides of a subsidy; `source_billing_id` (FK billing, set null) on a programme invoice line = the family invoice carrying the matching deduction. Unique index `billing_program_draft_period_idx`: at most one **draft** programme invoice per programme and month.

### In the monthly run (`lib/billing/subsidy.ts`)

For each child with an approved decision overlapping the month: a **negative** `subsidy` line on the parents' invoice (quantity 1, unit = amount), and the same amount, positive, as a line on the programme's draft invoice for the month (`billing.payer_type = 'subsidy_program'`, `payer_id` = programme, `family_id` null), created at confirm and filled by later batches. Per child: **care total = parent share + subsidies, exactly** (one integer used on both invoices).

**Rounding rule**: each subsidy (child × decision × month) is computed exactly with integer arithmetic and rounded **once, half away from zero, to 1 Rappen** (no 5-Rappen rounding); the parent share is the difference, so it needs no rounding of its own.
- `fixed_month`: amount × Σ per booking (booked day units in the decision's period ÷ booked day units of a full month), at most 1.
- `per_day`: amount × booked day units in the decision's period (half day 0.5 by default, `booking.day_units`).
- `percentage`: percent × the care fee of the booked day units in the decision's period.
- **Cap**: a child's subsidies never exceed the child's care total on the invoice (care lines minus the child's discounts; meals are not subsidised), so the parent share is ≥ 0. Applied in order of `valid_from`.
- VAT (off by default) is added per invoice on its own subtotal.

A fully subsidised family invoice (total 0) is still created and issued as a statement: no QR payment part, status paid. Pending decisions overlapping the month and care-% mismatches are run warnings. Voiding / deleting a family invoice removes its mirror lines from a **draft** programme invoice (an emptied draft is deleted); on an issued programme invoice they stay (warning) and a re-run doesn't charge the same decision and month again. Subsidy lines from the run can't be edited away on a draft.

### Place confirmation (`lib/billing/place-confirmation.ts`)

Child profile → Subsidies: per planned / active booking the values a voucher portal (e.g. kiBon) asks for, plus a text block to copy: start / end, days and day units per week, care %, monthly fee (contract fee; percentage tariff = price × care %; day / half-day tariff = average month: units per week × 52 / 12 × price, rounded once to 1 Rappen), meals per week and price (≈ per month = weekly × 52 / 12), the child's subsidies and care-% warnings.

## Payroll and payslips

Apply these migrations in order after the existing employment, settings, document and sensitive access migrations.

| Migration | Purpose |
|---|---|
| `20261220220000_payroll_terms.sql` | Adds payroll terms on `work_tracking`, an unconfirmed current-year rate template and role permissions. |
| `20261220220100_payroll_runs.sql` | Creates monthly runs and payslips. Triggers validate lines, lock approved records and check correction references. |
| `20261220220200_payroll_reporting.sql` | Provides the effective salary basis and annual employee totals grouped by currency. |

### Access and privacy

The dashboard route is `/dashboard/payroll`. Every employee can open their own approved statements for a selected year. Management rights come from Settings → Team & access → Payroll. Owner and Admin start with full access. Other roles start with none.

| Payroll level | Additional access |
|---|---|
| View | See staff pay and monthly runs, including approved PDFs. |
| Edit | Set employment terms, create drafts and discard unapproved runs. |
| Full | Change salary history, confirm rates, approve runs and download annual CSV and payment files. |

Personal payroll views, edits and exports go through `SensitiveAccessService.record()` with resource `payroll` and affected staff IDs. Failure to record access blocks the request. General activities contain record references without salary figures. Default staff exports exclude pay and AHV/AVS numbers. The employee lookup used by the assistant does not query salary history.

### Calculation and review

1. Choose a month. In Annual rates, review the examples and confirm the values for the selected year. The payroll API validates `tenant_settings` keys of the form `payroll.rates.2026` separately from generic settings. Missing years start unconfirmed. Percentages use integer basis points and the per-child monthly amount uses CHF minor units.
2. Check the latest applicable employment record and salary for each selected employee. Enter paid hours for hourly salaries. The salary is already at the contracted workload. Yearly pay is distributed over twelve months with cumulative rounding. A 13th salary is shown as a monthly share, included for yearly pay and added at one twelfth for monthly and hourly pay. There is no automatic partial-month proration.
3. Create a draft and review each breakdown. The flat employee rates apply to gross pay, including allowances and gross corrections. Withholding requires a matching canton and code. Check special cases, caps and exemptions separately. The tool does not provide certified payroll or Swissdec reporting.
4. Approve after review. Each tenant has one `payroll_runs` row per first-of-month date, with a confirmed `rates_snapshot`. If rates change before approval, discard the draft and recalculate it. Approval records the active approver and time.
5. A `payslips` row holds employee, run, currency, gross and net minor units, signed JSON lines and `pdf_document_id`. The first line stores employee and employer names, period and salary inputs. A gross or net correction must reference the same employee's approved slip in the preceding calendar month and the same currency. Approved amounts stay unchanged.

### Files

- Approval archives a German PDF in the existing private `documents` bucket. Metadata uses `entity_type = 'payslip'` without a general document subject. French and Italian copies use the same snapshot. Only authenticated downloads are available.
- The annual CSV provides salary-certificate inputs from approved runs, with signed components, gross and net amounts. It is a working file for review.
- The payment export creates a domestic CHF `pain.001.001.09` salary batch for positive net amounts. Enter ordinary CH or LI IBANs at download time. The application does not persist the accounts or transmit payment instructions to a bank. Repeated downloads keep the same run and transfer identifiers. Verify the file with the bank before use.

## Child consents

The migrations dated 20261220230000 through 20261220230200 add consent collection. Each tenant has a `tenant_settings` row keyed by `consent.purposes`. Its JSON array retains every version of each of eight purposes, with text in English, German, French, Italian and Albanian. A settings editor publishes a new version from a child's Consents tab. This changes the wording for the whole tenant. Existing decisions remain in history.

### Table `kid_consents`

Each decision has a UUID `id`, `tenant_id`, `kid_id`, `purpose_key`, `purpose_version`, `language`, `status` (granted, denied or withdrawn), `given_by_parent_id`, `method` (paper, link or contract), optional `document_id`, `created_at` and an identity `sequence_no` for ties. Inserts validate the guardian, current wording and any linked consent scan for the same child. Updates and deletes are blocked. The `current_kid_consents` view selects the latest decision per tenant, child and purpose. Only grants at the current version count.

`record_parent_consents` consumes a verified single-use parent link and inserts decisions in one transaction, including the signature for contract links. Staff can record paper choices with family edit access. Attaching a scan also requires document edit access. Class viewers can print an internal matrix. The separate parent contact list requires hub edit access and family visibility. It includes only the contact details of the current guardian who granted sharing.

## Child protection (21 Dec 2026, `20261221100000`–`100200`)

**Restricted.** Deliberately separate from `incidents`, `kid_medical_notes`, `documents` and the `documents` bucket. Read and worked on only by the **Owner** (`roles.is_owner_role`) and the users in `tenant_settings` `child_protection.leads` — resource `child_protection`, resolved in `lib/permissions/child-protection.ts`, never from `role_permissions` (check `role_permissions_child_protection_none` keeps every role at `none`; the roles API refuses other levels; the permission matrix shows the row read-only). Any active staff member can **submit** a concern (write-only: the answer is `{ id, submitted_at }`). Never in activity details, search, exports, notifications text or the AI assistant: the only activity is "Restricted record updated" (no executor, no names, no metadata); a child's Health access log filters these rows out.

| Table | Columns |
|------|---------|
| `concerns` | `tenant_id`, `kid_id` FK kids (no ON DELETE: a child with a concern can't be hard-deleted), `observed_at` timestamptz, `observed_by` FK users (the submitter), `category` (`physical, emotional, neglect, sexual, domestic_situation, other`), `description`, `child_statements`, `actions_taken`, `status` (`open, monitoring, discussed_with_parents, reported_to_kesb, closed`), `kesb_reported_at` date, `kesb_reference`, `closed_reason`, `created_at`, `updated_at`. Checks: KESB status needs the date, closed needs a reason. Trigger `concerns_guard`: the submitted facts are immutable, rows are never deleted. |
| `concern_entries` | Append-only (trigger + grants: service_role has select/insert only; no truncate). `concern_id`, `entry_type` (`note, consultation, parent_meeting, decision, status_change`), `occurred_at`, `author_id`, `body` (for decisions: the reasoning), `participants`, `decision` (`monitor, talk_to_parents, report_to_kesb`, only on decisions), `from_status` / `to_status`, `attachments` jsonb `[{ path, name, mime, size }]` (paths in the private bucket, never sent to the browser). |

- **Bucket** `child-protection`: private, 20 MB, PDF / JPEG / PNG / HEIC / WebP, no storage policies; 60-second signed URLs for the Owner / leads only.
- **Guided flow**: facts (the submission) → consult a lead (a `consultation` entry; required before a decision) → decision with reasoning: monitor → `monitoring`; talk to parents → stays until a `parent_meeting` entry → `discussed_with_parents`; report to KESB → `reported_to_kesb` + date (+ reference). Closing needs a reason; only a closed concern can be reopened.
- **Settings**: `child_protection.leads` `{ user_ids }` (Owner only), `child_protection.kesb_contacts` `{ contacts: [{ location_id, authority, address, phone, email, notes }] }` — one per location; the concern shows the KESB of the child's class location.
- **D6 log**: `sensitive_data_access_log.resource = 'child_protection'`, contexts `concern_submit, concern_list, concern, concern_attachment, concern_access_log`, subject `concern` (+ `kid_ids`), recorded before data is returned or written.
- **Notifications**: type `child_protection` to each active lead and the Owner role, fixed text, entity `concern`.

## Languages, documents per language, supervision report (21 Dec 2026, `20261221120000`–`120200`)

- **App languages** `de`, `fr`, `it`, `en` (`lib/locale.ts`), formatted with the Swiss locales `de-CH`, `fr-CH`, `it-CH`, `en-CH` (dates `21.12.2026`, CHF amounts, weekday names). Texts: `messages/app/{de,fr,it,en}.json` (same keys, checked by a test). The landing page keeps its own `en`/`al` cookie setup (`messages/en.json`, `al.json`).
- **Whose language**: a staff member's `users.preferred_language`, else the organisation's default — `tenant_settings` key `i18n` `{ default_language }` (default `de`; Settings → Language). A family's documents: the first active parent with `parents.preferred_language`, else the organisation's default (`familyLanguage` in `lib/i18n.ts`).
- **Documents per language**: contracts render dates, days, fee and "open-ended" in `contract_templates.language`; invoices use the family's language when the invoice layout supports it, else the billing settings' language; payslips (de/fr/it) are archived at approval in the employee's language (file name `<id>.<lang>.pdf`; older files without a suffix are German) and rendered on the fly in another language; incident report PDF `GET /api/children/:id/incidents/:incidentId/pdf?lang=` (same access and D6 export log as the printable report) and consent PDF `GET /api/children/:id/consents/pdf?lang=&blank=1` (decisions, or a blank form to sign). Without `lang` the family's / employee's language is used.
- **Licensed places**: `locations.licensed_places`. `GET /api/locations` returns `classes_capacity` (sum of `classes.capacity`) and `capacity_warning` when it is over the licence; class create/update responses carry the same warning. It warns, it does not block.
- **Supervision report** `GET /api/supervision-report?location_id=&from=&to=` and the printable page `/dashboard/staff/supervision` (any of the four languages): licensed vs booked places per weekday (peak of morning/afternoon over the period, active bookings), staff (shifts at the location or its classes + class leads/assistants) with position, qualification and Pensum from `work_tracking`, the ratio summary (`RatioService.rangeReport`) and incident counts by type/severity (no drafts). Needs `roster` view. Check statuses only with `staff_checks` view — status per check type, never the result, notes, title, dates or files — logged as `staff_checks` `export`, context `supervision_report`; incident counts only with `incidents` view. Activity "Supervision report" `exported`.
