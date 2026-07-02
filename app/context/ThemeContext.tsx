// context/ThemeContext.tsx
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { yandexAuth } from '../services/yandex/AuthService';

// Типы тем
export type ThemeType = 'light' | 'space' | 'wine';

// Цветовые палитры
export const THEMES = {
  light: {
    type: 'light' as ThemeType,
    background: '#f4f4e7',
    text: '#1c1c1e',
    subText: '#555555',
    cardBg: '#fafaf2',
    sheetBg: '#f4f4e7', // Beige like main background
    border: '#e0e0e0',
    accent: '#000000',
    accentText: '#ffffff',
    icon: '#1c1c1e',
    tint: 'rgba(0,0,0,0.05)',
    selectionColor: '#000000' // Black cursor for light theme
  },
  space: {
    type: 'space' as ThemeType,
    background: '#0b0d15',
    text: '#ffffff',
    subText: '#a0a0a0',
    cardBg: 'rgba(26, 31, 58, 0.6)', // Dark blue with transparency
    sheetBg: '#1a1d2d', // Solid dark for space sheets
    border: 'rgba(226, 232, 240, 0.2)', // #E2E8F0 with transparency for subtle borders
    accent: '#ffffff',
    accentText: '#000000',
    icon: '#ffffff',
    tint: 'rgba(255,255,255,0.1)',
    selectionColor: '#ffffff' // White cursor for space theme
  },
  wine: {
    type: 'wine' as ThemeType,
    background: '#4a0e1c',
    text: '#ffffff', // White text for wine theme
    subText: 'rgba(255,255,255,0.7)',
    cardBg: 'rgba(79, 17, 28, 0.65)', // Wine color with transparency
    sheetBg: '#591c2b', // Solid wine color for sheets/modals
    border: 'rgba(255, 255, 255, 0.2)',
    accent: '#ffffff',
    accentText: '#000000',
    icon: '#ffffff',
    tint: 'rgba(255,255,255,0.3)',
    selectionColor: '#ffffff' // White cursor for wine theme
  }
};

type ThemeContextType = {
  theme: typeof THEMES.light;
  themeType: ThemeType;
  isLight: boolean;
  setTheme: (type: ThemeType) => Promise<void>;
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const [themeType, setThemeType] = useState<ThemeType>('light');

  // Load theme from AsyncStorage on mount
  useEffect(() => {
    const loadTheme = async () => {
      try {
        const savedTheme = await AsyncStorage.getItem('app_theme');
        if (savedTheme && (savedTheme === 'light' || savedTheme === 'space' || savedTheme === 'wine')) {
          setThemeType(savedTheme as ThemeType);
        }
      } catch (e) {
        console.error('Failed to load theme', e);
      }
    };
    loadTheme();
  }, []);

  // Set data-theme attribute on HTML element for CSS (web platform)
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', themeType);
    }
  }, [themeType]);

  // Listen to auth changes to reset theme on logout if needed
  useEffect(() => {
    const unsubscribe = yandexAuth.onAuthStateChanged((user) => {
      if (!user) {
        setThemeType('light');
      }
    });

    return unsubscribe;
  }, []);

  const setTheme = async (type: ThemeType) => {
    setThemeType(type);
    try {
      await AsyncStorage.setItem('app_theme', type);
    } catch (e) {
      console.error('Failed to save theme', e);
    }
  };

  const theme = THEMES[themeType];
  const isLight = themeType === 'light';

  return (
    <ThemeContext.Provider value={{ theme, themeType, isLight, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within a ThemeProvider');
  return context;
};
