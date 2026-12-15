import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { runtime } from './runtime';

type Skin = { visual_key: string; style: Record<string, string | null> | null };

interface Wallet {
  coins: number;
  xp: number;
  level: number;
  level_progress: {
    level: number;
    xp: number;
    xp_into_level: number;
    xp_for_level: number;
    xp_to_next_level: number | null;
    progress_ratio: number;
  };
  streak: number;
  streak_lost: number;
  streak_lost_at: string | null;
  streak_lost_recent: boolean;
  last_activity_days_ago: number | null;
  boosters: { streak_shields: number };
  equipment: Record<'car' | 'frame' | 'nameplate', Skin | null>;
}

interface League {
  tier: string;
  season: { ends_at: string } | null;
}

const WalletContext = createContext<{ wallet: Wallet | null; league: League | null }>({ wallet: null, league: null });

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [league, setLeague] = useState<League | null>(null);

  useEffect(() => {
    const ranking = runtime.mode === 'ranking';
    let pending: AbortController | undefined;
    function refresh() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      void fetch(`${runtime.apiUrl}/${ranking ? 'league' : 'wallet'}`, {
        headers: { Authorization: `Bearer ${runtime.token}` },
        signal: controller.signal,
      }).then((response) => response.ok ? response.json() : null)
        .then((body) => {
          if (controller.signal.aborted || !body?.data) return;
          if (ranking) setLeague(body.data.league ?? null);
          else setWallet(body.data.wallet ?? null);
        })
        .catch(() => {});
    }
    refresh();
    if (runtime.mode === 'roadmap') window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      pending?.abort();
    };
  }, []);

  return <WalletContext.Provider value={{ wallet, league }}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  return useContext(WalletContext);
}
