import * as SecureStore from 'expo-secure-store';

/**
 * 自有模型密钥的本机安全存储。
 *
 * 硬边界（AC-B07）：
 * - 仅使用 iOS Keychain / Android Keystore（expo-secure-store），不写 AsyncStorage、SQLite、日志、导出包或云同步。
 * - 删除模型时同步删除对应 Key；不提供「查看已保存明文 Key」入口。
 * - 应用层只按 modelId 存取；Key 只在发起直连请求时读入内存。
 */

const KEY_PREFIX = 'yai.byok.key.';

function storageKey(modelId: string): string {
  return `${KEY_PREFIX}${modelId}`;
}

export async function saveModelKey(modelId: string, apiKey: string): Promise<void> {
  await SecureStore.setItemAsync(storageKey(modelId), apiKey, {
    // 首次解锁后可读、仅本设备、不随备份迁移
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function loadModelKey(modelId: string): Promise<string | null> {
  return SecureStore.getItemAsync(storageKey(modelId));
}

export async function deleteModelKey(modelId: string): Promise<void> {
  await SecureStore.deleteItemAsync(storageKey(modelId));
}
