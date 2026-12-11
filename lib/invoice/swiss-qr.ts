/**
 * L107 — QR-facture suisse (Swiss Payments Code, SIX « Implementation
 * Guidelines for the QR-bill », version 2.3) : logique PURE et testable.
 *
 * - Adresse du créancier en format structuré « S » (seul admis depuis le 21/11/2025).
 * - QR-IBAN (IID 30000-31999) → référence QRR (26 chiffres + contrôle modulo 10 récursif).
 * - IBAN classique → référence « NON », numéro de facture en message.
 * - Jamais sur un avoir ; seulement CHF / EUR ; montant = reste à régler (> 0).
 * - Débiteur non renseigné (champ facultatif : l'adresse client n'est pas structurée).
 */

export type SwissQrInput = {
  documentType: string | null
  number: string | null
  invoiceId: number
  issuerCountry: string | null
  issuerName: string | null
  issuerAddress: string | null
  issuerIban: string | null
  currencyCode: string | null
  balanceCents: number
}

export type SwissQrBill = {
  payload: string
  iban: string
  /** IBAN groupé par 4 pour l'affichage. */
  ibanDisplay: string
  creditor: { name: string; street: string; buildingNumber: string; postalCode: string; town: string; country: string }
  currency: "CHF" | "EUR"
  /** Montant au format QR (« 1234.50 »). */
  amount: string
  referenceType: "QRR" | "NON"
  reference: string
  /** Référence QRR groupée (2 + 5×5) pour l'affichage ; "" si NON. */
  referenceDisplay: string
  message: string
}

const clean = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim()

/** Contrôle IBAN ISO 13616 (modulo 97). */
export function isValidIban(raw: string): boolean {
  const iban = raw.replace(/\s+/g, "").toUpperCase()
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false
  const moved = iban.slice(4) + iban.slice(0, 4)
  let rest = 0
  for (const ch of moved) {
    const n = ch >= "A" ? String(ch.charCodeAt(0) - 55) : ch
    for (const d of n) rest = (rest * 10 + Number(d)) % 97
  }
  return rest === 1
}

/** QR-IBAN : IBAN CH/LI dont l'IID (positions 5 à 9) est entre 30000 et 31999. */
export function isQrIban(raw: string): boolean {
  const iban = raw.replace(/\s+/g, "").toUpperCase()
  if (!/^(CH|LI)/.test(iban)) return false
  const iid = Number(iban.slice(4, 9))
  return iid >= 30000 && iid <= 31999
}

const MOD10_TABLE = [0, 9, 4, 6, 8, 2, 7, 1, 3, 5]

/** Chiffre de contrôle modulo 10 récursif (référence QRR / BVR). */
export function mod10Recursive(digits: string): number {
  let carry = 0
  for (const d of digits) carry = MOD10_TABLE[(carry + Number(d)) % 10]
  return (10 - carry) % 10
}

/** Référence QRR à 27 chiffres construite depuis l'identifiant de la facture. */
export function qrReferenceFromInvoiceId(invoiceId: number): string {
  const base = String(Math.trunc(Math.abs(invoiceId))).padStart(26, "0").slice(-26)
  return base + String(mod10Recursive(base))
}

/**
 * Adresse structurée depuis l'adresse de facturation libre : la dernière partie
 * (ligne ou segment séparé par une virgule) doit être « NPA localité »
 * (ex. « 1204 Genève »), la précédente « rue numéro ». Sinon null.
 */
export function parseSwissAddress(raw: string | null | undefined) {
  const parts = (raw ?? "")
    .split(/[\n,]+/)
    .map(clean)
    .filter(Boolean)
    .filter((p) => !/^(suisse|switzerland|schweiz|svizzera|ch)$/i.test(p))
  if (parts.length < 2) return null
  const city = parts[parts.length - 1].match(/^(?:CH[- ]?)?(\d{4})\s+(.+)$/i)
  if (!city) return null
  const streetLine = parts[parts.length - 2]
  const m = streetLine.match(/^(.*\D)\s+(\d+\s?[a-zA-Z]?)$/)
  const street = (m ? m[1] : streetLine).trim()
  const buildingNumber = m ? m[2].replace(/\s/g, "") : ""
  if (street.length > 70 || buildingNumber.length > 16 || city[2].length > 35) return null
  return { street, buildingNumber, postalCode: city[1], town: city[2].trim() }
}

function groupIban(iban: string) {
  return iban.replace(/(.{4})/g, "$1 ").trim()
}

function groupQrr(ref: string) {
  return `${ref.slice(0, 2)} ${ref.slice(2).replace(/(.{5})/g, "$1 ").trim()}`
}

/** Raison de l'absence de QR-facture (null = QR-facture possible ou sans objet). */
export function swissQrUnavailableReason(input: {
  issuerCountry: string | null
  issuerIban: string | null
  issuerAddress: string | null
}): string | null {
  if ((input.issuerCountry ?? "").toUpperCase() !== "CH") return null
  const iban = (input.issuerIban ?? "").replace(/\s+/g, "").toUpperCase()
  if (!iban) return null
  if (!/^(CH|LI)/.test(iban) || !isValidIban(iban)) {
    return "Entreprise en Suisse : la QR-facture ne sera pas ajoutée, car l'IBAN n'est pas un IBAN suisse valide."
  }
  if (!parseSwissAddress(input.issuerAddress)) {
    return "Entreprise en Suisse : la QR-facture ne sera pas ajoutée, car l'adresse de facturation ne se termine pas par « NPA localité » (ex. 1204 Genève)."
  }
  return null
}

/** Construit la QR-facture, ou null si elle ne s'applique pas. */
export function buildSwissQrBill(input: SwissQrInput): SwissQrBill | null {
  if (input.documentType === "credit_note") return null
  if (!input.number) return null
  if ((input.issuerCountry ?? "").toUpperCase() !== "CH") return null
  const currency = (input.currencyCode ?? "").toUpperCase()
  if (currency !== "CHF" && currency !== "EUR") return null
  if (!Number.isInteger(input.balanceCents) || input.balanceCents <= 0 || input.balanceCents > 99_999_999_999) return null
  const iban = (input.issuerIban ?? "").replace(/\s+/g, "").toUpperCase()
  if (!/^(CH|LI)/.test(iban) || !isValidIban(iban)) return null
  const address = parseSwissAddress(input.issuerAddress)
  const name = clean(input.issuerName).slice(0, 70)
  if (!address || !name) return null

  // Centimes entiers → « 1234.50 » sans calcul flottant.
  const amount = `${Math.trunc(input.balanceCents / 100)}.${String(input.balanceCents % 100).padStart(2, "0")}`
  const qr = isQrIban(iban)
  const reference = qr ? qrReferenceFromInvoiceId(input.invoiceId) : ""
  const message = `Facture ${input.number}`.slice(0, 140)
  const creditor = { name, ...address, country: "CH" }

  const lines = [
    "SPC",
    "0200",
    "1",
    iban,
    "S",
    creditor.name,
    creditor.street,
    creditor.buildingNumber,
    creditor.postalCode,
    creditor.town,
    creditor.country,
    // Créancier final : réservé, 7 champs vides.
    "", "", "", "", "", "", "",
    amount,
    currency,
    // Débiteur final : facultatif, non renseigné (7 champs vides).
    "", "", "", "", "", "", "",
    qr ? "QRR" : "NON",
    reference,
    message,
    "EPD",
  ]

  return {
    payload: lines.join("\n"),
    iban,
    ibanDisplay: groupIban(iban),
    creditor,
    currency,
    amount,
    referenceType: qr ? "QRR" : "NON",
    reference,
    referenceDisplay: qr ? groupQrr(reference) : "",
    message,
  }
}
