import AsyncStorage from '@react-native-async-storage/async-storage';
import { createInitialState, normalizeState, serializeStateForStorage } from '../core/state';
import type { AppState } from '../core/types';

/**
 * 本机持久化：模型元数据、会话 / 消息历史、文档摘要与本机偏好。
 * 只允许落盘可导出数据；apiKey 与登录令牌分别走 Keychain / Keystore。
 */
const STATE_KEY = 'yai.mobile.state.v1';

export async function loadAppState(): Promise<AppState> {
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    if (!raw) return createInitialState();
    return normalizeState(JSON.parse(raw));
  } catch {
    return createInitialState();
  }
}

export async function saveAppState(state: AppState): Promise<void> {
  await AsyncStorage.setItem(STATE_KEY, serializeStateForStorage(state));
}

export async function clearAppState(): Promise<void> {
  await AsyncStorage.removeItem(STATE_KEY);
}
