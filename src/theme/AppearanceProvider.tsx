import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { useDatabase } from '@/database/DatabaseProvider';
import type { AppearanceMode } from '@/domain/settings';
import { AppSettingsRepository } from '@/repositories/app-settings-repository';

type AppearanceContextValue = {
  mode: AppearanceMode;
  error: string | null;
  updateMode: (mode: AppearanceMode) => Promise<void>;
  reload: () => Promise<void>;
};

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

type AppearanceProviderProps = {
  children: ReactNode;
};

export function AppearanceProvider({ children }: AppearanceProviderProps) {
  const database = useDatabase();
  const repository = useMemo(() => new AppSettingsRepository(database), [database]);
  const [mode, setMode] = useState<AppearanceMode>('system');
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setMode(await repository.getAppearance());
      setError(null);
    } catch (caught) {
      console.error('Failed to load the saved appearance preference.', caught);
      setError(
        caught instanceof Error
          ? caught.message
          : 'Appearance settings could not be loaded.'
      );
    }
  }, [repository]);

  useEffect(() => {
    let active = true;
    repository
      .getAppearance()
      .then((savedMode) => {
        if (!active) return;
        setMode(savedMode);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        console.error('Failed to load the saved appearance preference.', caught);
        setError(
          caught instanceof Error
            ? caught.message
            : 'Appearance settings could not be loaded.'
        );
      });

    return () => {
      active = false;
    };
  }, [repository]);

  const updateMode = useCallback(
    async (nextMode: AppearanceMode) => {
      try {
        await repository.updateAppearance(nextMode);
        setMode(nextMode);
        setError(null);
      } catch (caught) {
        console.error('Failed to save the appearance preference.', caught);
        throw caught;
      }
    },
    [repository]
  );

  const value = useMemo(
    () => ({ mode, error, updateMode, reload }),
    [mode, error, updateMode, reload]
  );

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance(): AppearanceContextValue | null {
  return useContext(AppearanceContext);
}
