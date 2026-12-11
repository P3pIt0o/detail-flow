/**
 * L107 — SUPER PDP : « non disponible ». La documentation de son API n'a pas pu
 * être consultée : aucune adresse ni format n'est supposé, aucun appel réseau,
 * aucun envoi. Le vrai branchement fera l'objet d'un lot suivant.
 */
import { NOT_AVAILABLE, type EInvoicingProvider } from "./provider"

const unavailable = async () => ({ ok: false as const, error: NOT_AVAILABLE })

export function createSuperPdpProvider(): EInvoicingProvider {
  return { id: "superpdp", registerCompany: unavailable, sendInvoice: unavailable, receiveInvoices: unavailable, getStatus: unavailable }
}
