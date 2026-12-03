import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// Le blog est ouvert à tous les plans : le refus (site sans blog) ne doit plus évoquer la formule.
describe("L78 — message blog indisponible", () => {
  for (const f of ["app/api/blog-upload/route.ts", "app/admin/(dashboard)/blog/actions.ts"]) {
    it(f, () => {
      const src = readFileSync(f, "utf8")
      expect(src).toContain("Le blog n'est pas disponible sur votre site.")
      expect(src).not.toMatch(/non incluse|FEATURE_LOCKED_MESSAGE/)
    })
  }
})
