declare const process: { env: { EXPO_PUBLIC_IAP_MODE?: string } };

/**
 * 移动端 IAP 模式：mock = 本地模拟购买（生成 mock_iap 凭据发给服务端校验）；
 * live = 预留真实应用商店 SDK（expo-iap 等，需真机 / 商店商品配置后接入）。
 */
export const IAP_MODE: 'mock' | 'live' = process.env.EXPO_PUBLIC_IAP_MODE === 'live' ? 'live' : 'mock';
