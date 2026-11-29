/** Teams and stadiums are needed on many pages: load them once and share, refreshing after edits. */
import { useEffect, useState } from 'react';
import type { AdminStadium, AdminTeam } from '@server/admin-api';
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
