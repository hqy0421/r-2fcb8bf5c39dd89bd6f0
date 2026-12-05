import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { catalog } from '../data/catalog.js';
import { directory } from '../data/library.js';
import { ScenarioError } from '../data/schema.js';
import { windowReport } from '../rules/windows.js';
import { plan } from '../journeys/planner.js';
import { checkTideJourney, checkTideSegment } from '../journeys/tide-check.js';
import { adopt, createStore, review } from '../field/sessions.js';
import { NotebookError } from '../field/observations.js';
import { briefing } from '../field/briefing.js';
import { fieldInput, planInput, tideCheckInput, RequestError } from './inputs.js';
import { chooseScenario, scenarioForSession, scenarioResponse } from './scenarios.js';
import { notebookResponse } from './notebook.js';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/briefing.js', ['briefing.js', 'text/javascript; charset=utf-8']],
  ['/training', ['training.html', 'text/html; charset=utf-8']],
  ['/studio.js', ['studio.js', 'text/javascript; charset=utf-8']],
  ['/editor.js', ['editor.js', 'text/javascript; charset=utf-8']],
  ['/forecast.js', ['forecast.js', 'text/javascript; charset=utf-8']],
  ['/forms.js', ['forms.js', 'text/javascript; charset=utf-8']],
  ['/studio.css', ['studio.css', 'text/css; charset=utf-8']],
  ['/notebook.js', ['notebook.js', 'text/javascript; charset=utf-8']],
  ['/notebook-view.js', ['notebook-view.js', 'text/javascript; charset=utf-8']],
  ['/comparison.js', ['comparison.js', 'text/javascript; charset=utf-8']],
  ['/route-map.js', ['route-map.js', 'text/javascript; charset=utf-8']],
  ['/map-layout.js', ['map-layout.js', 'text/javascript; charset=utf-8']],
  ['/tide-panel.js', ['tide-panel.js', 'text/javascript; charset=utf-8']],
  ['/briefing/print', ['briefing-print.html', 'text/html; charset=utf-8']],
  ['/briefprint.js', ['briefprint.js', 'text/javascript; charset=utf-8']],
  ['/briefing-print.css', ['briefing-print.css', 'text/css; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function body(request, limit = 16_384) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes <= limit) chunks.push(chunk);
  }
  if (bytes > limit) throw new RequestError('请求内容太长。', 413);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError('请求内容无法解析为 JSON。');
  }
}

export function createApp({ storePath = 'var/sessions.json', scenarioPath = storePath + '.scenarios.json' } = {}) {
  const store = createStore(storePath);
  const library = directory(scenarioPath);

  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      const { method } = request;
      const path = url.pathname;
      if (method === 'GET' && assets.has(path)) {
        const [file, type] = assets.get(path);
        const content = await readFile(new URL('../web/' + file, import.meta.url));
        response.writeHead(200, { 'Content-Type': type });
        response.end(content);
        return;
      }
      const scenarioReply = await scenarioResponse(method, url, library, () => body(request, 110_000));
      if (scenarioReply) return json(response, scenarioReply.status, scenarioReply.content);
      const notebookReply = await notebookResponse(method, url, store, library, () => body(request));
      if (notebookReply?.type) {
        response.writeHead(notebookReply.status, {
          'Content-Type': notebookReply.type,
          'Content-Disposition': 'attachment; filename="' + notebookReply.file + '"',
          'Cache-Control': 'no-store',
        });
        return response.end(notebookReply.content);
      }
      if (notebookReply) return json(response, notebookReply.status, notebookReply.content);
      const scenarioId = url.searchParams.get('scenario');
      if (method === 'GET' && path === '/api/catalog') {
        const sessionId = url.searchParams.get('session');
        const session = sessionId === null ? null : store.get(sessionId);
        if (sessionId !== null && !session) throw new RequestError('出勤单不存在。', 404);
        const active = session ? scenarioForSession(library, session) : chooseScenario(library, scenarioId);
        return json(response, 200, active);
      }
      if (method === 'GET' && path === '/api/windows') {
        const id = url.searchParams.get('session');
        const session = id === null ? null : store.get(id);
        if (id !== null && !session) throw new RequestError('出勤单不存在。', 404);
        const active = session ? scenarioForSession(library, session) : chooseScenario(library, scenarioId);
        return json(response, 200, windowReport(active, session?.closures));
      }
      if (method === 'POST' && path === '/api/plan') {
        const active = chooseScenario(library, scenarioId);
        return json(response, 200, plan(active, planInput(active, await body(request))));
      }
      if (method === 'POST' && path === '/api/tide-check') {
        const active = chooseScenario(library, scenarioId);
        const input = tideCheckInput(active, await body(request));
        const result = input.mode === 'journey'
          ? checkTideJourney(active, input)
          : checkTideSegment(active, input);
        return json(response, 200, result);
      }
      if (method === 'POST' && path === '/api/sessions') {
        const active = chooseScenario(library, scenarioId);
        const session = adopt(active, planInput(active, await body(request)));
        if (active.id !== catalog.id) session.scenarioId = active.id;
        return json(response, 201, store.put(session));
      }

      const briefingRoute = /^\/api\/sessions\/([\w-]+)\/briefing$/.exec(path);
      if (briefingRoute && method === 'GET') {
        const session = store.get(briefingRoute[1]);
        if (!session) throw new RequestError('出勤单不存在。', 404);
        return json(response, 200, briefing(scenarioForSession(library, session), session));
      }

      const match = /^\/api\/sessions\/([\w-]+)$/.exec(path);
      if (match && method === 'GET') {
        const session = store.get(match[1]);
        if (!session) throw new RequestError('出勤单不存在。', 404);
        return json(response, 200, session);
      }
      if (match && method === 'POST') {
        const input = await body(request);
        const session = store.get(match[1]);
        if (!session) throw new RequestError('出勤单不存在。', 404);
        const active = scenarioForSession(library, session);
        const change = fieldInput(active, session, input);
        return json(response, 200, store.put(review(active, session, change)));
      }
      throw new RequestError('入口不存在。', 404);
    } catch (error) {
      if (error instanceof ScenarioError || error instanceof NotebookError) {
        return json(response, error.status ?? 400, { error: error.message, field: error.field });
      }
      if (!(error instanceof RequestError)) console.error(error);
      json(response, error.status ?? 500, {
        error: error instanceof RequestError ? error.message : '服务器暂时无法完成操作。',
      });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  createApp({ storePath: process.env.MARSHGATE_STORE, scenarioPath: process.env.MARSHGATE_SCENARIOS }).listen(port, host, () => {
    console.log('Marshgate · http://' + host + ':' + port);
  });
}
