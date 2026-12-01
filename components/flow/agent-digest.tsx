import Link from "next/link"
import { withTenant } from "@/lib/tenant-link"
import type { Digest } from "@/lib/flow/agent/service"
import { flowCardClass } from "./flow-ui"

/** L137 — ce que Flow a fait ; chaque élément ouvre son détail. */
export function AgentDigest({ digest, tenant }: { digest: Digest; tenant: string | null }) {
  if (digest.items.length === 0) return null
  return (
    <section aria-label="Ce que Flow a fait" className={flowCardClass}>
      {digest.sentence ? <p className="text-base text-foreground">{digest.sentence}</p> : null}
      <ul className="flex flex-col">
        {digest.items.map((i) => (
          <li key={i.text}>
            <Link href={withTenant(i.href, tenant)} className="flex min-h-11 items-center text-sm font-semibold text-primary underline">
              {i.text.charAt(0).toUpperCase() + i.text.slice(1)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
