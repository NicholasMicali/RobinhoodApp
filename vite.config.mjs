import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { portfolioApi } from './server/portfolio-api.mjs';

export default defineConfig({
  plugins: [react(), portfolioApi()],
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true, cors: false,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.investing/**', '**/.robinhood_mcp/**'] },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, cors: false },
});
