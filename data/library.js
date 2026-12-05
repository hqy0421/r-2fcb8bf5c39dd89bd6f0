import { readFileSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { catalog } from './catalog.js';
import { scenario, ScenarioError } from './schema.js';

const VERSION = 1;
const MAX_CATALOGS = 30;

export function directory(path) {
  function open() {
    let raw;
    try {
      raw = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
    if (raw.version !== VERSION || !Array.isArray(raw.scenarios)) {
      throw new Error('Unrecognized scenario library structure.');
    }
    return raw.scenarios;
  }

  function replace(scenarios) {
    mkdirSync(dirname(path), { recursive: true });
    const stage = path + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(stage, JSON.stringify({ version: VERSION, scenarios }), { flag: 'wx' });
      renameSync(stage, path);
    } catch (error) {
      try {
        unlinkSync(stage);
      } catch (cleanup) {
        if (cleanup.code !== 'ENOENT') throw cleanup;
      }
      throw error;
    }
  }

  return {
    all() {
      return [catalog, ...open()];
    },
    find(id) {
      if (id === null || id === undefined || id === catalog.id) return catalog;
      return open().find(option => option.id === id) ?? null;
    },
    add(input) {
      const existing = open();
      if (existing.length >= MAX_CATALOGS) {
        throw new ScenarioError('此练习库已保存 30 份图册。', '图册');
      }
      const id = randomUUID().replaceAll('-', '');
      const next = scenario(input, id);
      replace([...existing, next]);
      return next;
    },
  };
}

export function describe(catalog) {
  return {
    id: catalog.id, label: catalog.label, start: catalog.clockStart, duration: catalog.horizon,
    nodes: catalog.nodes.length, segments: catalog.segments.length, plots: catalog.plots.length,
  };
}
