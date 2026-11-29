/** L127 — textes d'état affichés au pro (génériques, aucun mot métier). Fichier PUR. */

export type PostStatus = "scheduled" | "publishing" | "published" | "failed" | "cancelled"

export const STATUS_LABELS: Record<PostStatus, string> = {
  scheduled: "Programmé",
  publishing: "En cours",
  published: "Publié",
  failed: "Échec",
  cancelled: "Annulé",
}

/** Quoi faire après un échec (code enregistré dans `lastErrorCode`). */
export function failureMessage(code: string | null | undefined): string {
  switch (code) {
    case "reconnect":
    case "not_connected":
      return "Instagram n'a pas accepté la publication. Reconnectez votre compte, puis réessayez."
    case "rejected":
      return "Instagram a refusé les photos. Choisissez d'autres photos, puis réessayez."
    case "check_instagram":
      return "La publication n'a pas pu être confirmée. Vérifiez sur Instagram : si elle n'y est pas, créez une nouvelle publication."
    default:
      return "Instagram ne répond pas pour le moment. Réessayez un peu plus tard."
  }
}

/** Issue inconnue (peut-être déjà en ligne) : jamais renvoyée, ni seule ni par « Réessayer » (anti-doublon). */
export const UNKNOWN_OUTCOME_CODE = "check_instagram"

/** Échec dû à la connexion : le suivi propose « Reconnecter » (le message le demande). */
export function needsReconnect(status: PostStatus, code: string | null | undefined): boolean {
  return status === "failed" && (code === "reconnect" || code === "not_connected")
}

/** « Réessayer » proposé seulement si l'échec est sûr (rien n'a été publié). */
export function canRetry(status: PostStatus, code: string | null | undefined): boolean {
  return status === "failed" && code !== UNKNOWN_OUTCOME_CODE
}

/** Messages du retour de connexion (?erreur=…). */
export const CONNECT_ERRORS: Record<string, string> = {
  denied: "Connexion annulée. Vous pouvez réessayer quand vous voulez.",
  state: "La connexion a expiré. Réessayez.",
  company: "Ouvrez Flow depuis l'espace de cette entreprise, puis reconnectez Instagram.",
  provider: "Instagram n'a pas répondu. Vérifiez que votre compte est professionnel, puis réessayez.",
  unavailable: "La publication Instagram arrive bientôt.",
  // L133 — connexion unifiée (fenêtre Facebook).
  no_account:
    "Aucun compte Instagram professionnel n'est relié. Dans la fenêtre Facebook, cochez votre compte Instagram, puis réessayez.",
  pick: "Le choix du compte a expiré. Reconnectez Instagram.",
}

/** Message d'un retour de connexion refusé (?erreur=…), ou null si code inconnu/absent. */
export function connectErrorMessage(code: string | null | undefined): string | null {
  return code && Object.prototype.hasOwnProperty.call(CONNECT_ERRORS, code) ? CONNECT_ERRORS[code] : null
}

/** L133 — écran « Quel compte relier ? » (plusieurs comptes reliés à la connexion Facebook). */
export const PICK_TITLE = "Quel compte Instagram relier ?"
export const PICK_TEXT = "Choisissez le compte où publier vos avant/après."

export const COMING_SOON = "La publication Instagram arrive bientôt."
export const PRO_ACCOUNT_HINT =
  "Il faut un compte professionnel. Dans Instagram : Réglages › Type de compte › Passer à un compte professionnel."
