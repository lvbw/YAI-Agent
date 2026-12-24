import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@yai/shared'],
  reactStrictMode: true,
};

export default nextConfig;
