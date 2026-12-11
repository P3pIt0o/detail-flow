import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, it, expect } from "vitest"
import { buildDraftKey, serializeDraft } from "@/lib/booking/draft"
import { clearPaidTunnelDraft, tunnelDraftScope } from "@/lib/booking-link/tunnel"

/** L108 — paiement confirmé : le brouillon de CETTE réservation est effacé (pas de doublon). */

const keyOf = (slug: string) => buildDraftKey(tunnelDraftScope(slug))

const draft = (reference: string | null) =>
  serializeDraft({
    step: 3,
    vehicles: [],
    date: "2026-12-10",
    startTime: "10:00",
    contact: { name: "Client", email: "client@example.com", phone: "", address: "", notes: "" },
    promoInput: "",
    pendingPayment: reference ? { reference, payPath: "/r/alpha/paiement/1" } : null,
  })

function storage(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries))
  return {
    getItem: (k: string) => map.get(k) ?? null,
    removeItem: (k: string) => void map.delete(k),
  }
}

describe("L108 brouillon après paiement", () => {
  it("même référence : effacé en session et sur 24 h", () => {
    const session = storage({ [keyOf("alpha")]: draft("REF-1") })
    const local = storage({ [keyOf("alpha")]: draft("REF-1") })
    clearPaidTunnelDraft([() => session, () => local], "alpha", "REF-1")
    expect(session.getItem(keyOf("alpha"))).toBeNull()
    expect(local.getItem(keyOf("alpha"))).toBeNull()
  })

  it("autre référence ou aucun paiement en attente : gardé", () => {
    const session = storage({ [keyOf("alpha")]: draft("REF-2") })
    const local = storage({ [keyOf("alpha")]: draft(null) })
    clearPaidTunnelDraft([() => session, () => local], "alpha", "REF-1")
    expect(session.getItem(keyOf("alpha"))).not.toBeNull()
    expect(local.getItem(keyOf("alpha"))).not.toBeNull()
  })

  it("le brouillon d'un autre slug reste intact", () => {
    const session = storage({ [keyOf("alpha")]: draft("REF-1"), [keyOf("bravo")]: draft("REF-1") })
    clearPaidTunnelDraft([() => session], "alpha", "REF-1")
    expect(session.getItem(keyOf("bravo"))).not.toBeNull()
  })

  it("stockage indisponible : aucune erreur, l'autre est quand même nettoyé", () => {
    const local = storage({ [keyOf("alpha")]: draft("REF-1") })
    const blocked = () => {
      throw new Error("SecurityError")
    }
    expect(() => clearPaidTunnelDraft([blocked, () => local], "alpha", "REF-1")).not.toThrow()
    expect(local.getItem(keyOf("alpha"))).toBeNull()
  })

  it("la page de retour efface aussi quand le webhook est en retard (pas de reprise, pas de doublon)", () => {
    const src = readFileSync(join(process.cwd(), "app/r/[slug]/paiement/[bookingId]/retour/page.tsx"), "utf8")
    expect(src).toContain("<BookingLinkDraftClear slug={tenant.slug} reference={info.reference} />")
    expect(src).not.toContain("{paid && <BookingLinkDraftClear")
  })
})

describe("L108 relecture unique du paiement au retour", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

  it("paiement non confirmé : un seul router.refresh() différé (~5 s), sans boucle", () => {
    const comp = read("components/booking-link/booking-link-draft-clear.tsx")
    expect(comp).toContain("PAYMENT_RECHECK_DELAY_MS = 5000")
    expect(comp.match(/router\.refresh\(\)/g)).toHaveLength(1)
    expect(comp).toContain("window.setTimeout")
    expect(comp).not.toContain("setInterval")
    expect(read("app/r/[slug]/paiement/[bookingId]/retour/page.tsx")).toContain("{!paid && <BookingLinkPaymentRecheck />}")
  })
})
