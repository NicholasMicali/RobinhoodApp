import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { portfolioApi } from './server/portfolio-api.mjs';

export default defineConfig(({ mode }) => ({
  plugins: [react(), portfolioApi({ fredApiKey: process.env.FRED_API_KEY || loadEnv(mode, process.cwd(), 'FRED_').FRED_API_KEY })],
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true, cors: false,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.investing/**', '**/.robinhood_mcp/**'] },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, cors: false },
}));
