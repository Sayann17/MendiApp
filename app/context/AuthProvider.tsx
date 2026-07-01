// app/context/AuthProvider.tsx
// Standalone auth context — replaces TelegramProvider
import { createContext, useContext, useState } from 'react';

interface AuthContextType {
    // Kept for compatibility with any components that still reference these
    isTelegram: false;
    isStandalone: true;
}

const AuthContext = createContext<AuthContextType>({
    isTelegram: false,
    isStandalone: true,
});

export const useAuth = () => useContext(AuthContext);

// Also export useTelegram as a shim so we don't have to rename every import immediately
export const useTelegram = () => ({
    isTelegram: false,
    user: null,
    webApp: null,
    initData: '',
    initDataUnsafe: {},
    colorScheme: 'dark' as const,
    platform: 'standalone',
    isMobile: true,
    isDesktop: false,
    isWeb: false,
    showBackButton: () => {},
    hideBackButton: () => {},
    setBackButtonHandler: (_handler: (() => void) | null) => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
    return (
        <AuthContext.Provider value={{ isTelegram: false, isStandalone: true }}>
            {children}
        </AuthContext.Provider>
    );
}
