import { catalog as original } from '../data/catalog.js';
import { checkSite } from '../data/connectivity.js';
import { compareScenarios } from '../data/difference.js';
import { describe } from '../data/library.js';
import { scenario } from '../data/schema.js';
import { forecast } from '../rules/forecast.js';
import { RequestError } from './inputs.js';

export function chooseScenario(library, id) {
  const result = library.find(id);
  if (!result) throw new RequestError('演练图册不存在。', 404);
  return result;
}

export function scenarioForSession(library, session) {
  return chooseScenario(library, session.scenarioId ?? original.id);
}

function summary(data) {
  return { site: describe(data), access: checkSite(data), forecast: forecast(data) };
}

export async function scenarioResponse(method, url, library, read) {
  const path = url.pathname;
  if (path === '/api/scenarios' && method === 'GET') {
    return { status: 200, content: library.all().map(describe) };
  }
  if (path === '/api/scenarios' && method === 'POST') {
    const added = library.add(await read());
    return { status: 201, content: { ...describe(added), workbench: '/?scenario=' + added.id } };
  }
  if (path === '/api/scenarios/inspect' && method === 'POST') {
    return { status: 200, content: summary(scenario(await read(), 'preview')) };
  }
  if (path === '/api/scenarios/compare' && method === 'GET') {
    const left = url.searchParams.get('before');
    const right = url.searchParams.get('after');
    if (!left || !right || left === right) throw new RequestError('请选择两份不同的演练图册。');
    return { status: 200, content: compareScenarios(chooseScenario(library, left), chooseScenario(library, right)) };
  }
  const match = /^\/api\/scenarios\/([\w-]+)(?:\/(forecast))?$/.exec(path);
  if (!match || method !== 'GET') return null;
  const selected = chooseScenario(library, match[1]);
  return { status: 200, content: match[2] ? summary(selected) : selected };
}
