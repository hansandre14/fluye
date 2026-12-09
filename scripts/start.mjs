import { loadEnvironment } from '../src/server/env.js';

loadEnvironment();
process.env.PORT ||= '3001';
process.env.HOST ||= '127.0.0.1';
await import('../dist/server/entry.mjs');
