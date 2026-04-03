import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface RendererSettings {
  authenticated: boolean;
  userName?: string;
  apiUrl?: string;
  apiKeyConfigured: boolean;
}

interface ConfigState {
  authenticated: boolean;
  userName: string | null;
  apiKeyConfigured: boolean;
  apiUrl: string | null;
  onboardingComplete: boolean;

  hydrate: (settings: RendererSettings) => void;
  setAuth: (userName: string, apiKeyConfigured?: boolean) => void;
  setApiKeyConfigured: (configured: boolean) => void;
  setConfig: (
    config: Partial<Pick<ConfigState, 'userName' | 'apiKeyConfigured' | 'apiUrl' | 'onboardingComplete'>>
  ) => void;
  clearAuth: () => void;
  isAuthenticated: () => boolean;
  completeOnboarding: () => void;
}

const initialState = {
  authenticated: false,
  userName: null,
  apiKeyConfigured: false,
  apiUrl: null,
  onboardingComplete: false,
};

export const useConfigStore = create<ConfigState>()(
  persist(
    (set, get) => ({
      ...initialState,

      hydrate: (settings) => {
        set({
          authenticated: settings.authenticated,
          userName: settings.userName ?? null,
          apiKeyConfigured: settings.apiKeyConfigured,
          apiUrl: settings.apiUrl ?? null,
        });
      },

      setAuth: (userName, apiKeyConfigured = true) => {
        set({
          authenticated: true,
          userName,
          apiKeyConfigured,
        });
      },

      setApiKeyConfigured: (apiKeyConfigured) => {
        set({ apiKeyConfigured });
      },

      setConfig: (config) => {
        set(config);
      },

      clearAuth: () => {
        set({
          authenticated: false,
          userName: null,
          apiKeyConfigured: false,
          onboardingComplete: false,
        });
      },

      isAuthenticated: () => {
        return get().authenticated;
      },

      completeOnboarding: () => {
        set({ onboardingComplete: true });
      },
    }),
    {
      name: 'call-md-config',
      version: 2,
      migrate: (persistedState) => {
        const state = (persistedState || {}) as Partial<ConfigState> & {
          apiKey?: string | null;
        };

        return {
          ...initialState,
          userName: state.userName ?? null,
          apiUrl: state.apiUrl ?? null,
          onboardingComplete: state.onboardingComplete ?? false,
          apiKeyConfigured: state.apiKeyConfigured ?? Boolean(state.apiKey),
        };
      },
      partialize: (state) => ({
        userName: state.userName,
        apiKeyConfigured: state.apiKeyConfigured,
        apiUrl: state.apiUrl,
        onboardingComplete: state.onboardingComplete,
      }),
    }
  )
);
