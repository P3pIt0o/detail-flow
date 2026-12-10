import { describe, expect, it } from "vitest"
import {
  DEFAULT_FLOW_SETTINGS,
  FOLLOW_UP_DAYS,
  STREAK_OUTCOMES,
  answerAllYes,
  answerQuestion,
  askedQuestions,
  flowInviteVisible,
  localClock,
  normalizeFlowSettings,
  ownerMobile,
  requestFollowUp,
  runFlowCallPass,
  setQuestionRetired,
  type FlowAnswerDeps,
  type FlowPassDeps,
  type FlowSettings,
  type FlowVisit,
  type SendResult,
} from "@/lib/flow/calls"
import { getVoiceProvider, type VoiceCallResult, type VoiceProvider } from "@/lib/flow/voice"
import { flowInviteTexts, getFlowPack } from "@/lib/flow/pack"

/**
 * L128 — Flow fait le point. Monde simulé : base, SMS, e-mails et fournisseur
 * vocal sont des faux. Aucun appel réel.
 */
const A = 1
const B = 2
// Lundi 30 novembre 2026, 18 h 30 à Paris (UTC+1).
const MONDAY_1830 = new Date("2026-11-30T17:30:00.000Z")
const SUNDAY_1830 = new Date("2026-11-29T17:30:00.000Z")

type Row = { id: number; companyId: number; bookingId: number; question: string; answer: string; auto: boolean; outcome?: string; followUpAt?: Date | null; sent?: boolean }

function world(opts: { voice?: VoiceCallResult[]; credits?: number; smsAllowed?: boolean; settings?: Partial<FlowSettings>; phone?: string | null } = {}) {
  const settings = new Map<number, FlowSettings>([
    [A, { ...normalizeFlowSettings(null), enabled: true, ...opts.settings }],
    [B, { ...normalizeFlowSettings(null), enabled: true }],
  ])
  const visits = new Map<number, FlowVisit & { companyId: number; date: string; completedAt: Date }>([
    [10, { id: 10, companyId: A, customerName: "Marie", customerEmail: "m@x.fr", customerPhone: "0611111111", label: "Lavage", completed: true, date: "2026-11-30", completedAt: new Date("2026-11-30T16:00:00Z") }],
    [11, { id: 11, companyId: A, customerName: "Paul", customerEmail: "p@x.fr", customerPhone: "0622222222", label: "Lavage", completed: true, date: "2026-11-30", completedAt: new Date("2026-11-30T17:00:00Z") }],
    [20, { id: 20, companyId: B, customerName: "Zoé", customerEmail: "z@x.fr", customerPhone: "0633333333", label: "Lavage", completed: true, date: "2026-11-30", completedAt: new Date("2026-11-30T16:00:00Z") }],
  ])
  const runs = new Map<string, { id: number; companyId: number; status?: string; retryAt?: Date | null; attempts: number; bookingIds: number[] }>()
  const journal: Row[] = []
  const sms: Array<{ companyId: number; to: string; message: string }> = []
  const reviews: number[] = []
  const offers: number[] = []
  const notes: Array<{ companyId: number; bookingId: number; note: string }> = []
  const optedOut = new Set<string>()
  const calls: Array<{ to: string; companyId: number }> = []
  const credits = new Map<number, number>([[A, opts.credits ?? 10], [B, 10]])
  const upcoming = new Set<string>()
  /** Issues forcées des prochaines demandes d'avis (sinon : envoi simulé). */
  const reviewOutcomes: SendResult[] = []
  let seq = 0
  const voiceQueue = [...(opts.voice ?? [])]
  const voice: VoiceProvider | null = opts.voice
    ? { call: async (req) => (calls.push({ to: req.to, companyId: req.companyId }), voiceQueue.shift() ?? { outcome: "no_answer" }) }
    : null

  const send = (list: number[], companyId: number, bookingId: number): SendResult => {
    const v = visits.get(bookingId)
    if (!v || v.companyId !== companyId) return "failed"
    if (optedOut.has(`${companyId}:${v.customerEmail}`)) return "opted_out"
    if (list.includes(bookingId)) return "already"
    list.push(bookingId)
    return "sent"
  }

  const answers: FlowAnswerDeps = {
    visit: async (companyId, id) => {
      const v = visits.get(id)
      return v && v.companyId === companyId ? v : null
    },
    settings: async (companyId) => structuredClone(settings.get(companyId) ?? DEFAULT_FLOW_SETTINGS),
    saveSettings: async (companyId, s) => void settings.set(companyId, s),
    claimAnswer: async (companyId, bookingId, question, answer, o) => {
      if (journal.some((r) => r.companyId === companyId && r.bookingId === bookingId && r.question === question)) return null
      journal.push({ id: ++seq, companyId, bookingId, question, answer, auto: o.auto === true, followUpAt: o.followUpAt ?? null })
      return seq
    },
    setOutcome: async (companyId, id, outcome) => {
      const r = journal.find((x) => x.id === id && x.companyId === companyId)
      if (r) r.outcome = outcome
    },
    releaseAnswer: async (companyId, id) => {
      const i = journal.findIndex((x) => x.id === id && x.companyId === companyId)
      if (i >= 0) journal.splice(i, 1)
    },
    recentManual: async (companyId, q) =>
      journal
        .filter((r) => r.companyId === companyId && r.question === q && !r.auto && STREAK_OUTCOMES.includes(r.outcome ?? ""))
        .reverse()
        .slice(0, 3)
        .map((r) => r.answer),
    answered: async (companyId, ids) => journal.filter((r) => r.companyId === companyId && ids.includes(r.bookingId)),
    addNote: async (companyId, v, note) => void notes.push({ companyId, bookingId: v.id, note }),
    requestReview: async (companyId, id) => reviewOutcomes.shift() ?? send(reviews, companyId, id),
    offerNextBooking: async (companyId, id) => send(offers, companyId, id),
    hasUpcoming: async (companyId, v) => upcoming.has(`${companyId}:${v.customerEmail}`),
  }

  const tenant = (companyId: number) => ({
    companyId,
    timezone: "Europe/Paris",
    phone: companyId === A ? (opts.phone === undefined ? "06 12 34 56 78" : opts.phone) : "0798765432",
    checkinUrl: `https://www.exemple.fr/admin/flow?tenant=t${companyId}`,
    settings: settings.get(companyId)!,
  })

  const deps: FlowPassDeps = {
    voice,
    answers,
    enabledTenants: async () => [A, B].filter((id) => settings.get(id)?.enabled).map(tenant),
    completedVisits: async (companyId, date) =>
      [...visits.values()].filter((v) => v.companyId === companyId && v.date === date).map((v) => ({ id: v.id, completedAt: v.completedAt })),
    claimRun: async (companyId, key, bookingIds) => {
      const k = `${companyId}:${key}`
      if (runs.has(k)) return null
      runs.set(k, { id: ++seq, companyId, attempts: 1, bookingIds })
      return seq
    },
    finishRun: async (companyId, runId, status, retryAt) => {
      const r = [...runs.values()].find((x) => x.id === runId && x.companyId === companyId)
      if (r) Object.assign(r, { status, retryAt })
    },
    dueRetries: async (now) =>
      [...runs.values()]
        .filter((r) => r.retryAt && r.retryAt <= now && r.attempts === 1)
        .map((r) => ({ runId: r.id, bookingIds: r.bookingIds, tenant: tenant(r.companyId) })),
    claimRetry: async (companyId, runId) => {
      const r = [...runs.values()].find((x) => x.id === runId && x.companyId === companyId && x.attempts === 1)
      if (!r) return false
      r.attempts = 2
      r.retryAt = null
      return true
    },
    dueFollowUps: async (now) =>
      journal
        .filter((r) => r.followUpAt && r.followUpAt <= now && !r.sent && settings.get(r.companyId)?.enabled)
        .map((r) => ({ id: r.id, companyId: r.companyId, phone: tenant(r.companyId).phone, customerName: visits.get(r.bookingId)!.customerName, url: null, outcome: r.outcome ?? null })),
    claimFollowUp: async (companyId, id) => {
      const r = journal.find((x) => x.id === id && x.companyId === companyId && !x.sent)
      if (!r) return false
      r.sent = true
      return true
    },
    releaseFollowUp: async (companyId, id, outcome) => {
      const r = journal.find((x) => x.id === id && x.companyId === companyId)
      if (!r) return
      r.outcome = outcome
      if (outcome !== "abandoned") r.sent = false
    },
    sendOwnerSms: async (companyId, to, message) => {
      if (opts.smsAllowed === false || (credits.get(companyId) ?? 0) <= 0) return false
      sms.push({ companyId, to, message })
      credits.set(companyId, (credits.get(companyId) ?? 0) - 1)
      return true
    },
  }
  return { deps, answers, settings, runs, journal, sms, reviews, offers, notes, optedOut, calls, credits, upcoming, visits, reviewOutcomes }
}

const smsOf = (w: ReturnType<typeof world>, companyId: number) => w.sms.filter((s) => s.companyId === companyId)

describe("L128 — réglages", () => {
  it("désactivé par défaut, 18 h 30, mode groupé, aucune question retirée", () => {
    expect(normalizeFlowSettings(null)).toEqual({ enabled: false, mode: "daily", callTime: "18:30", inviteAnswered: false, retired: [], autoAnswers: {} })
  })
  it("valeurs inconnues ramenées aux valeurs sûres", () => {
    const s = normalizeFlowSettings({ enabled: "true", mode: "souvent", callTime: "25:00", retired: ["review", "x"], autoAnswers: { review: "peut-être", next_booking: "yes" } })
    expect(s).toMatchObject({ enabled: false, mode: "daily", callTime: "18:30", retired: ["review"], autoAnswers: { next_booking: "yes" } })
  })
  it("Flow désactivé : aucun passage", async () => {
    const w = world({ settings: { enabled: false } })
    await runFlowCallPass(MONDAY_1830, w.deps)
    expect(smsOf(w, A)).toHaveLength(0)
    expect([...w.runs.keys()].some((k) => k.startsWith(`${A}:`))).toBe(false)
  })
  it("le fournisseur vocal n'est jamais choisi sans adaptateur (vide ou inconnu)", () => {
    expect(getVoiceProvider("")).toBeNull()
    expect(getVoiceProvider(undefined)).toBeNull()
    expect(getVoiceProvider("twilio")).toBeNull()
    expect(getVoiceProvider("__proto__")).toBeNull()
  })
})

describe("L128 — heure, jour et fuseau", () => {
  it("heure locale du tenant", () => {
    expect(localClock(MONDAY_1830, "Europe/Paris")).toEqual({ date: "2026-11-30", minutes: 18 * 60 + 30, sunday: false })
    expect(localClock(MONDAY_1830, "America/Martinique").minutes).toBe(13 * 60 + 30)
    expect(localClock(SUNDAY_1830, "Europe/Paris").sunday).toBe(true)
    expect(localClock(MONDAY_1830, "Pas/UnFuseau").minutes).toBe(18 * 60 + 30)
  })
  it("rien avant l'heure réglée ni plus d'une heure après", async () => {
    for (const at of ["2026-11-30T17:29:00Z", "2026-11-30T18:30:00Z"]) {
      const w = world()
      await runFlowCallPass(new Date(at), w.deps)
      expect(smsOf(w, A)).toHaveLength(0)
    }
  })
  it("heure réglable : 20:00 respecté", async () => {
    const w = world({ settings: { callTime: "20:00" } })
    await runFlowCallPass(MONDAY_1830, w.deps)
    expect(smsOf(w, A)).toHaveLength(0)
    await runFlowCallPass(new Date("2026-11-30T19:00:00Z"), w.deps)
    expect(smsOf(w, A)).toHaveLength(1)
  })
  it("rien le dimanche", async () => {
    const w = world()
    for (const v of w.visits.values()) v.date = "2026-11-29"
    await runFlowCallPass(SUNDAY_1830, w.deps)
    expect(w.sms).toHaveLength(0)
    expect(w.runs.size).toBe(0)
  })
  it("rien sans prestation terminée", async () => {
    const w = world()
    for (const v of w.visits.values()) v.date = "2026-11-27"
    await runFlowCallPass(MONDAY_1830, w.deps)
    expect(w.sms).toHaveLength(0)
    expect(w.runs.size).toBe(0)
  })
})

describe("L128 — un seul passage par jour", () => {
  it("mode groupé : un SMS regroupant les prestations du jour, même après plusieurs passes", async () => {
    const w = world()
    await runFlowCallPass(MONDAY_1830, w.deps)
    await runFlowCallPass(new Date(MONDAY_1830.getTime() + 30 * 60000), w.deps)
    expect(smsOf(w, A)).toHaveLength(1)
    expect(smsOf(w, A)[0].message).toContain("2 prestations terminées")
    expect(smsOf(w, A)[0].message).toContain("/admin/flow")
  })
  it("deux passes concurrentes : un seul envoi", async () => {
    const w = world()
    await Promise.all([runFlowCallPass(MONDAY_1830, w.deps), runFlowCallPass(MONDAY_1830, w.deps)])
    expect(smsOf(w, A)).toHaveLength(1)
  })
  it("mode « après chaque prestation » : un passage par prestation terminée récemment", async () => {
    const w = world({ settings: { mode: "each" } })
    const now = new Date("2026-11-30T17:10:00Z")
    await runFlowCallPass(now, w.deps)
    await runFlowCallPass(now, w.deps)
    // 10 terminée à 16:00 (< 2 h) et 11 à 17:00 : deux passages, pas plus.
    expect(smsOf(w, A)).toHaveLength(2)
    expect([...w.runs.keys()].filter((k) => k.startsWith(`${A}:`)).sort()).toEqual([`${A}:visit:10`, `${A}:visit:11`])
  })
})

describe("L128 — appel, pas le temps, SMS et rappel", () => {
  it("sans fournisseur : un seul SMS, aucun rappel", async () => {
    const w = world()
    await runFlowCallPass(MONDAY_1830, w.deps)
    await runFlowCallPass(new Date(MONDAY_1830.getTime() + 2 * 3600000), w.deps)
    expect(smsOf(w, A)).toHaveLength(1)
    expect([...w.runs.values()].find((r) => r.companyId === A)?.retryAt).toBeNull()
  })
  it("« pas le temps » : SMS avec lien, puis un seul rappel 1 h plus tard", async () => {
    const w = world({ voice: [{ outcome: "declined" }, { outcome: "no_answer" }, { outcome: "no_answer" }] })
    await runFlowCallPass(MONDAY_1830, w.deps)
    expect(w.calls.filter((c) => c.companyId === A)).toHaveLength(1)
    expect(smsOf(w, A)).toHaveLength(1)
    await runFlowCallPass(new Date(MONDAY_1830.getTime() + 30 * 60000), w.deps)
    expect(w.calls.filter((c) => c.companyId === A)).toHaveLength(1)
    await runFlowCallPass(new Date(MONDAY_1830.getTime() + 60 * 60000), w.deps)
    await runFlowCallPass(new Date(MONDAY_1830.getTime() + 120 * 60000), w.deps)
    expect(w.calls.filter((c) => c.companyId === A)).toHaveLength(2)
    expect(smsOf(w, A)).toHaveLength(1)
  })
  it("rappel inutile si tout a été répondu à l'écran entre-temps", async () => {
    const w = world({ voice: [{ outcome: "no_answer" }] })
    await runFlowCallPass(MONDAY_1830, w.deps)
    for (const id of [10, 11]) {
      await answerQuestion(w.answers, A, { bookingId: id, question: "feeling", answer: "skip" })
      await answerAllYes(w.answers, A, id)
    }
    await runFlowCallPass(new Date(MONDAY_1830.getTime() + 60 * 60000), w.deps)
    expect(w.calls.filter((c) => c.companyId === A)).toHaveLength(1)
  })
  it("appel abouti : réponses appliquées, résumé par SMS", async () => {
    const w = world({
      voice: [{ outcome: "answered", answers: [
        { bookingId: 10, question: "feeling", answer: "note", note: "rayure portière arrière" },
        { bookingId: 10, question: "review", answer: "yes" },
        { bookingId: 10, question: "next_booking", answer: "no" },
      ] }],
    })
    await runFlowCallPass(MONDAY_1830, w.deps)
    expect(w.notes).toEqual([{ companyId: A, bookingId: 10, note: "rayure portière arrière" }])
    expect(w.reviews).toEqual([10])
    expect(w.offers).toEqual([])
    expect(smsOf(w, A)).toHaveLength(1)
    expect(smsOf(w, A)[0].message).toContain("Demande d'avis envoyée")
  })
  it("fournisseur en erreur : traité comme « pas de réponse »", async () => {
    const w = world({ voice: [] })
    w.deps.voice = { call: async () => { throw new Error("panne") } }
    await runFlowCallPass(MONDAY_1830, w.deps)
    expect(smsOf(w, A)).toHaveLength(1)
  })
  it("solde nul ou droit SMS absent : rien n'est envoyé", async () => {
    for (const o of [{ credits: 0 }, { smsAllowed: false }]) {
      const w = world(o)
      await runFlowCallPass(MONDAY_1830, w.deps)
      expect(smsOf(w, A)).toHaveLength(0)
      expect([...w.runs.values()].find((r) => r.companyId === A)?.status).toBe("not_sent")
    }
  })
  it("numéro appelé = mobile du tenant ; absent ou fixe : rien n'est envoyé", async () => {
    const w = world({ voice: [{ outcome: "no_answer" }] })
    await runFlowCallPass(MONDAY_1830, w.deps)
    expect(w.calls.find((c) => c.companyId === A)?.to).toBe("33612345678")
    expect(smsOf(w, A)[0].to).toBe("33612345678")
    for (const phone of [null, "01 23 45 67 89"]) {
      const x = world({ phone })
      await runFlowCallPass(MONDAY_1830, x.deps)
      expect(smsOf(x, A)).toHaveLength(0)
      expect([...x.runs.values()].find((r) => r.companyId === A)?.status).toBe("no_phone")
    }
  })
  it("format du mobile", () => {
    expect(ownerMobile("+33 7 12 34 56 78")).toBe("33712345678")
    expect(ownerMobile("0033612345678")).toBe("33612345678")
    expect(ownerMobile("0123456789")).toBeNull()
    expect(ownerMobile("")).toBeNull()
  })
})

describe("L128 — réponses", () => {
  it("oui à l'avis : demande envoyée ; non : rien", async () => {
    const w = world()
    expect(await answerQuestion(w.answers, A, { bookingId: 10, question: "review", answer: "yes" })).toMatchObject({ ok: true, message: "Demande d'avis envoyée" })
    expect(await answerQuestion(w.answers, A, { bookingId: 11, question: "review", answer: "no" })).toMatchObject({ ok: true })
    expect(w.reviews).toEqual([10])
  })
  it("oui au prochain rendez-vous : proposition envoyée", async () => {
    const w = world()
    await answerQuestion(w.answers, A, { bookingId: 10, question: "next_booking", answer: "yes" })
    expect(w.offers).toEqual([10])
  })
  it("note libre : ajoutée ; passer : rien", async () => {
    const w = world()
    await answerQuestion(w.answers, A, { bookingId: 10, question: "feeling", answer: "note", note: "  rayure  " })
    await answerQuestion(w.answers, A, { bookingId: 11, question: "feeling", answer: "skip" })
    expect(w.notes).toEqual([{ companyId: A, bookingId: 10, note: "rayure" }])
  })
  it("réponse rejouée : aucun second envoi", async () => {
    const w = world()
    await answerQuestion(w.answers, A, { bookingId: 10, question: "review", answer: "yes" })
    const again = await answerQuestion(w.answers, A, { bookingId: 10, question: "review", answer: "yes" })
    expect(again).toMatchObject({ ok: true, replay: true })
    await answerAllYes(w.answers, A, 10)
    expect(w.reviews).toEqual([10])
  })
  it("client désinscrit : aucun e-mail, l'écran le dit", async () => {
    const w = world()
    w.optedOut.add(`${A}:m@x.fr`)
    const r = await answerQuestion(w.answers, A, { bookingId: 10, question: "review", answer: "yes" })
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("désinscrit") })
    expect(w.reviews).toEqual([])
  })
  it("envoi en échec ou indisponible : la question reste posée et un nouveau « oui » réessaie", async () => {
    const w = world()
    w.reviewOutcomes.push("failed", "unavailable")
    expect(await answerQuestion(w.answers, A, { bookingId: 10, question: "review", answer: "yes" })).toMatchObject({ ok: true, message: expect.stringContaining("réessayez") })
    expect(w.journal.filter((r) => r.bookingId === 10)).toEqual([])
    expect(await answerQuestion(w.answers, A, { bookingId: 10, question: "review", answer: "yes" })).toMatchObject({ ok: true, message: expect.stringContaining("impossible") })
    expect(await answerQuestion(w.answers, A, { bookingId: 10, question: "review", answer: "yes" })).toMatchObject({ ok: true, message: "Demande d'avis envoyée" })
    expect(w.reviews).toEqual([10])
  })
  it("réponse invalide refusée", async () => {
    const w = world()
    expect((await answerQuestion(w.answers, A, { bookingId: 10, question: "review", answer: "note" })).ok).toBe(false)
    expect((await answerQuestion(w.answers, A, { bookingId: 10, question: "photos" as never, answer: "yes" })).ok).toBe(false)
  })
  it("« oui à tout » : avis + prochain rendez-vous", async () => {
    const w = world()
    const r = await answerAllYes(w.answers, A, 10)
    expect(r).toHaveLength(2)
    expect(w.reviews).toEqual([10])
    expect(w.offers).toEqual([10])
  })
})

describe("L128 — Flow apprend", () => {
  const ids = [10, 11, 12]
  function withThree() {
    const w = world()
    w.visits.set(12, { ...w.visits.get(10)!, id: 12, customerEmail: "c@x.fr" })
    return w
  }
  it("3 « oui » de suite : annoncé une fois, puis fait directement sans demander", async () => {
    const w = withThree()
    const res = []
    for (const id of ids) res.push(await answerQuestion(w.answers, A, { bookingId: id, question: "review", answer: "yes" }))
    expect(res.filter((r) => r.ok && r.announce)).toHaveLength(1)
    expect(res[2]).toMatchObject({ announce: expect.stringContaining("3 fois") })
    const s = w.settings.get(A)!
    expect(s.autoAnswers.review).toBe("yes")
    expect(askedQuestions(s)).not.toContain("review")

    // Prestation suivante : la demande part au passage du cron, sans question.
    w.reviews.length = 0
    w.visits.set(13, { ...w.visits.get(10)!, id: 13, customerEmail: "d@x.fr" })
    for (const id of [10, 11, 12]) w.visits.get(id)!.date = "2026-11-28"
    await runFlowCallPass(MONDAY_1830, w.deps)
    expect(w.reviews).toEqual([13])
    expect(w.journal.find((r) => r.bookingId === 13 && r.question === "review")).toMatchObject({ auto: true, outcome: "auto:sent" })
  })
  it("3 « non » de suite : plus posée, rien envoyé", async () => {
    const w = withThree()
    for (const id of ids) await answerQuestion(w.answers, A, { bookingId: id, question: "next_booking", answer: "no" })
    expect(askedQuestions(w.settings.get(A)!)).not.toContain("next_booking")
    expect(w.offers).toEqual([])
  })
  it("3 « oui » dont les envois n'aboutissent pas : rien d'automatique", async () => {
    for (const outcome of ["unavailable", "not_allowed", "no_email"] as const) {
      const w = withThree()
      w.reviewOutcomes.push(outcome, outcome, outcome)
      for (const id of ids) await answerQuestion(w.answers, A, { bookingId: id, question: "review", answer: "yes" })
      expect(w.settings.get(A)!.autoAnswers.review, outcome).toBeUndefined()
    }
  })
  it("réponses alternées : rien d'automatique", async () => {
    const w = withThree()
    for (const [i, id] of ids.entries()) await answerQuestion(w.answers, A, { bookingId: id, question: "review", answer: i === 1 ? "no" : "yes" })
    expect(w.settings.get(A)!.autoAnswers.review).toBeUndefined()
  })
  it("question retirée : plus posée ; reposée : de nouveau posée", async () => {
    const w = world()
    await setQuestionRetired(w.answers, A, "feeling", true)
    expect(askedQuestions(w.settings.get(A)!)).toEqual(["review", "next_booking"])
    await setQuestionRetired(w.answers, A, "feeling", false)
    expect(askedQuestions(w.settings.get(A)!)).toContain("feeling")
  })
  it("toutes les questions retirées : aucun SMS", async () => {
    const w = world({ settings: { retired: ["feeling", "review", "next_booking"] } })
    await runFlowCallPass(MONDAY_1830, w.deps)
    expect(smsOf(w, A)).toHaveLength(0)
  })
})

describe("L128 — relance dans 90 jours", () => {
  it("programmée une fois, SMS au propriétaire à l'échéance", async () => {
    const w = world()
    const now = new Date("2026-11-30T10:00:00Z")
    expect(await requestFollowUp(w.answers, A, 10, now)).toMatchObject({ ok: true, replay: false })
    expect(await requestFollowUp(w.answers, A, 10, now)).toMatchObject({ ok: true, replay: true })
    await runFlowCallPass(new Date(now.getTime() + 89 * 86400000), w.deps)
    expect(smsOf(w, A)).toHaveLength(0)
    const due = new Date(now.getTime() + 90 * 86400000)
    await Promise.all([runFlowCallPass(due, w.deps), runFlowCallPass(due, w.deps)])
    expect(smsOf(w, A)).toHaveLength(1)
    expect(smsOf(w, A)[0].message).toContain("Marie")
  })
  it("SMS non parti à l'échéance (solde nul) : réessayé, part dès que le solde revient", async () => {
    const w = world({ credits: 0 })
    const now = new Date("2026-11-30T10:00:00Z")
    await requestFollowUp(w.answers, A, 10, now)
    const due = new Date(now.getTime() + 90 * 86400000)
    await runFlowCallPass(due, w.deps)
    await runFlowCallPass(new Date(due.getTime() + 30 * 60000), w.deps)
    expect(smsOf(w, A)).toHaveLength(0)
    expect(w.journal.find((r) => r.question === "follow_up")?.outcome).toBe("failed:2")
    w.credits.set(A, 3)
    await runFlowCallPass(new Date(due.getTime() + 60 * 60000), w.deps)
    await runFlowCallPass(new Date(due.getTime() + 90 * 60000), w.deps)
    expect(smsOf(w, A)).toHaveLength(1)
  })
  it("solde nul : 3 essais maximum, puis abandon noté au journal", async () => {
    const w = world({ credits: 0 })
    const now = new Date("2026-11-30T10:00:00Z")
    await requestFollowUp(w.answers, A, 10, now)
    const due = new Date(now.getTime() + 90 * 86400000)
    for (let i = 0; i < 3; i++) await runFlowCallPass(new Date(due.getTime() + i * 30 * 60000), w.deps)
    expect(w.journal.find((r) => r.question === "follow_up")?.outcome).toBe("abandoned")
    w.credits.set(A, 3)
    await runFlowCallPass(new Date(due.getTime() + 120 * 60000), w.deps)
    expect(smsOf(w, A)).toHaveLength(0)
  })
  it("Flow désactivé : aucun SMS de relance", async () => {
    const w = world()
    const now = new Date("2026-11-30T10:00:00Z")
    await requestFollowUp(w.answers, A, 10, now)
    const s = await w.answers.settings(A)
    await w.answers.saveSettings(A, { ...s, enabled: false })
    await runFlowCallPass(new Date(now.getTime() + 90 * 86400000), w.deps)
    expect(smsOf(w, A)).toHaveLength(0)
  })
  it("texte de confirmation : délai tiré de FOLLOW_UP_DAYS", async () => {
    const w = world()
    const res = await requestFollowUp(w.answers, A, 10, new Date("2026-11-30T10:00:00Z"))
    expect(res).toMatchObject({ ok: true, message: expect.stringContaining(`${FOLLOW_UP_DAYS} jours`) })
  })
  it("refusée si le client a déjà un rendez-vous à venir", async () => {
    const w = world()
    w.upcoming.add(`${A}:m@x.fr`)
    expect(await requestFollowUp(w.answers, A, 10, new Date())).toMatchObject({ ok: false })
  })
})

describe("L128 — isolation des tenants", () => {
  it("le tenant B ne répond pas, ne retire rien et ne déclenche rien chez A", async () => {
    const w = world()
    expect(await answerQuestion(w.answers, B, { bookingId: 10, question: "review", answer: "yes" })).toMatchObject({ ok: false })
    expect(await answerAllYes(w.answers, B, 10)).toEqual(expect.arrayContaining([expect.objectContaining({ ok: false })]))
    expect(await requestFollowUp(w.answers, B, 10, new Date())).toMatchObject({ ok: false })
    await setQuestionRetired(w.answers, B, "review", true)
    expect(w.settings.get(A)!.retired).toEqual([])
    expect(w.reviews).toEqual([])
    expect(w.journal.filter((r) => r.bookingId === 10)).toEqual([])
  })
  it("le passage de A ne concerne que les prestations et le numéro de A", async () => {
    const w = world()
    await runFlowCallPass(MONDAY_1830, w.deps)
    expect(smsOf(w, A).map((s) => s.to)).toEqual(["33612345678"])
    expect(smsOf(w, B).map((s) => s.to)).toEqual(["33798765432"])
    expect(smsOf(w, B)[0].message).toContain("1 prestation terminée")
    expect([...w.runs.values()].find((r) => r.companyId === A)?.bookingIds).toEqual([10, 11])
  })
})

describe("L128 — pack métier", () => {
  it("textes lus dans le pack, aucun mot du métier ni de marque dans la logique", async () => {
    const { readFileSync } = await import("node:fs")
    for (const f of ["lib/flow/calls.ts", "lib/flow/voice.ts", "components/flow/checkin.tsx", "components/flow/call-settings.tsx", "components/flow/invite-card.tsx"]) {
      const src = readFileSync(f, "utf8")
      expect(src, f).not.toMatch(/voiture|véhicule|detailing|jante|DetailFlow|toilett/i)
    }
    expect(getFlowPack().calls.questions.review).toContain("avis")
    // Encart identique à l'aperçu validé.
    expect(flowInviteTexts(true, "18:30")).toEqual({
      title: "Voulez-vous que Flow vous appelle après vos prestations pour faire le point ?",
      body: "Une minute, en fin de journée à 18 h 30. Sans service d'appel actif, vous recevez un SMS.",
    })
  })

  it("encart sans service d'appel : aucune promesse d'appel (texte de l'aperçu validé)", () => {
    const t = flowInviteTexts(false, "18:30")
    expect(t).toEqual({
      title: "Voulez-vous que Flow vous envoie un SMS après vos prestations pour faire le point ?",
      body: "En fin de journée à 18 h 30, avec un lien pour répondre en quelques touches.",
    })
    expect(`${t.title} ${t.body}`).not.toMatch(/appel/i)
  })

  it("encart proposé seulement si Flow peut joindre le propriétaire (mobile + SMS prêts, ou voix)", async () => {
    const base = { enabled: false, inviteAnswered: false, phone: "06 12 34 56 78", voice: false }
    const ready = async () => true
    const notReady = async () => false
    expect(await flowInviteVisible({ ...base, smsReady: ready })).toBe(true)
    expect(await flowInviteVisible({ ...base, smsReady: notReady })).toBe(false) // pas de droit sms ou solde nul
    expect(await flowInviteVisible({ ...base, phone: null, smsReady: ready })).toBe(false)
    expect(await flowInviteVisible({ ...base, phone: "01 23 45 67 89", smsReady: ready })).toBe(false) // fixe : pas de SMS
    expect(await flowInviteVisible({ ...base, voice: true, smsReady: notReady })).toBe(true)
    expect(await flowInviteVisible({ ...base, inviteAnswered: true, smsReady: ready })).toBe(false)
    expect(await flowInviteVisible({ ...base, enabled: true, smsReady: ready })).toBe(false)
    let asked = 0
    await flowInviteVisible({ ...base, inviteAnswered: true, smsReady: async () => (asked++, true) })
    expect(asked).toBe(0) // aucune lecture de solde inutile
  })

  it("accueil : la variante est choisie côté serveur selon le fournisseur vocal", async () => {
    const { readFileSync } = await import("node:fs")
    const page = readFileSync("app/admin/(dashboard)/page.tsx", "utf8")
    expect(page).toMatch(/const voice = getVoiceProvider\(\) != null/)
    expect(page).toContain("invite: await flowInviteVisible(")
    expect(readFileSync("components/flow/invite-card.tsx", "utf8")).toContain("flowInviteTexts(voice, callTime)")
    expect(getVoiceProvider(undefined)).toBeNull()
  })
})
