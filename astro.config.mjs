import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';
import { publicOrigin } from './src/server/env.js';

const origin = publicOrigin();
const allowedDomains = [
  { hostname: 'localhost', protocol: 'http' },
  { hostname: '127.0.0.1', protocol: 'http' },
  { hostname: '*.trycloudflare.com', protocol: 'https' },
  { hostname: '**.trycloudflare.com', protocol: 'https' },
  { hostname: '*.ngrok-free.app', protocol: 'https' },
];
if (origin?.protocol === 'https:') {
  allowedDomains.push({ hostname: origin.hostname, protocol: 'https', ...(origin.port ? { port: origin.port } : {}) });
}

export default defineConfig({
  output: 'server',
  server: { host: true, port: 3001 },
  adapter: node({ mode: 'standalone', bodySizeLimit: 8192 }),
  vite: {
    plugins: [tailwindcss()],
    server: {
      allowedHosts: true,
      strictPort: true,
    },
  },
  security: { checkOrigin: false, allowedDomains },
});
