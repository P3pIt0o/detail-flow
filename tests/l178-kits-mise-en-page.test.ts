import { createElement, isValidElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L178 — mise en page : sauts de page et résumé hors des pages client, lien à droite sur la page publique. */
const rendered = vi.hoisted(() => ({ doc: null as unknown }))
vi.mock("@react-pdf/renderer", async (original) => ({
  ...(await original<typeof import("@react-pdf/renderer")>()),
  renderToBuffer: async (doc: unknown) => {
    rendered.doc = doc
    return Buffer.from("%PDF-")
  },
}))

import { KitList } from "@/components/formation/kits"
import { FOR_YOU, getKit } from "@/lib/formation/kits/content"
import { renderKitPdf } from "@/lib/formation/kits/pdf"

/** Arbre du document dans l'ordre de lecture : composants maison déroulés, textes et sauts de page. */
function flatten(node: ReactNode, out: string[] = []): string[] {
  if (typeof node === "string") out.push(node)
  else if (Array.isArray(node)) node.forEach((n) => flatten(n, out))
  else if (isValidElement<{ children?: ReactNode; break?: boolean }>(node)) {
    if (node.props.break) out.push("<saut>")
    const type = node.type as unknown
    // BlockView et Rich sont des fonctions pures, sans hooks.
    if (typeof type === "function" && ["BlockView", "Rich"].includes(type.name)) flatten((type as (p: unknown) => ReactNode)(node.props), out)
    else flatten(node.props.children, out)
  }
  return out
}

describe("L178 — mise en page des kits", () => {
  it("document client : résumé après le saut vers la page des consignes", async () => {
    const kit = getKit("cgv-annulation")!
    await renderKitPdf(kit, null)
    const lu = flatten(rendered.doc as ReactNode)
    const saut = lu.lastIndexOf("<saut>")
    expect(lu.filter((t) => t === "<saut>")).toHaveLength(2) // annulation, consignes
    expect(lu[saut + 1]).toBe(FOR_YOU)
    expect(lu.indexOf(kit.resume)).toBeGreaterThan(saut)
  })
  it("CGV : si le prestataire annule, indemnité au client égale à l'acompte, à l'article 4 et sur la page d'annulation", async () => {
    await renderKitPdf(getKit("cgv-annulation")!, null)
    const lu = flatten(rendered.doc as ReactNode).join("\n")
    const page = lu.indexOf("Politique d'annulation")
    // La force majeure excuse l'indemnité seule, jamais le remboursement : deux phrases distinctes.
    expect(lu.slice(0, page)).toMatch(
      /l'acompte est intégralement remboursé\. Sauf cas de force majeure, le prestataire verse en plus au client une indemnité d'un montant équivalent\./,
    )
    expect(lu.slice(page)).toMatch(
      /votre acompte vous est remboursé\. Sauf cas de force majeure, nous vous versons en plus une indemnité d'un montant équivalent\./,
    )
  })
  it("CGV : la force majeure protège le client partout où son acompte est retenu", async () => {
    await renderKitPdf(getKit("cgv-annulation")!, null)
    const lu = flatten(rendered.doc as ReactNode).join("\n")
    expect(lu).toMatch(/non honoré sans prévenir entraîne la perte de l'acompte versé, sauf cas de force majeure\./)
    expect(lu).toMatch(/l'acompte de _+ n'est pas remboursé, sauf cas de force majeure\./)
  })
  it("les cases à cocher numérotées gardent leur numéro", async () => {
    await renderKitPdf(getKit("creer-micro")!, null)
    const lu = flatten(rendered.doc as ReactNode)
    expect(lu.some((t) => t.startsWith("1. Choisis ton statut"))).toBe(true)
    expect(lu.some((t) => t.startsWith("10. Prépare ta facture"))).toBe(true)
  })
  it("sans compte, « Version vierge » reste sur la ligne du titre à 390 px", () => {
    const list = (signedIn: boolean) => renderToStaticMarkup(createElement(KitList, { signedIn }))
    expect(list(false)).not.toContain("flex-col")
    expect(list(true)).toContain("flex-col")
  })
  it("les documents ne proposent que les téléchargements validés (la check-list reste dans la liste des outils)", () => {
    expect(renderToStaticMarkup(createElement(KitList, { signedIn: true }))).not.toContain("/formation/outils/")
  })
  it("un lien suivi d'une virgule ne l'avale pas", async () => {
    await renderKitPdf(getKit("cibles-pros")!, null)
    const liens: string[] = []
    const chercher = (node: ReactNode): void => {
      if (Array.isArray(node)) return node.forEach(chercher)
      if (!isValidElement<{ children?: ReactNode; src?: string }>(node)) return
      if (node.props.src?.startsWith("https://")) liens.push(node.props.src)
      const type = node.type as unknown
      if (typeof type === "function" && ["BlockView", "Rich"].includes(type.name)) chercher((type as (p: unknown) => ReactNode)(node.props))
      else chercher(node.props.children)
    }
    chercher(rendered.doc as ReactNode)
    expect(liens).toContain("https://www.service-public.gouv.fr/particuliers/actualites/A19003")
  })
  it("un lien d'avis trop long pour un QR code ne bloque pas le document", async () => {
    const profile = { fields: { avis: `https://g.page/${"a".repeat(5000)}` }, formules: [], logo: null }
    await expect(renderKitPdf(getKit("fiche-google")!, profile)).resolves.toBeDefined()
  })
})
