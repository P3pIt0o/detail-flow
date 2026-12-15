/**
 * L168 — Textes des relances (PUR). Tutoiement, signé Clément : la réponse arrive chez lui.
 */
import { escapeHtml, legalFooterLine } from "@/lib/newsletter/template"
import type { Blocker } from "./rules"

export type RelanceLinks = {
  fillUrl: string
  prestationsUrl: string
  hoursUrl: string
  pageUrl: string
  adminUrl: string
  unsubscribeUrl: string
}

/** Texte de la première relance, mot pour mot (demande de Clément). */
export const FIRST_SERVICES_TEXT = `Tu as ouvert ton compte DetailFlow et tu n'as pas encore rentré tes prestations.
Tu veux qu'on les remplisse à ta place ? Réponds à ce mail avec ta grille de prix, une photo suffit. On s'occupe du reste et ta page de réservation est prête.`

const BODIES: Record<Blocker, [string, string, string]> = {
  services: [
    FIRST_SERVICES_TEXT,
    "Il ne manque que tes prestations. Une photo de ta grille de prix suffit : réponds à ce mail avec, on les rentre pour toi.",
    "Dernier message à ce sujet. Envoie ta grille comme elle est, même écrite à la main, et ta page de réservation sera prête.",
  ],
  hours: [
    "Tes prestations sont en place. Vérifie tes horaires : ta page propose pour l'instant du lundi au samedi, de 9 h à 18 h. Change-les ou confirme-les, et ta page est prête.",
    "Tes horaires se règlent depuis ton téléphone, en 2 minutes. Ensuite tes clients réservent sans t'appeler.",
    "Dis-moi simplement quand tu travailles en répondant à ce mail. Je te guide pour le reste.",
  ],
  booking: [
    "Ta page de réservation est prête, il ne lui manque que des visiteurs. Voici ton lien. Mets-le dans ta bio Instagram et sur ta fiche Google.",
    "Envoie ton lien à un client régulier pour son prochain nettoyage. C'est le plus simple pour voir arriver ta première réservation.",
    "Ajoute ton lien à ton message d'absence et à tes publications. Tes clients choisissent leur créneau pendant que tu travailles.",
  ],
  absent: [
    "Ça fait un moment que tu n'es pas passé sur ton compte DetailFlow.",
    "Ton espace t'attend, avec ta page et tes rendez-vous. Un coup d'œil depuis ton téléphone suffit pour faire le point.",
    "Quelque chose te bloque ou ne te convient pas ? Réponds à ce mail, je lis tout.",
  ],
}

const SUBJECTS: Record<Blocker, [string, string, string]> = {
  services: ["Tes prestations, on les remplit pour toi ?", "Une photo de ta grille suffit", "Ta page attend tes prestations"],
  hours: ["Tes horaires, et ta page est prête", "Tes horaires en 2 minutes", "Quand est-ce que tu travailles ?"],
  booking: ["Ta page de réservation est prête : voici ton lien", "Ton premier rendez-vous en ligne", "Ton lien, partout où tes clients te cherchent"],
  absent: ["Il se passe des choses sur ton compte", "Ton espace t'attend", "Quelque chose te bloque ?"],
}

function buttons(blocker: Blocker, links: RelanceLinks): { label: string; url: string }[] {
  if (blocker === "services")
    return [
      { label: "Oui, remplis-les pour moi", url: links.fillUrl },
      { label: "Je les ajoute moi-même", url: links.prestationsUrl },
    ]
  if (blocker === "hours") return [{ label: "Indiquer mes horaires", url: links.hoursUrl }]
  if (blocker === "booking") return [{ label: "Voir ma page", url: links.pageUrl }]
  return [{ label: "Ouvrir mon espace", url: links.adminUrl }]
}

export function buildRelanceEmail(input: {
  blocker: Blocker
  rank: number
  firstName: string | null
  links: RelanceLinks
  newBookingCount?: number
  news?: string[]
  /** Réservation en ligne coupée : on ne promet pas « ta page est prête ». */
  bookingOpen?: boolean
}): { subject: string; text: string; html: string } {
  const { blocker, links } = input
  const i = Math.min(Math.max(input.rank, 1), 3) - 1
  const hello = input.firstName ? `Salut ${input.firstName},` : "Salut,"
  const closed = input.bookingOpen === false
  const lines = BODIES[blocker][i].split("\n")
  if (blocker === "hours" && i === 0 && closed) lines[0] = lines[0].replace(", et ta page est prête.", ".")
  if (blocker === "booking") lines.push(links.pageUrl)
  if (blocker === "absent" && i === 0) {
    const n = input.newBookingCount ?? 0
    const changes: string[] = []
    if (n > 0) changes.push(n === 1 ? "1 réservation reçue depuis ta dernière visite." : `${n} réservations reçues depuis ta dernière visite.`)
    if (input.news?.length) changes.push(`Du nouveau : ${input.news.join(", ")}.`)
    if (changes.length) lines.push("Voici ce qui a changé pour toi.", ...changes)
  }
  const [main, second] = buttons(blocker, links)
  const signature = "Clément, fondateur de DetailFlow"
  const footer = legalFooterLine()
  const text = [
    hello,
    lines.join("\n"),
    [main, second].filter(Boolean).map((b) => `${b.label} : ${b.url}`).join("\n"),
    signature,
    `${footer}\nNe plus recevoir ces messages : ${links.unsubscribeUrl}`,
  ].join("\n\n")
  const p = (s: string) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.55">${escapeHtml(s)}</p>`
  const html = `<div style="max-width:480px;margin:0 auto;padding:16px;font-family:Arial,Helvetica,sans-serif;color:#141a26;background:#ffffff">
${p(hello)}${lines.map(p).join("")}
<p style="margin:22px 0"><a href="${escapeHtml(main.url)}" style="display:block;background:#2f5be0;color:#ffffff;text-decoration:none;text-align:center;border-radius:10px;padding:14px 18px;font-size:16px;font-weight:bold">${escapeHtml(main.label)}</a></p>
${second ? `<p style="margin:0 0 22px;text-align:center"><a href="${escapeHtml(second.url)}" style="display:inline-block;padding:12px 8px;color:#2f5be0;font-size:16px">${escapeHtml(second.label)}</a></p>` : ""}
${p(signature)}
<p style="margin:28px 0 0;font-size:14px;line-height:1.5;color:#55607a">${escapeHtml(footer)}<br><a href="${escapeHtml(links.unsubscribeUrl)}" style="display:inline-block;padding:12px 0;color:#55607a">Ne plus recevoir ces messages</a></p>
</div>`
  const subject = blocker === "hours" && i === 0 && closed ? "Vérifie tes horaires" : SUBJECTS[blocker][i]
  return { subject, text, html }
}
