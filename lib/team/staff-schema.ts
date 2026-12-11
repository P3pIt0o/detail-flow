/**
 * L94 — Déclarations Drizzle des tables « agenda par collaborateur » (scripts/team-staff-migration.sql).
 * Hors de lib/db/schema.ts (même principe que L75) : le code fonctionne avant la migration, où
 * les lectures tolèrent l'erreur 42P01 / 42703 (mode équipe désactivé). Toujours filtrer par companyId.
 */
import { boolean, index, integer, pgTable, serial, text, uniqueIndex } from "drizzle-orm/pg-core"

export const teamStaff = pgTable(
  "team_staff",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId").notNull(),
    // Compte L93 lié (facultatif : un salarié sans compte peut avoir un agenda).
    userId: text("userId"),
    displayName: text("displayName").notNull(),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sortOrder").notNull().default(0),
  },
  (t) => ({ byCompany: index("team_staff_companyId_idx").on(t.companyId) }),
)

export const teamStaffHours = pgTable("team_staff_hours", {
  id: serial("id").primaryKey(),
  companyId: integer("companyId").notNull(),
  staffId: integer("staffId").notNull(),
  dayOfWeek: integer("dayOfWeek").notNull(),
  isOpen: boolean("isOpen").notNull().default(true),
  openTime: text("openTime").notNull(),
  closeTime: text("closeTime").notNull(),
})

export const teamStaffTimeOff = pgTable("team_staff_time_off", {
  id: serial("id").primaryKey(),
  companyId: integer("companyId").notNull(),
  staffId: integer("staffId").notNull(),
  startDate: text("startDate").notNull(),
  endDate: text("endDate").notNull(),
  startTime: text("startTime"),
  endTime: text("endTime"),
})

export const teamStaffServices = pgTable("team_staff_services", {
  id: serial("id").primaryKey(),
  companyId: integer("companyId").notNull(),
  staffId: integer("staffId").notNull(),
  serviceId: integer("serviceId").notNull(),
})

export const bookingStaff = pgTable(
  "booking_staff",
  {
    id: serial("id").primaryKey(),
    companyId: integer("companyId").notNull(),
    bookingId: integer("bookingId").notNull(),
    staffId: integer("staffId").notNull(),
    date: text("date").notNull(),
    startTime: text("startTime").notNull(),
    endTime: text("endTime").notNull(),
  },
  (t) => ({
    oneBooking: uniqueIndex("booking_staff_booking_unique").on(t.bookingId),
    // Filet : un collaborateur ne peut pas avoir deux rendez-vous au même instant de début.
    oneStart: uniqueIndex("booking_staff_slot_unique").on(t.staffId, t.date, t.startTime),
  }),
)
