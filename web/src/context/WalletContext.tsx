import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from './AuthContext'
import {
  equipItemApi,
  getLeagueApi,
  getShopApi,
  getWalletApi,
  purchaseItemApi,
  unequipSlotApi,
} from '../services/gamificationService'
import type { LeagueView, ShopItem, Wallet } from '../types/gamification'

interface WalletContextValue {
  wallet: Wallet | null
  shop: ShopItem[]
  league: LeagueView | null
  loading: boolean
  loadError: boolean
  refresh: () => void
  purchase: (itemId: number) => Promise<void>
  equip: (itemId: number) => Promise<void>
  unequip: (slot: string) => Promise<void>
}

const WalletContext = createContext<WalletContextValue | undefined>(undefined)

function WalletProviderInner({ token, shopOnly, children }: { token: string | null; shopOnly: boolean; children: ReactNode }) {
  const { refreshUser } = useAuth()
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [shop, setShop] = useState<ShopItem[]>([])
  const [league, setLeague] = useState<LeagueView | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const lastFocusRefresh = useRef(0)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    const controller = new AbortController()
    const timeout = shopOnly ? window.setTimeout(() => controller.abort(), 12_000) : undefined

    Promise.all([
      getWalletApi(controller.signal),
      getShopApi(controller.signal),
      shopOnly ? Promise.resolve(null) : getLeagueApi(controller.signal),
    ])
      .then(([walletData, shopData, leagueData]) => {
        if (cancelled) return
        setWallet(walletData)
        setShop(shopData.items)
        setLeague(leagueData)
        setLoading(false)
        setLoadError(false)
      })
      .catch(() => {
        controller.abort()
        if (cancelled) return
        setLoading(false)
        setLoadError(true)
      })
      .finally(() => window.clearTimeout(timeout))

    return () => {
      cancelled = true
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [token, reloadKey, shopOnly])

  const refresh = useCallback(() => {
    setLoading(true)
    setLoadError(false)
    setReloadKey((key) => key + 1)
  }, [])

  useEffect(() => {
    if (!token) return
    function refreshOnReturn() {
      const now = Date.now()
      if (document.visibilityState !== 'visible' || now - lastFocusRefresh.current < 1500) return
      lastFocusRefresh.current = now
      refresh()
    }
    function refreshShop() {
      lastFocusRefresh.current = Date.now()
      refresh()
    }
    window.addEventListener('focus', refreshOnReturn)
    document.addEventListener('visibilitychange', refreshOnReturn)
    if (shopOnly) window.addEventListener('study-refresh', refreshShop)
    return () => {
      window.removeEventListener('focus', refreshOnReturn)
      document.removeEventListener('visibilitychange', refreshOnReturn)
      window.removeEventListener('study-refresh', refreshShop)
    }
  }, [refresh, shopOnly, token])

  const purchase = useCallback(async (itemId: number) => {
    await purchaseItemApi(itemId)
    void refreshUser()
    setReloadKey((key) => key + 1)
  }, [refreshUser])

  const equip = useCallback(async (itemId: number) => {
    await equipItemApi(itemId)
    setReloadKey((key) => key + 1)
  }, [])

  const unequip = useCallback(async (slot: string) => {
    await unequipSlotApi(slot)
    setReloadKey((key) => key + 1)
  }, [])

  const value = useMemo<WalletContextValue>(
    () => ({ wallet, shop, league, loading, loadError, refresh, purchase, equip, unequip }),
    [wallet, shop, league, loading, loadError, refresh, purchase, equip, unequip],
  )

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
}

export function WalletProvider({ children, shopOnly = false }: { children: ReactNode; shopOnly?: boolean }) {
  const { token } = useAuth()
  return (
    <WalletProviderInner key={token ?? 'anonymous'} token={token} shopOnly={shopOnly}>
      {children}
    </WalletProviderInner>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useWallet(): WalletContextValue {
  const context = useContext(WalletContext)
  if (!context) {
    throw new Error('useWallet must be used within a WalletProvider')
  }
  return context
}
