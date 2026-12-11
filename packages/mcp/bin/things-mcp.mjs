#!/usr/bin/env node
// Runs src/main.ts through tsx (resolved next to this file, so it works from any working directory).
import { register } from 'tsx/esm/api';
register();
await import('../src/main.ts');
