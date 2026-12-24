/** Teams and stadiums are needed on many pages, and what waits for an admin on two: load them once and share, refreshing after edits. */
import { useEffect, useState } from 'react';
import type { AdminPasswordRequest, AdminRaceChecksOpen, AdminRaceReportsOpen, AdminStadium, AdminTeam, PasswordRequestsResponse } from '@server/admin-api';
import { api } from '../api';

function shared<T>(load: () => Promise<T>) {
  let value: T | null = null;
  let pending: Promise<T> | null = null;
  const subs = new Set<(v: T | null) => void>();
  const refresh = (): Promise<T> => {
    pending ??= load()
      .then((v) => {
        value = v;
        for (const s of subs) s(v);
        return v;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };
  return {
    refresh,
    set(v: T): void {
      value = v;
      for (const s of subs) s(v);
    },
    use(): T | null {
      const [v, setV] = useState<T | null>(value);
      useEffect(() => {
        subs.add(setV);
        if (value === null) refresh().catch(() => undefined);
        else setV(value);
        return () => {
          subs.delete(setV);
        };
      }, []);
      return v;
    },
  };
}

export const teamsStore = shared(async () => (await api.get<{ teams: AdminTeam[] }>('/teams')).teams);
export const stadiumsStore = shared(async () => (await api.get<{ stadiums: AdminStadium[] }>('/stadiums')).stadiums);

export const useTeams = (): AdminTeam[] | null => teamsStore.use();
export const useStadiums = (): AdminStadium[] | null => stadiumsStore.use();

/** Players who have forgotten their password and wait for a new one: listed on the Accounts page, counted in the menu. */
export const passwordRequestsStore = shared(async () => (await api.get<PasswordRequestsResponse>('/password-requests')).requests);
export const usePasswordRequests = (): AdminPasswordRequest[] | null => passwordRequestsStore.use();

/** How many bugs Jaddeh's players reported wait for an answer: counted in the menu. */
export const openReportsStore = shared(async () => (await api.get<AdminRaceReportsOpen>('/race/reports/open')).open);
export const useOpenReports = (): number | null => openReportsStore.use();

/** How many levels by Jaddeh's players wait for an admin, new ones and reported ones: counted in the menu. */
export const openChecksStore = shared(() => api.get<AdminRaceChecksOpen>('/race/checks/open'));
export const useOpenChecks = (): AdminRaceChecksOpen | null => openChecksStore.use();
