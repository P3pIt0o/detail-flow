/**
 * L109 — Import CSV des prospects (super-admin).
 * Colonnes : email, prenom, entreprise, pays, source, accord.
 * Accepte « ; » ou « , », BOM UTF-8, guillemets (avec "" échappés).
 */

import { normalizeEmail } from "./token"

export type ImportedContact = {
  email: string
  firstName: string | null
  company: string | null
  country: string | null
  consent: boolean
  source: string | null
}

export type CsvParseResult = { rows: ImportedContact[]; rejected: { line: number; reason: string }[] }

export const MAX_CSV_ROWS = 5000
const EMAIL_RX = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/

/** Découpe un texte CSV en lignes de cellules (RFC 4180 simplifiée). */
export function splitCsv(text: string, delimiter: string): string[][] {
  const out: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += c
    } else if (c === '"' && cell.trim() === "") {
      quoted = true
      cell = ""
    } else if (c === delimiter) {
      row.push(cell)
      cell = ""
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++
      row.push(cell)
      out.push(row)
      row = []
      cell = ""
    } else cell += c
  }
  if (cell !== "" || row.length) {
    row.push(cell)
    out.push(row)
  }
  return out
}

/** Code pays ISO à 2 lettres, ou null (inconnu). */
export function normalizeCountry(value: string | null | undefined): string | null {
  const v = (value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
  if (!v) return null
  if (["fr", "fra", "france"].includes(v)) return "FR"
  if (["ch", "che", "suisse", "switzerland", "schweiz", "svizzera"].includes(v)) return "CH"
  if (["be", "belgique", "belgium"].includes(v)) return "BE"
  if (["lu", "luxembourg"].includes(v)) return "LU"
  if (/^[a-z]{2}$/.test(v)) return v.toUpperCase()
  return null
}

export function parseConsent(value: string | null | undefined): boolean {
  return ["oui", "o", "yes", "y", "1", "true", "vrai", "x"].includes((value ?? "").trim().toLowerCase())
}

const clean = (v: string | undefined, max = 120): string | null => {
  const s = (v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim()
  return s ? s.slice(0, max) : null
}

export function parseContactsCsv(input: string): CsvParseResult {
  const text = input.replace(/^﻿/, "")
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ""
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ","
  const lines = splitCsv(text, delimiter)
  const rejected: CsvParseResult["rejected"] = []
  if (!lines.length) return { rows: [], rejected: [{ line: 1, reason: "Fichier vide" }] }

  const header = lines[0].map((h) =>
    h
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, ""),
  )
  const col = (name: string) => header.indexOf(name)
  const idx = {
    email: col("email") >= 0 ? col("email") : col("e-mail"),
    prenom: col("prenom"),
    entreprise: col("entreprise"),
    pays: col("pays"),
    source: col("source"),
    accord: col("accord"),
  }
  if (idx.email < 0) return { rows: [], rejected: [{ line: 1, reason: "Colonne « email » absente" }] }

  const byEmail = new Map<string, ImportedContact>()
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i]
    if (cells.every((c) => c.trim() === "")) continue
    if (byEmail.size >= MAX_CSV_ROWS) {
      rejected.push({ line: i + 1, reason: `Au-delà de ${MAX_CSV_ROWS} lignes` })
      continue
    }
    const get = (k: keyof typeof idx) => (idx[k] >= 0 ? cells[idx[k]] : undefined)
    const email = normalizeEmail(get("email") ?? "")
    if (!EMAIL_RX.test(email) || email.length > 254) {
      rejected.push({ line: i + 1, reason: "E-mail invalide" })
      continue
    }
    byEmail.set(email, {
      email,
      firstName: clean(get("prenom"), 60),
      company: clean(get("entreprise")),
      // Pays saisi mais non reconnu → « XX » (autre pays : accord exigé) ; seul un pays vide permet de le deviner.
      country: normalizeCountry(get("pays")) ?? (clean(get("pays"), 60) ? "XX" : null),
      consent: parseConsent(get("accord")),
      source: clean(get("source"), 80),
    })
  }
  return { rows: [...byEmail.values()], rejected }
}
