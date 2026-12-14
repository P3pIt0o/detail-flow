import { createElement, type ReactElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

/** L70 — chargement et erreur de la réservation. Tenant et contact simulés, aucune base. */
const h = vi.hoisted(() => ({ slug: null as string | null }))
const PHONES: Record<string, { phone: string; phoneRaw: string }> = {
  a: { phone: "06 11 11 11 11", phoneRaw: "0611111111" },
  b: { phone: "01 22 22 22 22", phoneRaw: "0122222222" },
}

vi.mock("@/lib/tenant", () => ({ getCurrentTenant: async () => (h.slug ? { slug: h.slug } : null) }))
vi.mock("@/lib/public-contact", () => ({
  getPublicContact: async () => PHONES[h.slug ?? ""] ?? { phone: null, phoneRaw: null },
}))

import Layout from "@/app/(site)/reservation/layout"
import ErrorPage from "@/app/(site)/reservation/error"
import Loading from "@/app/(site)/reservation/loading"
import { ERREUR_TITRE, ErrorScreen } from "@/components/error-screen"

const erreur = Object.assign(new Error("SECRET-BRUT select * from bookings"), { digest: "DIGEST-123" })

async function ecran(slug: string | null): Promise<string> {
  h.slug = slug
  const tree = await Layout({ children: createElement(ErrorPage, { error: erreur, reset: () => {} }) })
  return renderToStaticMarkup(tree)
}

type El = ReactElement<{ children?: ReactNode; onClick?: () => void }>
const boutons = (node: ReactNode): El[] => {
  if (Array.isArray(node)) return node.flatMap(boutons)
  if (!node || typeof node !== "object") return []
  const el = node as El
  return el.type === "button" ? [el] : boutons(el.props.children)
}

describe("L70 C1 — écran d'erreur de la réservation", () => {
  it("texte français, ni message technique ni référence", async () => {
    const html = await ecran("a")
    expect(html).toContain(ERREUR_TITRE)
    expect(html).toContain("Réessayer")
    expect(html).not.toContain("SECRET-BRUT")
    expect(html).not.toContain("DIGEST-123")
  })

  it("« Réessayer » appelle reset", () => {
    const reset = vi.fn()
    let page: ReactElement<Parameters<typeof ErrorScreen>[0]> | undefined
    renderToStaticMarkup(
      createElement(() => {
        page = (ErrorPage({ error: erreur, reset }) as ReactElement<{ children: NonNullable<typeof page> }>).props.children
        return null
      }),
    )
    const [bouton] = boutons(ErrorScreen(page!.props))
    bouton.props.onClick!()
    expect(reset).toHaveBeenCalledOnce()
  })
})

describe("L70 — l'en-tête fixe du site ne recouvre pas le titre", () => {
  it("marge haute de la hauteur de l'en-tête, nulle dans le widget", async () => {
    expect(await ecran("a")).toContain('<div class="pt-16 [.df-embed_&amp;]:pt-0">')
  })
})

describe("L70 C3 — téléphone du seul tenant de la requête", () => {
  it("A puis B : chacun son numéro et son accueil", async () => {
    const a = await ecran("a")
    expect(a).toContain('href="tel:0611111111"')
    expect(a).toContain("Appeler le 06 11 11 11 11")
    expect(a).toContain('href="/?tenant=a"')
    expect(a).not.toContain("0122222222")

    const b = await ecran("b")
    expect(b).toContain('href="tel:0122222222"')
    expect(b).toContain('href="/?tenant=b"')
    expect(b).not.toContain("0611111111")
  })

  it("sans téléphone ni tenant : aucun lien d'appel", async () => {
    const html = await ecran(null)
    expect(html).not.toContain("tel:")
    expect(html).toContain('href="/"')
  })
})

describe("L70 C2 — squelette de la réservation", () => {
  const html = renderToStaticMarkup(createElement(Loading))

  it("annoncé en français, sans nom de marque", () => {
    expect(html).toContain("Chargement en cours")
    expect(html).not.toContain("DetailFlow")
  })

  it("masque le chrome du site seulement avec embed=1", () => {
    const script = /<script>(.*?)<\/script>/.exec(html)![1]
    const classes = (search: string) => {
      const added: string[] = []
      new Function("location", "document", script)({ search }, { documentElement: { classList: { add: (c: string) => added.push(c) } } })
      return added
    }
    expect(classes("?tenant=a&embed=1")).toEqual(["df-embed"])
    expect(classes("?embed=1&view=both")).toEqual(["df-embed"])
    expect(classes("?tenant=a")).toEqual([])
    expect(classes("?embed=10")).toEqual([])
  })
})
