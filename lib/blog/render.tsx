import type { ReactNode } from "react"
import Image from "next/image"
import { parseMarkdown, type InlineNode } from "@/lib/blog/model"

/**
 * L78 (reprise L56) — Rendu du Markdown restreint en éléments React (jamais de HTML brut → pas d'XSS).
 * `imageUrl` transforme le pathname Blob d'une image en URL servie ; null = image ignorée.
 * Images : `next/image` avec tailles, `unoptimized` car servies par notre route privée (D7).
 */
function Inline({ nodes }: { nodes: InlineNode[] }) {
  return (
    <>
      {nodes.map((n, i) =>
        n.t === "bold" ? (
          <strong key={i}>{n.v}</strong>
        ) : n.t === "link" ? (
          <a key={i} href={n.href} rel="noopener noreferrer nofollow" className="underline underline-offset-2">
            {n.v}
          </a>
        ) : (
          n.v
        ),
      )}
    </>
  )
}

export function BlogBody({ body, imageUrl }: { body: string; imageUrl: (pathname: string) => string | null }): ReactNode {
  return (
    <div className="space-y-4 leading-relaxed">
      {parseMarkdown(body).map((b, i) => {
        if (b.t === "h") {
          const Tag = `h${b.level}` as "h2" | "h3" | "h4"
          return (
            <Tag key={i} className="mt-6 text-xl font-semibold">
              <Inline nodes={b.inline} />
            </Tag>
          )
        }
        if (b.t === "ul" || b.t === "ol") {
          const Tag = b.t
          return (
            <Tag key={i} className={`${b.t === "ul" ? "list-disc" : "list-decimal"} space-y-1 pl-6`}>
              {b.items.map((it, j) => (
                <li key={j}>
                  <Inline nodes={it} />
                </li>
              ))}
            </Tag>
          )
        }
        if (b.t === "img") {
          const src = imageUrl(b.src)
          return src ? (
            <Image
              key={i}
              src={src}
              alt={b.alt}
              width={1200}
              height={675}
              sizes="(min-width: 768px) 720px, 100vw"
              unoptimized
              loading="lazy"
              className="h-auto w-full max-w-full rounded-lg"
            />
          ) : null
        }
        if (b.t !== "p") return null
        return (
          <p key={i}>
            <Inline nodes={b.inline} />
          </p>
        )
      })}
    </div>
  )
}
