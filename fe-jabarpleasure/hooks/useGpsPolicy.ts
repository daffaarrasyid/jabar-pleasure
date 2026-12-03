'use client';

import { useState, useEffect, useCallback } from 'react';
import { DEFAULT_GPS_POLICY, getGpsPolicy, GpsPolicyConfig } from '@/lib/api';

let cachedPolicy: GpsPolicyConfig | null = null;
let lastFetchedAt = 0;
const CACHE_TTL_MS = 15_000;

export function invalidateGpsPolicyCache(): void {
  cachedPolicy = null;
  lastFetchedAt = 0;
}

export function useGpsPolicy() {
  const [policy, setPolicy] = useState<GpsPolicyConfig>(cachedPolicy || DEFAULT_GPS_POLICY);
  const [isLoading, setIsLoading] = useState<boolean>(!cachedPolicy);

  const fetchPolicy = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && cachedPolicy && now - lastFetchedAt < CACHE_TTL_MS) {
      setPolicy(cachedPolicy);
      setIsLoading(false);
      return cachedPolicy;
    }

    setIsLoading(true);
    try {
      const next = await getGpsPolicy();
      cachedPolicy = next;
      lastFetchedAt = Date.now();
      setPolicy(next);
      return next;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const now = Date.now();
    if (!cachedPolicy || now - lastFetchedAt >= CACHE_TTL_MS) {
      getGpsPolicy()
        .then((next) => {
          cachedPolicy = next;
          lastFetchedAt = Date.now();
          if (active) {
            setPolicy(next);
          }
        })
        .finally(() => {
          if (active) setIsLoading(false);
        });
    }

    const handleFocus = () => {
      void fetchPolicy(true);
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      active = false;
      window.removeEventListener('focus', handleFocus);
    };
  }, [fetchPolicy]);

  return {
    strictGpsEnabled: policy.strict_gps_enabled,
    checkinRadiusMeters: policy.checkin_radius_meters,
    isLoading,
    refresh: () => fetchPolicy(true),
  };
}
