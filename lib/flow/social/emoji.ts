/**
 * L134 — aucun emoji, jamais, dans une légende (décision ferme). Fichier PUR.
 * Retire pictogrammes, drapeaux, teintes de peau, liaisons, sélecteurs de variante,
 * touches et étiquettes ; nettoie les espaces laissés.
 */

// ©, ® et ™ sont des marques déposées (« Gtechniq® ») : jamais retirés.
const EMOJI_RX =
  /(?![©®™])\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[‍︎️⃣]|[\u{E0020}-\u{E007F}]/gu

export function hasEmoji(text: string): boolean {
  return new RegExp(EMOJI_RX.source, "u").test(text)
}

export function stripEmoji(text: string): string {
  if (!hasEmoji(text)) return text
  return text
    .replace(EMOJI_RX, "")
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trim())
    .join("\n")
    .trim()
}
