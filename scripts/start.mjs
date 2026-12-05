import { loadEnvironment } from '../src/server/env.js';

loadEnvironment();
process.env.PORT ||= '3001';
await import('../dist/server/entry.mjs');
