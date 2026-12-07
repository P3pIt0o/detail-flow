import { describe, expect, it } from "vitest"
import { addDaysYmd, NO_SIGNALS, selectTip, type CoachHistoryEntry } from "@/lib/coach/select"
import type { CoachTheme, CoachTip } from "@/lib/coach/types"

/** L110 — conseils urgents : ni répétition rapprochée, ni accaparement quand le pro vient peu souvent. */

const tip = (id: string, theme: CoachTheme, signal: CoachTip["signal"] = null): CoachTip => ({
  id,
  theme,
  signal,
  level: "tous",
  place: "tous",
  season: null,
  title: id,
  lines: ["a", "b", "c"],
  action: "/admin/factures",
  actionLabel: "Voir",
})

const TIPS = [tip("impaye-1", "argent", "impayes"), tip("impaye-2", "argent", "impayes"), tip("tech", "technique")]
const TODAY = "2026-12-03"
const h = (daysAgo: number, tipId: string, reason: CoachHistoryEntry["reason"]): CoachHistoryEntry => ({
  day: addDaysYmd(TODAY, -daysAgo),
  tipId,
  theme: TIPS.find((t) => t.id === tipId)!.theme,
  reason,
  feedback: null,
})
const reason = (history: CoachHistoryEntry[]) =>
  selectTip({
    tips: TIPS,
    today: TODAY,
    level: "debutant",
    disabledThemes: [],
    isEmployee: false,
    signals: { ...NO_SIGNALS, impayes: true },
    place: { mobile: true, workshop: false },
    history,
  })?.reason

describe("L110 — conseils urgents", () => {
  it("visites un jour sur deux : l'alternance suit le dernier conseil reçu, pas la veille", () => {
    expect(reason([h(2, "impaye-1", "impayes")])).toBe("rotation")
  })

  it("conseil urgent déjà vu : pas avant 30 jours, la rotation prend le relais", () => {
    const seen = (daysAgo: number) => [h(daysAgo + 1, "impaye-1", "impayes"), h(daysAgo, "impaye-2", "impayes"), h(1, "tech", "rotation")]
    expect(reason(seen(8))).toBe("rotation")
    expect(reason(seen(31))).toBe("impayes")
  })
})
