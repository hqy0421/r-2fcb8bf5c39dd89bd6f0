import { readFileSync } from 'node:fs';

export const catalog = JSON.parse(readFileSync(new URL('./white-reed.json', import.meta.url), 'utf8'));
