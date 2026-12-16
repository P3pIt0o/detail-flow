"use client"

import { useState } from "react"
import { useFormStatus } from "react-dom"
import { useRouter } from "next/navigation"
import { completeStepAction } from "@/app/marketing/formation/actions"
import type { Celebration as Fete } from "@/lib/formation/progress"
import { Celebration } from "./celebration"

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} className="fm-btn w-full disabled:opacity-70 sm:w-auto">
      {pending ? "Un instant…" : label}
    </button>
  )
}

/** Bouton « Étape suivante » : célèbre les moments forts avant de passer à la suite. */
export function CompleteStep({ stepKey, nextHref, label }: { stepKey: string; nextHref: string; label: string }) {
  const [fete, setFete] = useState<Fete | null>(null)
  const router = useRouter()
  return (
    <>
      <form
        action={async () => {
          const result = await completeStepAction(stepKey, nextHref)
          if (result) setFete(result)
        }}
      >
        <Submit label={label} />
      </form>
      {fete ? (
        <Celebration titre={fete.titre} onClose={() => router.push(nextHref)}>
          {fete.dossier?.length ? (
            <div className="fm-card mt-4 p-4 text-left">
              <p className="font-bold">Ton dossier d&apos;entreprise</p>
              <ul className="fm-cascade mt-1 divide-y fm-line">
                {fete.dossier.map((l) => (
                  <li key={l.label} className="flex justify-between gap-3 py-2 text-[16px]">
                    <span>{l.label}</span>
                    <span style={{ color: "var(--fm-ok)" }}>{l.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {fete.suite ? <p className="mt-3 text-[16px] font-semibold">{fete.suite}</p> : null}
        </Celebration>
      ) : null}
    </>
  )
}
