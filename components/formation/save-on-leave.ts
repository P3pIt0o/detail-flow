"use client"

import { useEffect, useRef, type FocusEvent } from "react"
import { saveAnswerAction } from "@/app/marketing/formation/actions"

/**
 * L175 — Une saisie valide est gardée quand on quitte l'outil, même sans toucher « Garder »
 * (sinon « Étape suivante » la ferait perdre). `null` : rien à garder (exemples ou saisie incomplète).
 */
export function createPendingSave(save: (value: unknown) => Promise<boolean>) {
  let pending: string | null = null
  let saved: string | null = null
  return {
    set(value: unknown) {
      pending = value === null ? null : JSON.stringify(value)
    },
    markSaved(value: unknown) {
      saved = JSON.stringify(value)
    },
    async flush(): Promise<void> {
      if (pending === null || pending === saved) return
      const sent = pending
      saved = sent
      const ok = await save(JSON.parse(sent)).catch(() => false)
      if (!ok && saved === sent) saved = null
    },
  }
}

/** `onBlur` se pose sur le bloc de l'outil : il garde quand le curseur en sort, et à la fermeture de l'écran. */
export function useSaveOnLeave(key: string, value: unknown) {
  const ref = useRef<ReturnType<typeof createPendingSave> | null>(null)
  ref.current ??= createPendingSave(async (v) => (await saveAnswerAction(key, v)).ok)
  const pending = ref.current
  pending.set(value)
  useEffect(() => () => void pending.flush(), [pending])
  return {
    markSaved: pending.markSaved,
    onBlur: (e: FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget)) void pending.flush()
    },
  }
}
