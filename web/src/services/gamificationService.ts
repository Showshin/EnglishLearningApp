import { requestApi } from './apiClient'
import type {
  LeagueView,
  ShopItem,
  ShopResponse,
  Wallet,
} from '../types/gamification'

export async function getWalletApi(signal?: AbortSignal): Promise<Wallet> {
  const data = await requestApi<{ wallet: Wallet }>('/api/wallet', { signal })
  return data.wallet
}

export async function getShopApi(signal?: AbortSignal): Promise<ShopResponse> {
  return requestApi<ShopResponse>('/api/shop', { signal })
}

export async function purchaseItemApi(itemId: number): Promise<{ item: ShopItem; coins: number }> {
  return requestApi<{ item: ShopItem; coins: number }>(
    `/api/shop/items/${itemId}/purchase`,
    { method: 'POST' },
  )
}

export async function equipItemApi(itemId: number): Promise<ShopItem> {
  const data = await requestApi<{ item: ShopItem }>(
    `/api/shop/items/${itemId}/equip`,
    { method: 'POST' },
  )
  return data.item
}

export async function unequipSlotApi(slot: string): Promise<ShopItem> {
  const data = await requestApi<{ item: ShopItem }>(
    `/api/shop/slots/${slot}/unequip`,
    { method: 'POST' },
  )
  return data.item
}

export async function getLeagueApi(signal?: AbortSignal): Promise<LeagueView> {
  const data = await requestApi<{ league: LeagueView }>('/api/league', { signal })
  return data.league
}
