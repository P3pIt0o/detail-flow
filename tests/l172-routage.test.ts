import { afterEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { middleware } from "@/middleware"

/** L172 — /partenaire servi tel quel sur detailflow.fr, renvoyé vers DetailFlow depuis le site d'un pro. */
const call = (host: string, path: string) =>
  middleware(new NextRequest(`https://${host}${path}`, { headers: { host } }))

afterEach(() => vi.unstubAllEnvs())

describe("L172 — routage", () => {
  it("domaine racine : /partenaire non réécrit, /partenaires toujours réécrit vers la vitrine", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.test")
    expect(call("www.detailflow.test", "/partenaire").headers.get("x-middleware-rewrite")).toBeNull()
    expect(call("www.detailflow.test", "/partenaires").headers.get("x-middleware-rewrite")).toContain("/marketing/partenaires")
  })

  it("sous-domaine d'un pro : redirection vers DetailFlow", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.test")
    const res = call("atelier.detailflow.test", "/partenaire")
    expect(res.status).toBe(307)
    expect(res.headers.get("location")).toMatch(/^https:\/\/(www\.)?detailflow\.test\/partenaire$/)
  })

  it("?tenant= sur le domaine racine : la redirection retire le paramètre, sans boucle", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "detailflow.test")
    const location = call("www.detailflow.test", "/partenaire?tenant=atelier&onglet=resultats").headers.get("location")!
    expect(location).toContain("/partenaire?onglet=resultats")
    expect(location).not.toContain("tenant=")
  })
})
