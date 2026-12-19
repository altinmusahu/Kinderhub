import { z } from "zod"
import { ALLERGEN_CATEGORIES } from "@/lib/kid-health"

export const upsertClassMenuCellSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  meal_type: z.enum(["breakfast", "snack", "lunch"]),
  description: z.string().trim().min(1, "Description is required").max(500),
  allergen_categories: z.array(z.enum(ALLERGEN_CATEGORIES)).max(ALLERGEN_CATEGORIES.length).default([]).transform((v) => [...new Set(v)]),
})

export const menuAllergenQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  meal_type: z.enum(["breakfast", "snack", "lunch"]),
})

export type UpsertClassMenuCellInput = z.infer<typeof upsertClassMenuCellSchema>

export const copyClassMenuWeekSchema = z.object({
  source_class_id: z.string().uuid(),
  week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Week must be YYYY-MM-DD"),
})

export type CopyClassMenuWeekInput = z.infer<typeof copyClassMenuWeekSchema>
