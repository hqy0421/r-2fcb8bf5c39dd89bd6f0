import { randomUUID } from 'node:crypto';

export const protocols = Object.freeze({
  shoots: { name: '植株数', unit: '株', min: 0, max: 100_000, whole: true },
  quadrats: { name: '样方覆盖', unit: '%', min: 0, max: 100, whole: false },
  clarity: { name: '透明度', unit: 'cm', min: 0, max: 1_000, whole: false },
});

const flags = new Set(['direct', 'estimated', 'unusable']);

export class NotebookError extends Error {
  constructor(message, field, status = 400) {
    super(message);
    this.field = field;
    this.status = status;
  }
}

function ensure(predicate, text, name, status = 400) {
  if (!predicate) throw new NotebookError(text, name, status);
}

function mandatory(value, limit, field, label) {
  const accepted = typeof value === 'string' ? value.trim() : '';
  ensure(accepted.length && accepted.length <= limit && !/[\u0000-\u001f\u007f]/.test(accepted),
    label + '应为 1 到 ' + limit + ' 字的单行内容。', field);
  return accepted;
}

function asEntry(input) {
  ensure(input && typeof input === 'object' && !Array.isArray(input), '请选择一条观察记录。', 'entry');
  return input;
}

function measure(value, kind, quality) {
  if (quality === 'unusable') {
    ensure(value === null, '无法读数时请将数值留空。', 'value');
    return null;
  }
  const limits = protocols[kind];
  ensure(typeof value === 'number' && Number.isFinite(value) &&
    limits.min <= value && value <= limits.max && (!limits.whole || Number.isInteger(value)),
  '数值应在 ' + limits.min + ' 到 ' + limits.max + ' ' + limits.unit + ' 以内' +
    (limits.whole ? '且为整数。' : '。'), 'value');
  return value;
}

export function entries(session) {
  return session.notebook?.entries ?? [];
}

export function latestById(history) {
  const result = new Map();
  for (const item of history) result.set(item.id, item);
  return result;
}

export function readings(session) {
  return [...latestById(entries(session)).values()];
}

export function allowedPlots(catalog, session) {
  const allowed = new Set(session.latest?.completed ?? []);
  return catalog.plots.filter(plot => allowed.has(plot.id))
    .map(plot => ({ id: plot.id, label: plot.label }));
}

export function record(catalog, session, raw) {
  const input = asEntry(raw);
  const history = entries(session);
  const revision = history.length;
  ensure(input.version === revision, '现场表有更新，请读取最新记录后再保存。', 'version', 409);
  const current = latestById(history);
  const isUpdate = input.id !== undefined && input.id !== null;
  const prior = isUpdate ? current.get(input.id) : null;
  if (isUpdate) ensure(prior, '原观察记录不存在。', 'id', 404);
  ensure(history.length < 300, '本次出勤最多保留 300 次记录。', 'version');
  ensure(allowedPlots(catalog, session).some(plot => plot.id === input.plot),
    '请先在现场回程校对中确认样地已经完成。', 'plot');
  ensure(Object.hasOwn(protocols, input.kind), '请选择观察项目。', 'kind');
  ensure(flags.has(input.quality), '请选择读数情况。', 'quality');
  const tag = mandatory(input.tag, 24, 'tag', '分样编号');
  const observer = mandatory(input.observer, 36, 'observer', '记录人');
  const note = input.note === '' || input.note == null ? '' : mandatory(input.note, 160, 'note', '备注');
  ensure(input.quality === 'direct' || note, '请说明估测或无法读数的原因。', 'note');
  if (prior) {
    ensure(input.kind === prior.kind && input.plot === prior.plot && tag === prior.tag,
      '修正时沿用原样地、项目和分样编号。', 'tag');
    ensure(note, '修正需填写原因。', 'note');
  }
  const matching = [...current.values()].find(item =>
    item.plot === input.plot && item.kind === input.kind && item.tag === tag);
  ensure(!matching || matching.id === input.id, '这个样地的同名分样已经登记，请修改原记录。', 'tag', 409);
  const value = measure(input.value, input.kind, input.quality);
  const entry = {
    id: prior?.id ?? randomUUID(),
    index: revision + 1,
    plot: input.plot, kind: input.kind, tag, quality: input.quality, value,
    observedAt: prior?.observedAt ?? session.latest.minute,
    lastCheckedAt: session.latest.minute,
    observer, note,
  };
  return { ...session, notebook: { entries: [...history, entry] } };
}
