import type { NextConfig } from 'next';
import { readPublicEnv } from './src/config/env.ts';

// Validate during dev, build and production startup, before accepting requests.
readPublicEnv();

const nextConfig: NextConfig = { reactStrictMode: true };
export default nextConfig;
