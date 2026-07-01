// app/(auth)/index.tsx
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { authService } from '../services/yandex/AuthService';
import { normalize } from '../utils/normalize';

const { width, height } = Dimensions.get('window');

type Mode = 'login' | 'register' | 'reset';

export default function AuthScreen() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const clearMessages = () => { setError(''); setSuccessMsg(''); };

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) {
      setError('Введите email и пароль');
      return;
    }
    clearMessages();
    setIsLoading(true);
    try {
      await authService.emailLogin(email.trim(), password);
      router.replace('/(tabs)');
    } catch (e: any) {
      if (e.isBanned) {
        setError(`Аккаунт заблокирован.\nПричина: ${e.reason || 'Не указана'}`);
      } else {
        setError(e.message || 'Ошибка входа');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!name.trim() || !email.trim() || !password.trim()) {
      setError('Заполните все поля');
      return;
    }
    if (password.length < 6) {
      setError('Пароль — минимум 6 символов');
      return;
    }
    clearMessages();
    setIsLoading(true);
    try {
      await authService.emailRegister(email.trim(), password, name.trim());
      router.replace('/onboarding/welcome');
    } catch (e: any) {
      setError(e.message || 'Ошибка регистрации');
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = async () => {
    if (!email.trim()) {
      setError('Введите email');
      return;
    }
    clearMessages();
    setIsLoading(true);
    try {
      await authService.sendPasswordReset(email.trim());
      setSuccessMsg('Письмо отправлено! Проверьте почту.');
    } catch (e: any) {
      setError(e.message || 'Не удалось отправить письмо');
    } finally {
      setIsLoading(false);
    }
  };

  const switchMode = (next: Mode) => {
    clearMessages();
    setMode(next);
  };

  return (
    <View style={styles.container}>
      {/* Background */}
      <Image
        source={require('../../assets/images/weave-splash.png')}
        style={[StyleSheet.absoluteFill, styles.backgroundImage]}
        resizeMode="cover"
      />
      <View style={styles.overlay} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.titleMain}>Mendi</Text>
            <Text style={styles.titleSlogan}>Найди своих людей</Text>
          </View>

          {/* Card */}
          <View style={styles.card}>
            {/* Tab switcher */}
            <View style={styles.tabs}>
              <TouchableOpacity
                style={[styles.tab, mode === 'login' && styles.tabActive]}
                onPress={() => switchMode('login')}
                activeOpacity={0.7}
              >
                <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>Вход</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tab, mode === 'register' && styles.tabActive]}
                onPress={() => switchMode('register')}
                activeOpacity={0.7}
              >
                <Text style={[styles.tabText, mode === 'register' && styles.tabTextActive]}>Регистрация</Text>
              </TouchableOpacity>
            </View>

            {/* Form */}
            {mode === 'register' && (
              <TextInput
                style={styles.input}
                placeholder="Ваше имя"
                placeholderTextColor="rgba(255,255,255,0.4)"
                value={name}
                onChangeText={setName}
                autoCapitalize="words"
                returnKeyType="next"
              />
            )}

            <TextInput
              style={styles.input}
              placeholder="Email"
              placeholderTextColor="rgba(255,255,255,0.4)"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              returnKeyType="next"
            />

            {mode !== 'reset' && (
              <TextInput
                style={styles.input}
                placeholder="Пароль"
                placeholderTextColor="rgba(255,255,255,0.4)"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                returnKeyType="done"
                onSubmitEditing={mode === 'login' ? handleLogin : handleRegister}
              />
            )}

            {/* Forgot password link */}
            {mode === 'login' && (
              <TouchableOpacity onPress={() => switchMode('reset')} style={styles.forgotBtn}>
                <Text style={styles.forgotText}>Забыли пароль?</Text>
              </TouchableOpacity>
            )}

            {/* Back link from reset */}
            {mode === 'reset' && (
              <TouchableOpacity onPress={() => switchMode('login')} style={styles.forgotBtn}>
                <Text style={styles.forgotText}>← Вернуться ко входу</Text>
              </TouchableOpacity>
            )}

            {/* Messages */}
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            {successMsg ? <Text style={styles.successText}>{successMsg}</Text> : null}

            {/* Action button */}
            <TouchableOpacity
              style={[styles.button, isLoading && styles.buttonDisabled]}
              onPress={mode === 'login' ? handleLogin : mode === 'register' ? handleRegister : handleReset}
              disabled={isLoading}
              activeOpacity={0.85}
            >
              {isLoading ? (
                <ActivityIndicator color="#000" />
              ) : (
                <Text style={styles.buttonText}>
                  {mode === 'login' ? 'Войти' : mode === 'register' ? 'Создать аккаунт' : 'Отправить письмо'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  backgroundImage: {
    width,
    height,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.72)',
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: normalize(24),
    paddingTop: normalize(80),
    paddingBottom: normalize(40),
  },
  header: {
    alignItems: 'center',
    marginBottom: normalize(40),
  },
  titleMain: {
    fontFamily: 'CormorantGaramond_700Bold',
    fontSize: normalize(64),
    color: '#ffffff',
    includeFontPadding: false,
    lineHeight: normalize(70),
  },
  titleSlogan: {
    fontFamily: 'CormorantGaramond_400Regular_Italic',
    fontSize: normalize(20),
    color: '#ffffff',
    opacity: 0.75,
    marginTop: normalize(4),
  },
  card: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: normalize(20),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    padding: normalize(24),
  },
  tabs: {
    flexDirection: 'row',
    marginBottom: normalize(20),
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderRadius: normalize(12),
    padding: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: normalize(10),
    alignItems: 'center',
    borderRadius: normalize(10),
  },
  tabActive: {
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  tabText: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: normalize(14),
    fontWeight: '500',
  },
  tabTextActive: {
    color: '#fff',
    fontWeight: '600',
  },
  input: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: normalize(12),
    paddingHorizontal: normalize(16),
    paddingVertical: normalize(14),
    color: '#fff',
    fontSize: normalize(15),
    marginBottom: normalize(12),
  },
  forgotBtn: {
    alignSelf: 'flex-end',
    marginBottom: normalize(12),
  },
  forgotText: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: normalize(13),
  },
  errorText: {
    color: '#ff6b6b',
    fontSize: normalize(13),
    textAlign: 'center',
    marginBottom: normalize(12),
    lineHeight: normalize(18),
  },
  successText: {
    color: '#69f0ae',
    fontSize: normalize(13),
    textAlign: 'center',
    marginBottom: normalize(12),
  },
  button: {
    backgroundColor: '#fff',
    borderRadius: normalize(14),
    paddingVertical: normalize(15),
    alignItems: 'center',
    marginTop: normalize(4),
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#000',
    fontSize: normalize(16),
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});