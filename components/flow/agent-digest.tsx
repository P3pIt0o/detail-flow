import Link from "next/link"
import { withTenant } from "@/lib/tenant-link"
import type { Digest } from "@/lib/flow/agent/service"
import { linkSentence } from "@/lib/flow/agent/digest-links"
import { flowCardClass } from "./flow-ui"

/** L137 — ce que Flow a fait ; chaque élément ouvre son détail. */
export function AgentDigest({ digest, tenant }: { digest: Digest; tenant: string | null }) {
  if (digest.items.length === 0) return null
  return (
    <section aria-label="Ce que Flow a fait" className={flowCardClass}>
      {digest.sentence ? (
        <p className="text-base leading-8 text-foreground">
          {linkSentence(digest.sentence, digest.items).map((p, i) =>
            p.href ? (
              <Link key={i} href={withTenant(p.href, tenant)} className="font-semibold text-primary underline">
                {p.text}
              </Link>
            ) : (
              p.text
            ),
          )}
        </p>
      ) : (
        digest.items.map((i) => (
          <Link key={i.text} href={withTenant(i.href, tenant)} className="flex min-h-11 items-center text-sm font-semibold text-primary underline">
            {i.text}
          </Link>
        ))
      )}
    </section>
  )
}
