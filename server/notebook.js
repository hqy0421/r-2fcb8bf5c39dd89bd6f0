import { NotebookError, record } from '../field/observations.js';
import { notebook, observationsCsv } from '../field/notebook-report.js';
import { scenarioForSession } from './scenarios.js';

export async function notebookResponse(method, url, store, library, read) {
  const found = /^\/api\/sessions\/([\w-]+)\/observations(?:\/(csv))?$/.exec(url.pathname);
  if (!found) return null;
  const [, id, format] = found;
  if (method === 'POST' && !format) {
    const input = await read();
    const session = store.get(id);
    if (!session) throw new NotebookError('出勤单不存在。', 'session', 404);
    const scenario = scenarioForSession(library, session);
    const changed = store.put(record(scenario, session, input));
    return { status: 201, content: notebook(scenario, changed) };
  }
  if (method !== 'GET') return null;
  const session = store.get(id);
  if (!session) throw new NotebookError('出勤单不存在。', 'session', 404);
  const scenario = scenarioForSession(library, session);
  if (format === 'csv') {
    return {
      status: 200, type: 'text/csv; charset=utf-8',
      file: 'observations-' + id + '.csv',
      content: observationsCsv(scenario, session, url.searchParams.get('history') === '1'),
    };
  }
  return { status: 200, content: notebook(scenario, session) };
}
