import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { plan, returnCheck } from '../journeys/planner.js';

export function createStore(path) {
  function load() {
    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
  }

  function save(sessions) {
    mkdirSync(dirname(path), { recursive: true });
    const staging = path + '.pending';
    writeFileSync(staging, JSON.stringify(sessions));
    renameSync(staging, path);
  }

  return {
    get(id) {
      const sessions = load();
      return Object.hasOwn(sessions, id) ? sessions[id] : undefined;
    },
    put(session) {
      const sessions = load();
      sessions[session.id] = session;
      save(sessions);
      return session;
    },
  };
}

export function adopt(catalog, request) {
  return {
    id: randomUUID(),
    plan: plan(catalog, request),
    closures: [],
    latest: null,
  };
}

export function review(catalog, session, { node, minute, completed, closure }) {
  const closures = [...session.closures];
  if (closure) closures.push({ ...closure });
  const result = returnCheck(catalog, { node, minute, deadline: session.plan.deadline, closures });
  return {
    ...session,
    closures,
    latest: {
      node, minute, completed: [...completed],
      outstanding: session.plan.plots.filter(plot => !completed.includes(plot)),
      ...result,
    },
  };
}
