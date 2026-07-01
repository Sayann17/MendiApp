import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { IAuthService, User } from '../interfaces/IAuthService';

const API_URL = 'https://d5dg37j92h7tg2f7sf87.o2p3jdjj.apigw.yandexcloud.net';

// Retry helper for network requests
async function withRetry<T>(
    fn: () => Promise<T>,
    options: { maxRetries?: number; delayMs?: number; shouldRetry?: (error: any) => boolean } = {}
): Promise<T> {
    const { maxRetries = 3, delayMs = 1000, shouldRetry = () => true } = options;
    let lastError: any;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            return await fn();
        } catch (error) {
            lastError = error;
            console.log(`[Retry] Attempt ${attempt}/${maxRetries} failed:`, error);

            if (!shouldRetry(error)) {
                throw error;
            }

            if (attempt < maxRetries) {
                console.log(`[Retry] Waiting ${delayMs}ms before retry...`);
                await new Promise(resolve => setTimeout(resolve, delayMs));
            }
        }
    }

    throw lastError;
}

class AuthService implements IAuthService {
    private _currentUser: User | null = null;
    private _listeners: ((user: User | null) => void)[] = [];
    private _cachedToken: string | null = null;

    constructor() {
        if (Platform.OS === 'web' && typeof window === 'undefined') {
            return;
        }
        this._loadSession();
    }

    get user(): User | null {
        return this._currentUser;
    }

    async getToken(): Promise<string | null> {
        if (this._cachedToken) {
            return this._cachedToken;
        }
        const token = await AsyncStorage.getItem('auth_token');
        if (token) {
            this._cachedToken = token;
        }
        return token;
    }

    // ─── Email Auth ───────────────────────────────────────────────────────────

    async emailRegister(email: string, password: string, name: string): Promise<void> {
        await withRetry(async () => {
            console.log('[AuthService] Registering with email...');

            const response = await fetch(`${API_URL}/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password, name }),
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || 'Ошибка регистрации');
            }

            if (data.token && data.user) {
                this._currentUser = this._transformUser(data.user);
                this._cachedToken = data.token;
                await AsyncStorage.setItem('auth_token', data.token);
                this._notifyListeners();
                console.log('[AuthService] Registration successful');
            } else {
                throw new Error('Неверный ответ от сервера');
            }
        }, {
            maxRetries: 2,
            delayMs: 1000,
            shouldRetry: (e) => !e?.message?.includes('уже существует'),
        });
    }

    async emailLogin(email: string, password: string): Promise<void> {
        await withRetry(async () => {
            console.log('[AuthService] Logging in with email...');

            const response = await fetch(`${API_URL}/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }),
            });

            const data = await response.json();

            if (!response.ok) {
                if (data.isBanned) {
                    const error = new Error(data.error || 'Account banned');
                    // @ts-ignore
                    error.isBanned = true;
                    // @ts-ignore
                    error.reason = data.reason;
                    throw error;
                }
                throw new Error(data.error || 'Неверный email или пароль');
            }

            if (data.token && data.user) {
                this._currentUser = this._transformUser(data.user);
                this._cachedToken = data.token;
                await AsyncStorage.setItem('auth_token', data.token);
                this._notifyListeners();
                console.log('[AuthService] Email login successful');
            } else {
                throw new Error('Неверный ответ от сервера');
            }
        }, {
            maxRetries: 2,
            delayMs: 1000,
            shouldRetry: (e) => {
                if (e?.isBanned) return false;
                if (e?.message?.includes('Неверный email')) return false;
                return true;
            },
        });
    }

    async sendPasswordReset(email: string): Promise<void> {
        const response = await fetch(`${API_URL}/reset-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
        });

        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error || 'Не удалось отправить письмо');
        }
    }

    // ─── Session ─────────────────────────────────────────────────────────────

    private async _loadSession() {
        if (Platform.OS === 'web' && typeof window === 'undefined') return;

        try {
            const token = await AsyncStorage.getItem('auth_token');
            this._cachedToken = token;
            console.log('[AuthService] Loading session, token exists:', !!token);

            if (token) {
                const response = await fetch(`${API_URL}/me`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });

                console.log('[AuthService] /me response status:', response.status);

                if (response.ok) {
                    const data = await response.json();
                    if (data && data.user) {
                        this._currentUser = this._transformUser(data.user);
                        this._notifyListeners();
                        console.log('[AuthService] User loaded successfully');
                    }
                } else {
                    if (response.status === 401) {
                        console.log('[AuthService] Token expired (401), clearing');
                        this._currentUser = null;
                        this._notifyListeners();
                        await AsyncStorage.removeItem('auth_token');
                    }
                }
            } else {
                console.log('[AuthService] No token found');
                this._currentUser = null;
                this._notifyListeners();
            }
        } catch (e) {
            console.error('[AuthService] Failed to load session (network/other)', e);
        }
    }

    getCurrentUser(): User | null {
        return this._currentUser;
    }

    async logout(): Promise<void> {
        this._currentUser = null;
        this._cachedToken = null;
        await AsyncStorage.removeItem('auth_token');
        this._notifyListeners();
    }

    async deleteAccount(): Promise<void> {
        const token = await this.getToken();
        if (!token) throw new Error('Not authenticated');

        const response = await fetch(`${API_URL}/me`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error || 'Failed to delete account');
        }

        await this.logout();
    }

    onAuthStateChanged(callback: (user: User | null) => void): () => void {
        this._listeners.push(callback);
        callback(this._currentUser);

        return () => {
            this._listeners = this._listeners.filter(l => l !== callback);
        };
    }

    private _notifyListeners() {
        this._listeners.forEach(listener => listener(this._currentUser));
    }

    async refreshSession(): Promise<void> {
        await this._loadSession();
    }

    async updateProfile(data: Partial<User> & Record<string, any>): Promise<void> {
        console.log('[AuthService] updateProfile called with:', Object.keys(data));

        const previousUser = this._currentUser ? { ...this._currentUser } : null;
        if (this._currentUser) {
            this._currentUser = { ...this._currentUser, ...data };
            this._notifyListeners();
        }

        try {
            await withRetry(async () => {
                const token = await this.getToken();
                if (!token) throw new Error('Not authenticated');

                const response = await fetch(`${API_URL}/profile`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify(data)
                });

                if (!response.ok) {
                    const text = await response.text();
                    if (response.status === 401) {
                        const error = new Error('Not authenticated');
                        // @ts-ignore
                        error.noRetry = true;
                        throw error;
                    }
                    if (response.status >= 400 && response.status < 500) {
                        const error = new Error(`Failed to update profile: ${response.status} ${text}`);
                        // @ts-ignore
                        error.noRetry = true;
                        throw error;
                    }
                    throw new Error(`Failed to update profile: ${response.status} ${text}`);
                }
            }, {
                maxRetries: 3,
                delayMs: 1000,
                shouldRetry: (error) => {
                    // @ts-ignore
                    if (error?.noRetry) return false;
                    if (error?.message === 'Not authenticated') return false;
                    return true;
                }
            });
        } catch (e) {
            if (previousUser) {
                this._currentUser = previousUser;
                this._notifyListeners();
            }
            throw e;
        }
    }

    private _transformUser(user: any): User {
        const tryParse = (val: any) => {
            if (!val) return [];
            if (Array.isArray(val)) return val;
            try {
                return JSON.parse(val);
            } catch (e) {
                return [];
            }
        };

        return {
            ...user,
            photos: tryParse(user.photos),
            interests: tryParse(user.interests),
            religions: tryParse(user.religions || user.religion),
            macroGroups: tryParse(user.macroGroups || user.macro_groups),
            isVisible: user.isVisible,
            latitude: user.latitude,
            longitude: user.longitude,
            city: user.city,
            socialTelegram: user.socialTelegram || user.social_telegram,
            socialVk: user.socialVk || user.social_vk,
            socialInstagram: user.socialInstagram || user.social_instagram,
            events: tryParse(user.events),
            is_admin: user.is_admin,
        };
    }
}

export const authService = new AuthService();

// Backward-compatibility alias
export const yandexAuth = authService;
