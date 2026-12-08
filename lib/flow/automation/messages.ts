/**
 * Textes des messages Flow au client (L130). Fichier PUR.
 * Phrases courtes, vouvoiement, signées du nom de l'entreprise du pro.
 * Relances et offres portent toujours le lien de désinscription.
 */
import { firstNameOf, formatEuros } from "./rules"

export type FlowMessage = { text: string; subject: string; html: string }

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

function hello(name: string): string {
  const first = firstNameOf(name)
  return first ? `Bonjour ${first}` : "Bonjour"
}

type Line = string | { link: string; label: string }

/** Construit le SMS (texte) et l'e-mail (HTML simple) à partir des mêmes lignes. */
function build(subject: string, lines: Line[], signature: string, unsubscribeUrl?: string): FlowMessage {
  const textParts = lines.map((l) => (typeof l === "string" ? l : `${l.label} : ${l.link}`))
  let text = `${textParts.join(" ")} — ${signature}`
  if (unsubscribeUrl) text += `. Ne plus recevoir : ${unsubscribeUrl}`

  const p = (inner: string) => `<p style="font-size:15px;line-height:1.6;margin:0 0 12px;">${inner}</p>`
  const htmlLines = lines.map((l) =>
    typeof l === "string"
      ? p(escapeHtml(l))
      : p(`<a href="${escapeHtml(l.link)}" style="color:#1473f5;font-weight:600;">${escapeHtml(l.label)}</a>`),
  )
  const footer = unsubscribeUrl
    ? `<p style="font-size:12px;color:#64748b;margin:24px 0 0;"><a href="${escapeHtml(unsubscribeUrl)}" style="color:#64748b;">Ne plus recevoir ces messages</a></p>`
    : ""
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;max-width:520px;">${htmlLines.join("")}${p(
    escapeHtml(signature),
  )}${footer}</div>`
  return { text, subject, html }
}

export function weatherMessage(input: {
  name: string
  companyName: string
  kind: "rain" | "frost"
  whenLabel: string
  manageUrl: string | null
  bookingUrl: string
  /** L137 — créneaux libres proposés et lien pour en choisir un (le rendez-vous est alors déplacé). */
  reschedule?: { url: string; slotLabels: string[] } | null
}): FlowMessage {
  const what = input.kind === "rain" ? "de la pluie forte est prévue" : "du gel est prévu"
  const next: Line[] = input.reschedule
    ? [{ label: "Pour choisir un autre créneau", link: input.reschedule.url }] // les créneaux s'affichent sur la page : SMS court
    : [
        input.manageUrl
          ? { label: "Pour annuler et choisir un autre créneau", link: input.manageUrl }
          : { label: "Pour choisir un autre créneau", link: input.bookingUrl },
      ]
  return build(`Votre rendez-vous du ${input.whenLabel}`, [`${hello(input.name)}, ${what} pour votre rendez-vous du ${input.whenLabel}.`, ...next], input.companyName)
}

/** L137 — client pas revenu depuis plusieurs mois. */
export function idleMessage(input: { name: string; companyName: string; bookingUrl: string; unsubscribeUrl: string }): FlowMessage {
  return build(
    `Des nouvelles de ${input.companyName}`,
    [`${hello(input.name)}, cela fait un moment que nous ne nous sommes pas vus.`, { label: "Réservez", link: input.bookingUrl }],
    input.companyName,
    input.unsubscribeUrl,
  )
}

export function followupMessage(input: {
  name: string
  companyName: string
  serviceName: string
  bookingUrl: string
  unsubscribeUrl: string
}): FlowMessage {
  return build(
    `L'entretien de votre ${input.serviceName}`,
    [`${hello(input.name)}, c'est le bon moment pour l'entretien de votre ${input.serviceName}.`, { label: "Réservez", link: input.bookingUrl }],
    input.companyName,
    input.unsubscribeUrl,
  )
}

/** Première phrase de la relance au rythme : la seule que le pro peut réécrire (L156). */
export function rhythmIntro(input: { name: string; serviceName: string; vehicleLabel: string }): string {
  return `${hello(input.name)}, c'est le moment pour votre ${[input.serviceName, input.vehicleLabel].filter(Boolean).join(" ")}.`
}

/** L153 — client en retard sur son rythme : sa prestation habituelle et 2 vrais créneaux ; prix seulement s'il y a une réduction. */
export function rhythmMessage(input: {
  name: string
  companyName: string
  serviceName: string
  vehicleLabel: string
  dayLabel: string
  times: string[]
  price: { priceCents: number; finalCents: number } | null
  bookingUrl: string
  unsubscribeUrl: string
  /** L156 — accroche réécrite par le pro (vide : celle de Flow). */
  intro?: string
}): FlowMessage {
  const own = input.intro?.trim()
  const intro = own ? (/[.!?…]$/.test(own) ? own : `${own}.`) : rhythmIntro(input)
  const offer = input.price ? ` Ce jour-là, il est à ${formatEuros(input.price.finalCents)} au lieu de ${formatEuros(input.price.priceCents)}.` : ""
  return build(
    `Votre ${input.serviceName}`,
    [
      `${intro} Il me reste ${input.dayLabel} à ${input.times.slice(0, 2).join(" ou ")}.${offer}`,
      { label: "Réservez ici", link: input.bookingUrl },
    ],
    input.companyName,
    input.unsubscribeUrl,
  )
}

/** L152 — offre personnelle d'un jour creux : la prestation habituelle du client, à prix réduit. */
export function gapMessage(input: {
  name: string
  companyName: string
  serviceName: string
  vehicleLabel: string
  priceCents: number
  finalCents: number
  /** « demain », « mardi »… */
  dayLabel: string
  /** 1 ou 2 créneaux libres (« 09:00 »). */
  times: string[]
  bookingUrl: string
  unsubscribeUrl: string
  /** L156 — mot ajouté par le pro. */
  note?: string
}): FlowMessage {
  const slots = input.times.slice(0, 2)
  const left = slots.length === 2 ? `Il me reste ${slots[0]} ou ${slots[1]}.` : `Il me reste ${slots[0]}.`
  return build(
    `${input.serviceName} à ${formatEuros(input.finalCents)} ${input.dayLabel}`,
    [
      `${hello(input.name)}, votre ${[input.serviceName, input.vehicleLabel].filter(Boolean).join(" ")}, à ${formatEuros(input.finalCents)} au lieu de ${formatEuros(input.priceCents)} ${input.dayLabel}. ${left}`,
      ...(input.note ? [input.note] : []),
      { label: "Réservez ici", link: input.bookingUrl },
    ],
    input.companyName,
    input.unsubscribeUrl,
  )
}

/** L156 — texte réécrit par le pro : la désinscription est TOUJOURS ajoutée ici, jamais saisie. */
export function customFlowMessage(subject: string, text: string, unsubscribeUrl: string): FlowMessage {
  const body = text.trim().replace(/[.\s]+$/, "")
  const paragraphs = body
    .split(/\n+/)
    .map((p) => `<p style="font-size:15px;line-height:1.6;margin:0 0 12px;">${escapeHtml(p)}</p>`)
    .join("")
  const footer = `<p style="font-size:12px;color:#64748b;margin:24px 0 0;"><a href="${escapeHtml(unsubscribeUrl)}" style="color:#64748b;">Ne plus recevoir ces messages</a></p>`
  return {
    subject,
    text: `${body}. Ne plus recevoir : ${unsubscribeUrl}`,
    html: `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;max-width:520px;">${paragraphs}${footer}</div>`,
  }
}

export function seasonMessage(input: {
  name: string
  companyName: string
  seasonLabel: string
  serviceName: string
  priceCents: number
  discountCents: number | null
  bookingUrl: string
  unsubscribeUrl: string
}): FlowMessage {
  // « à partir de » : le prix du catalogue peut varier selon la catégorie choisie à la réservation.
  const offer = input.discountCents
    ? `${input.serviceName} à partir de ${formatEuros(input.priceCents)} (${formatEuros(input.discountCents)} de remise le jour du rendez-vous).`
    : `${input.serviceName} à partir de ${formatEuros(input.priceCents)}.`
  const label = input.seasonLabel.charAt(0).toUpperCase() + input.seasonLabel.slice(1)
  return build(
    `${label} : ${input.serviceName}`,
    [`${hello(input.name)}, ${input.seasonLabel} : ${offer}`, { label: "Réservez", link: input.bookingUrl }],
    input.companyName,
    input.unsubscribeUrl,
  )
}
