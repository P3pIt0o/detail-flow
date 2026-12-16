import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { buttonVariants } from "@/components/ui/button"

const root = join(__dirname, "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

const BUTTON_SIZES = ["default", "xs", "sm", "lg", "icon", "icon-xs", "icon-sm", "icon-lg"] as const

describe("L188 : cibles tactiles de 44 px", () => {
  it.each(BUTTON_SIZES)("Button taille %s a une hauteur minimale tactile", (size) => {
    const classes = buttonVariants({ size }).split(" ")
    expect(classes).toContain("pointer-coarse:min-h-11")
    expect(classes).toContain("pointer-coarse:min-w-11")
  })

  it("Input a une hauteur minimale tactile", () => {
    expect(read("components/ui/input.tsx")).toContain("pointer-coarse:min-h-11")
  })
})

describe("L188 : rapport d'audit", () => {
  it("existe et annonce un audit statique", () => {
    const path = "docs/ux/audit-13-12.md"
    expect(existsSync(join(root, path))).toBe(true)
    expect(read(path)).toContain("audit statique, sans captures")
  })
})
