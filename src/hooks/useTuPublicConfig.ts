import { useEffect, useState } from 'react';

export interface TuPublicConfigClient {
  storeEnabled: boolean;
  defaultCurrency: string;
  cosmeticNoticeText: string;
  paymentProvider: string;
  checkoutConfigured: boolean;
  allowOrdersWhenCheckoutPending: boolean;
  livePollSeconds: number;
  liveStaleSeconds: number;
  storePageTitle: string;
  idPageTitle: string;
  cardPageTitle: string;
  showStoreNav: boolean;
  showCardNav: boolean;
  showIdNav: boolean;
  showLiveStripOnHome: boolean;
}

export const DEFAULT_TU_PUBLIC_CONFIG: TuPublicConfigClient = {
  storeEnabled: true,
  defaultCurrency: 'INR',
  cosmeticNoticeText:
    'All ranks are strictly cosmetic (chat prefixes, supporter badge, and card flair). No gameplay advantages are sold. Prices are enforced strictly by the server.',
  paymentProvider: 'none',
  checkoutConfigured: false,
  allowOrdersWhenCheckoutPending: true,
  livePollSeconds: 10,
  liveStaleSeconds: 30,
  storePageTitle: 'Cosmetic Rank Store',
  idPageTitle: 'Player ID Verification',
  cardPageTitle: 'Public Player Card',
  showStoreNav: true,
  showCardNav: true,
  showIdNav: true,
  showLiveStripOnHome: true,
};

export function useTuPublicConfig(): TuPublicConfigClient {
  const [cfg, setCfg] = useState<TuPublicConfigClient>(DEFAULT_TU_PUBLIC_CONFIG);

  useEffect(() => {
    let active = true;
    const load = () => {
      fetch('/api/public/tu-config', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((json: Partial<TuPublicConfigClient> | null) => {
          if (!active || !json) return;
          setCfg({ ...DEFAULT_TU_PUBLIC_CONFIG, ...json });
        })
        .catch(() => {
          // Keep safe defaults
        });
    };
    load();
    window.addEventListener('tu-config-updated', load);
    return () => {
      active = false;
      window.removeEventListener('tu-config-updated', load);
    };
  }, []);

  return cfg;
}
