import { handlePlatformContentGet, handlePlatformContentPost } from "@/lib/platform-content/api"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** L187 — API de l'outil de contenu (secret Bearer, fermée par défaut : 404 sans secret configuré). */
export async function POST(request: Request) {
  return handlePlatformContentPost(request)
}

export async function GET(request: Request) {
  return handlePlatformContentGet(request)
}
