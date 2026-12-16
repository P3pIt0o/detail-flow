import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

const root = join(__dirname, "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

const BUTTON_SIZES = ["default", "xs", "sm", "lg", "icon", "icon-xs", "icon-sm", "icon-lg"] as const

const button = (className?: string) => renderToStaticMarkup(createElement(Button, { className }))
const input = (className?: string) => renderToStaticMarkup(createElement(Input, { className }))

describe("L188 : cibles tactiles de 44 px", () => {
  it.each(BUTTON_SIZES)("Button taille %s a une hauteur minimale tactile", (size) => {
    const classes = buttonVariants({ size }).split(" ")
    expect(classes).toContain("pointer-coarse:min-h-11")
    expect(classes).toContain("pointer-coarse:min-w-11")
  })

  it("Button et Input ajoutent le minimum par défaut", () => {
    expect(button()).toContain("pointer-coarse:min-h-11")
    expect(input()).toContain("pointer-coarse:min-h-11")
  })

  it.each(["h-11", "h-12 w-full", "min-h-12"])("ne rabaisse pas un appelant en %s", (className) => {
    expect(button(className)).not.toContain("pointer-coarse:min-h-11")
    expect(input(className)).not.toContain("pointer-coarse:min-h-11")
  })

  it("garde le minimum si la hauteur redescend sur tablette (h-11 sm:h-9)", () => {
    expect(button("h-11 w-full sm:h-9")).toContain("pointer-coarse:min-h-11")
    expect(input("h-11 sm:h-9")).toContain("pointer-coarse:min-h-11")
  })

  it("n'agrandit pas un bouton superposé (croix de fermeture), qui masquerait le contenu", () => {
    expect(button("absolute top-2 right-2")).not.toContain("pointer-coarse:min-h-11")
  })
})

describe("L188 : textes corrigés", () => {
  it("la fiche client écrit « E-mail »", () => {
    expect(read("components/admin/client-form.tsx")).toContain(">E-mail</Label>")
  })

  it("« Nouveau RDV » n'écrit plus en vert ou ambre trop clair", () => {
    expect(read("components/admin/new-booking-form.tsx")).not.toMatch(/(?<!dark:)text-(emerald|amber)-600/)
  })
})

describe("L188 : rapport d'audit", () => {
  it("existe et annonce un audit statique", () => {
    const path = "docs/ux/audit-13-12.md"
    expect(existsSync(join(root, path))).toBe(true)
    expect(read(path)).toContain("audit statique, sans captures")
  })
})
