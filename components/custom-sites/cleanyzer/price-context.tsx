"use client"

/** L184 — prix du site pour les composants client (film, visite). Sans fournisseur : valeurs du code. */
import { createContext, useContext } from "react"
import type { SitePrices } from "@/lib/custom-sites/prices"
import { CLZ_DEFAULT_PRICES } from "./prices"

const ClzPriceContext = createContext<SitePrices>(CLZ_DEFAULT_PRICES)
export const ClzPriceProvider = ClzPriceContext.Provider
export const useClzPrices = () => useContext(ClzPriceContext)
