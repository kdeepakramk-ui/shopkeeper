import { create } from "zustand";
import type { AuthSession, AuthUser } from "@shop-keeper/shared-types";
import {
  loginAccount,
  logoutAccount,
  requestEmailVerification,
  registerAccount,
  restoreSession,
  setSessionRefreshHandler,
} from "../services/auth";

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  initialized: boolean;
  loading: boolean;
  error: string | null;
  notice: string | null;
  initialize: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>;
  resendVerification: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  initialized: false,
  loading: false,
  error: null,
  notice: null,

  initialize: async () => {
    if (get().initialized || get().loading) {
      return;
    }
    set({ loading: true, error: null, notice: null });
    try {
      const session = await restoreSession();
      set({ ...sessionState(session), initialized: true, loading: false });
    } catch (error) {
      set({
        initialized: true,
        loading: false,
        error: messageFromError(error),
      });
    }
  },

  login: async (email, password) => {
    set({ loading: true, error: null, notice: null });
    try {
      const session = await loginAccount({ email, password });
      set({ ...sessionState(session), initialized: true, loading: false });
    } catch (error) {
      set({ loading: false, error: messageFromError(error) });
      throw error;
    }
  },

  register: async (email, password, displayName) => {
    set({ loading: true, error: null, notice: null });
    try {
      const result = await registerAccount({ email, password, displayName });
      set({
        user: null,
        accessToken: null,
        initialized: true,
        loading: false,
        notice: result.message,
      });
    } catch (error) {
      set({ loading: false, error: messageFromError(error) });
      throw error;
    }
  },

  resendVerification: async (email) => {
    set({ loading: true, error: null, notice: null });
    try {
      const notice = await requestEmailVerification(email);
      set({ loading: false, notice });
    } catch (error) {
      set({ loading: false, error: messageFromError(error) });
      throw error;
    }
  },

  logout: async () => {
    const accessToken = get().accessToken;
    set({ loading: true, error: null });
    try {
      if (accessToken) {
        await logoutAccount();
      }
      set({ user: null, accessToken: null, loading: false });
    } catch (error) {
      set({
        user: null,
        accessToken: null,
        loading: false,
        error: messageFromError(error),
      });
    }
  },

  clearError: () => set({ error: null }),
}));

setSessionRefreshHandler((session) => {
  useAuth.setState({
    user: session.user,
    accessToken: session.accessToken,
  });
});

function sessionState(session: AuthSession | null) {
  return {
    user: session?.user ?? null,
    accessToken: session?.accessToken ?? null,
  };
}

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}
