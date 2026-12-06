import { COMING_SOON, CONNECT_ERRORS, PRO_ACCOUNT_HINT } from "@/lib/flow/social/messages"
import type { FlowSocialPack } from "@/lib/flow/social/pack-types"

/**
 * L127 — écran « non connecté » : une question, un gros bouton en bas.
 * Sans clés Meta : « La publication Instagram arrive bientôt » et bouton désactivé.
 */
export function ConnectCard({
  pack,
  configured,
  connectHref,
  error,
}: {
  pack: FlowSocialPack
  configured: boolean
  connectHref: string
  error: string | null
}) {
  const message = error ? (CONNECT_ERRORS[error] ?? null) : null
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-bold text-foreground">{pack.intro.title}</h1>
      <p className="text-sm text-muted-foreground">{configured ? pack.intro.text : COMING_SOON}</p>
      {message && configured && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {message}
        </p>
      )}
      {configured && (
        <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{PRO_ACCOUNT_HINT}</div>
      )}
      <div className="sticky bottom-20 mt-2 md:static">
        {configured ? (
          <a
            href={connectHref}
            className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground"
          >
            Connecter mon Instagram
          </a>
        ) : (
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground opacity-45"
          >
            Connecter mon Instagram
          </button>
        )}
      </div>
    </div>
  )
}
