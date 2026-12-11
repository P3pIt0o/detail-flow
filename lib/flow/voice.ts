/**
 * Fournisseur d'appel vocal de Flow, choisi par `FLOW_VOICE_PROVIDER`.
 * L128 ne branche AUCUN fournisseur réel : variable vide ou inconnue => `null`
 * => Flow envoie seulement un SMS. Un adaptateur (et son retour d'appel signé)
 * s'ajoute dans `PROVIDERS` par un lot suivant ; ses clés viendront avec lui.
 */
import type { FlowAnswerInput, FlowQuestion } from "./calls"

export type VoiceCallRequest = {
  /** Mobile du propriétaire du tenant, lu en base (format 33XXXXXXXXX). */
  to: string
  companyId: number
  bookingIds: number[]
  questions: FlowQuestion[]
}

export type VoiceCallResult =
  | { outcome: "answered"; answers: FlowAnswerInput[]; retire?: FlowQuestion[] }
  /** declined = « pas le temps » ; no_answer = pas décroché ; failed = erreur fournisseur. */
  | { outcome: "declined" | "no_answer" | "failed" }

export interface VoiceProvider {
  call(req: VoiceCallRequest): Promise<VoiceCallResult>
}

const PROVIDERS: Record<string, () => VoiceProvider> = {}

export function getVoiceProvider(name: string | undefined = process.env.FLOW_VOICE_PROVIDER): VoiceProvider | null {
  const key = (name ?? "").trim().toLowerCase()
  return Object.prototype.hasOwnProperty.call(PROVIDERS, key) ? PROVIDERS[key]() : null
}
