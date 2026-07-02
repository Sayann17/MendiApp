/**
 * TelegramProvider — stub for Expo Go / native app.
 * Telegram support has been removed. This file preserves the same exported API
 * (useTelegram, TelegramProvider) so all existing imports continue to work.
 *
 * isMobile / isDesktop / isWeb are derived from React Native's Platform API.
 * showBackButton / hideBackButton / setBackButtonHandler are no-ops.
 */
import { createContext, useContext } from 'react';
import { Platform } from 'react-native';

const isMobileNative = Platform.OS === 'ios' || Platform.OS === 'android';
const isWeb = Platform.OS === 'web';

interface TelegramContextType {
    isTelegram: boolean;
    user: any;
    webApp: null;
    initData: string;
    initDataUnsafe: any;
    colorScheme: 'light' | 'dark';
    platform: string;
    isMobile: boolean;
    isDesktop: boolean;
    isWeb: boolean;
    showBackButton: () => void;
    hideBackButton: () => void;
    setBackButtonHandler: (handler: (() => void) | null) => void;
}

const defaultValue: TelegramContextType = {
    isTelegram: false,
    user: null,
    webApp: null,
    initData: '',
    initDataUnsafe: {},
    colorScheme: 'light',
    platform: Platform.OS,
    isMobile: isMobileNative,
    isDesktop: false,
    isWeb,
    showBackButton: () => {},
    hideBackButton: () => {},
    setBackButtonHandler: () => {},
};

const TelegramContext = createContext<TelegramContextType>(defaultValue);

export const useTelegram = () => useContext(TelegramContext);

export function TelegramProvider({ children }: { children: React.ReactNode }) {
    return (
        <TelegramContext.Provider value={defaultValue}>
            {children}
        </TelegramContext.Provider>
    );
}
