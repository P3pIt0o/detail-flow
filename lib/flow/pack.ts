/**
 * Pack métier de Flow : tous les textes propres au métier. Le reste de Flow ne
 * lit que `getFlowPack()`. Un autre métier ajoute `packs/<métier>/*` et change
 * `FLOW_PACK`.
 */
import { detailingCalls } from "./packs/detailing/calls"

type Q = "feeling" | "review" | "next_booking"
type SendKey = "sent" | "already" | "opted_out" | "not_allowed" | "unavailable" | "no_email" | "failed" | "none"

export type FlowCallsTexts = {
  invite: {
    title: string
    body: (time: string) => string
    /** Sans fournisseur vocal : jamais de promesse d'appel. */
    titleSms: string
    bodySms: (time: string) => string
    yes: string
    no: string
    settingsLink: string
  }
  questions: Record<Q, string>
  shortLabels: Record<Q, string>
  voiceIntro: (service: string, client: string) => string
  buttons: Record<"yes" | "no" | "retire" | "save" | "skip" | "allYes" | "notePlaceholder" | "photos" | "followUp", string>
  results: { feeling: Record<"noted" | "none", string>; review: Record<SendKey, string>; next_booking: Record<SendKey, string> }
  announce: Record<"yes" | "no", (label: string) => string>
  checkin: Record<
    | "title" | "empty" | "done" | "already" | "notFound" | "invalid" | "error" | "noPhone" | "smsOnly" | "noSms"
    | "followUpNotNeeded" | "followUpAlready",
    string
  > & { followUpSaved: (days: number) => string }
  settings: Record<
    | "title" | "enabled" | "daily" | "each" | "phoneNote" | "save" | "saved" | "retiredTitle" | "restore"
    | "autoYes" | "autoNo" | "invalidTime" | "migrationPending" | "eachUnavailable",
    string
  >
  sms: {
    checkin: (count: number, url: string | null) => string
    summary: (lines: string[]) => string
    followUp: (client: string, url: string | null) => string
  }
  email: { subject: (business: string) => string; heading: string; body: (client: string) => string; button: string }
}

export type FlowPack = { calls: FlowCallsTexts }

const PACKS = { detailing: { calls: detailingCalls } } satisfies Record<string, FlowPack>

export const FLOW_PACK: keyof typeof PACKS = "detailing"

export function getFlowPack(): FlowPack {
  return PACKS[FLOW_PACK]
}

/** Titre et texte de l'encart ; `voice` = fournisseur vocal configuré (lu côté serveur). */
export function flowInviteTexts(voice: boolean, time: string): { title: string; body: string } {
  const t = getFlowPack().calls.invite
  return voice ? { title: t.title, body: t.body(time) } : { title: t.titleSms, body: t.bodySms(time) }
}
