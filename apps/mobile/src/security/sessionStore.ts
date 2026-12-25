import * as SecureStore from 'expo-secure-store';
import type { AuthSessionResponse } from '@yai/shared';
import { parseAuthSession, serializeAuthSession } from '../core/authSession';

/**
 * 登录会话令牌的安全存储：与 BYOK Key 一样使用 Keychain / Keystore，
 * 不写入 AsyncStorage、日志或导出包。
 */
const SESSION_KEY = 'yai.auth.session';

export async function loadAuthSession(): Promise<AuthSessionResponse | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    return parseAuthSession(raw);
  } catch {
    return null;
  }
}

export async function saveAuthSession(session: AuthSessionResponse | null): Promise<void> {
  if (!session) {
    await SecureStore.deleteItemAsync(SESSION_KEY);
    return;
  }
  await SecureStore.setItemAsync(SESSION_KEY, serializeAuthSession(session), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function deleteAuthSession(): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}
