/**
 * L123 — aides côté navigateur : installation de l'appli, service worker et
 * abonnement aux notifications. Les règles d'affichage sont des fonctions
 * pures (testées) ; le reste ne s'exécute que dans le navigateur.
 */

export const INSTALL_DISMISS_KEY = "df_pwa_hint_dismissed"
export const PUSH_PROMPT_DISMISS_KEY = "df_push_prompt_dismissed"
export const SW_URL = "/sw.js"
export const SW_SCOPE = "/admin"

export type InstallHintVariant = "invite" | "button"

/** Invitation sur « Aujourd'hui », bouton permanent dans « Plus », rien ailleurs. */
export function installHintVariant(pathname: string | null): InstallHintVariant | null {
  if (pathname === "/admin") return "invite"
  if (pathname === "/admin/plus") return "button"
  return null
}

export function shouldShowInstallHint(o: { variant: InstallHintVariant | null; standalone: boolean; dismissed: boolean }): boolean {
  if (!o.variant || o.standalone) return false
  return o.variant === "button" || !o.dismissed
}

/** Proposée seulement dans l'appli installée, sur « Aujourd'hui », jamais si déjà décidé. */
export function shouldOfferNotifications(o: {
  onToday: boolean
  standalone: boolean
  supported: boolean
  permission: string
  dismissed: boolean
  hasKey: boolean
  canSubscribe: boolean
}): boolean {
  return o.onToday && o.standalone && o.supported && o.hasKey && o.canSubscribe && o.permission === "default" && !o.dismissed
}

export type InstallPlatform = "native" | "ios" | "menu"

export function detectIos(userAgent: string): boolean {
  return /iphone|ipad|ipod/i.test(userAgent) && !/crios|fxios/i.test(userAgent)
}

export function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1"
  } catch {
    return false
  }
}

export function writeFlag(key: string): void {
  try {
    localStorage.setItem(key, "1")
  } catch {
    /* stockage indisponible : sans effet */
  }
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  )
}

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  )
}

export async function registerAdminServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null
  try {
    return await navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE })
  } catch {
    return null
  }
}

async function adminRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!isPushSupported()) return null
  return (await navigator.serviceWorker.getRegistration(SW_SCOPE)) ?? (await registerAdminServiceWorker())
}

export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")
  const raw = atob(padded)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await adminRegistration()
  return reg ? reg.pushManager.getSubscription() : null
}

/** Demande l'autorisation (geste de l'utilisateur) puis abonne cet appareil. */
export async function subscribeThisDevice(publicKey: string): Promise<PushSubscriptionJSON | null> {
  const reg = await adminRegistration()
  if (!reg) return null
  const permission = await Notification.requestPermission()
  if (permission !== "granted") return null
  const existing = await reg.pushManager.getSubscription()
  const sub =
    existing ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }))
  return sub.toJSON()
}
