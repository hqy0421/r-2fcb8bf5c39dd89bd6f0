import { inputLabel, node, selectLabel } from './forms.js';

const FIELDSETS = {
  nodes: {
    label: '地点',
    keys: [['id', '地点标识'], ['label', '名称'], ['wait', '可等待', 'checkbox']],
    newRow: target => ({ id: nextKey('place', target.nodes), label: '新地点', wait: false }),
  },
  segments: {
    label: '有向路段',
    keys: [['id', '路段标识'], ['label', '名称'], ['from', '由', 'place'], ['to', '去', 'place'],
      ['minutes', '固定用时', 'number'], ['maxCm', '水位上限', 'number'],
      ['tideRising', '涨潮时流向', 'tide-rising'],
      ['tideWith', '顺潮用时', 'tide-with'],
      ['tideAgainst', '逆潮用时', 'tide-against']],
    newRow: target => ({ id: nextKey('path', target.segments), label: '新路段',
      from: target.nodes[0]?.id ?? '', to: target.nodes[1]?.id ?? '', minutes: 5, maxCm: 90, tide: null }),
  },
  plots: {
    label: '样地',
    keys: [['id', '样地标识'], ['label', '名称'], ['node', '所在地点', 'place'],
      ['minutes', '用时', 'number'], ['maxCm', '水位上限', 'number']],
    newRow: target => ({ id: nextKey('plot', target.plots), label: '新样地',
      node: target.nodes[0]?.id ?? '', minutes: 5, maxCm: 85 }),
  },
  tides: {
    label: '模拟水尺',
    keys: [['at', '距起点分钟数', 'number'], ['cm', '水位 cm（留空为缺测）', 'nullable']],
    newRow: target => ({ at: (target.tides.at(-1)?.at ?? -1) + 1, cm: null }),
  },
};

function nextKey(prefix, entries) {
  const ids = new Set(entries.map(item => item.id));
  let index = entries.length + 1;
  while (ids.has(prefix + index)) index++;
  return prefix + index;
}

function button(label, action) {
  const control = node('button', label, 'secondary');
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
}

function places(target, chosen) {
  const options = target.nodes.map(({ id, label }) => [id, label + ' · ' + id]);
  if (chosen && !options.some(([id]) => id === chosen)) options.unshift([chosen, chosen + '（待核对）']);
  return options.length ? options : [['', '先添加地点']];
}

export class CatalogEditor {
  constructor(meta, groups, changed) {
    this.meta = meta;
    this.groups = groups;
    this.changed = changed;
    this.openGroups = new Set(['nodes']);
    this.target = null;
  }

  load(source, rename) {
    this.target = {
      label: rename ?? source.label ?? '', clockStart: source.clockStart ?? '06:00',
      horizon: source.horizon ?? 360, base: source.base ?? '',
    };
    for (const kind of Object.keys(FIELDSETS)) {
      this.target[kind] = Array.isArray(source[kind])
        ? source[kind].map(value => ({ ...value })) : [];
    }
    this.paint();
    this.changed();
  }

  metadata() {
    const target = this.target;
    const fields = [
      ['label', inputLabel('场地名称', target.label, { type: 'text', maxLength: 70 })],
      ['clockStart', inputLabel('开始时刻', target.clockStart, { type: 'time' })],
      ['horizon', inputLabel('演练分钟数', target.horizon, { type: 'number', min: 10, max: 600 })],
      ['base', selectLabel('出发与回程点', target.base, places(target, target.base))],
    ];
    this.meta.replaceChildren();
    for (const [key, [label, input]] of fields) {
      input.dataset.field = key;
      input.addEventListener('input', () => {
        target[key] = key === 'horizon' ? input.valueAsNumber : input.value;
        this.changed();
      });
      this.meta.append(label);
    }
  }

  paint() {
    this.metadata();
    this.groups.replaceChildren(...Object.entries(FIELDSETS).map(([kind, schema]) => this.paintGroup(kind, schema)));
  }

  valueOf(input, notation) {
    if (notation === 'checkbox') return input.checked;
    if (notation === 'nullable' && input.value === '') return null;
    if (notation === 'number' || notation === 'nullable') return input.valueAsNumber;
    return input.value;
  }

  field(kind, item, index, [key, label, notation]) {
    const at = kind + '[' + index + '].' + key;
    if (kind === 'segments' && notation === 'tide-rising') {
      return this.tideRisingField(item, at, label, index);
    }
    if (kind === 'segments' && (notation === 'tide-with' || notation === 'tide-against')) {
      return this.tideMinutesField(item, at, label, index, notation);
    }
    const value = item[key];
    const input = notation === 'place'
      ? selectLabel(label, value, places(this.target, value))[1] : node('input');
    if (notation !== 'place') {
      input.type = notation === 'checkbox' ? 'checkbox' : notation === 'number' || notation === 'nullable' ? 'number' : 'text';
      if (notation === 'checkbox') input.checked = value === true;
      else input.value = value ?? '';
    }
    input.dataset.field = at;
    input.setAttribute('aria-label', FIELDSETS[kind].label + ' ' + (index + 1) + ' ' + label);
    input.addEventListener('input', () => {
      item[key] = this.valueOf(input, notation);
      this.changed();
    });
    if (kind === 'nodes' && (key === 'id' || key === 'label')) {
      input.addEventListener('change', () => this.syncPlaces(at));
    }
    return input;
  }

  tideRisingField(item, at, label, index) {
    const current = item.tide?.rising ?? '';
    const [, select] = selectLabel(label, current, [
      ['', '不设潮向计时（固定用时）'],
      ['with', '涨潮时与路段同向（涨潮即顺潮）'],
      ['against', '涨潮时与路段反向（落潮即顺潮）'],
    ]);
    select.dataset.field = at;
    select.setAttribute('aria-label', FIELDSETS.segments.label + ' ' + (index + 1) + ' ' + label);
    select.addEventListener('change', () => {
      if (!select.value) {
        delete item.tide;
      } else {
        const previous = item.tide ?? {};
        item.tide = {
          rising: select.value,
          withMinutes: Number.isInteger(previous.withMinutes) ? previous.withMinutes : item.minutes,
          againstMinutes: Number.isInteger(previous.againstMinutes)
            ? previous.againstMinutes : Math.max(1, Math.round(item.minutes * 1.4)),
        };
      }
      this.changed();
    });
    return select;
  }

  tideMinutesField(item, at, label, index, notation) {
    const key = notation === 'tide-with' ? 'withMinutes' : 'againstMinutes';
    const input = node('input');
    input.type = 'number';
    input.min = '1';
    input.max = String(this.target.horizon);
    input.value = item.tide?.[key] ?? '';
    input.dataset.field = at;
    input.setAttribute('aria-label', FIELDSETS.segments.label + ' ' + (index + 1) + ' ' + label);
    input.addEventListener('input', () => {
      const value = input.valueAsNumber;
      if (!Number.isInteger(value) || value < 1 || value > this.target.horizon) return;
      if (!item.tide) {
        item.tide = { rising: 'with', withMinutes: item.minutes, againstMinutes: item.minutes };
      }
      item.tide[key] = value;
      this.changed();
    });
    return input;
  }

  syncPlaces(identity) {
    for (const element of [...this.meta.querySelectorAll('select'), ...this.groups.querySelectorAll('select')]) {
      const token = element.dataset.field;
      if (token === identity) continue;
      // 只有引用地点的下拉需要随地点增删/改名重建；潮向流向等其它 select 保持自身选项。
      const isPlaceToken = token === 'base' || /\.(from|to|node)$/.test(token);
      if (!isPlaceToken) continue;
      const found = /^(\w+)\[(\d+)\]\.(\w+)$/.exec(token);
      const value = found ? this.target[found[1]][Number(found[2])][found[3]] : this.target[token];
      element.replaceChildren(...places(this.target, value).map(([id, name]) => new Option(name, id)));
      element.value = value;
    }
  }

  paintGroup(kind, schema) {
    const group = node('details', undefined, 'catalog-group');
    group.dataset.group = kind;
    group.open = this.openGroups.has(kind);
    group.addEventListener('toggle', () => {
      if (!group.isConnected) return;
      if (group.open) this.openGroups.add(kind);
      else this.openGroups.delete(kind);
    });
    const rows = this.target[kind];
    group.append(node('summary', schema.label + ' · ' + rows.length + ' 项'));
    const add = button('添加' + schema.label, () => {
      rows.push(schema.newRow(this.target));
      this.openGroups.add(kind);
      this.paint();
      this.focus(kind + '[' + (rows.length - 1) + '].' + schema.keys[0][0]);
      this.changed();
    });
    group.append(add);
    if (!rows.length) {
      group.append(node('p', '还没有条目。', 'empty'));
      return group;
    }
    const wrap = node('div', undefined, 'table-scroll');
    const grid = node('table');
    wrap.append(grid);
    const head = grid.createTHead().insertRow();
    for (const header of [...schema.keys.map(part => part[1]), '操作']) {
      const title = node('th', header);
      title.scope = 'col';
      head.append(title);
    }
    const body = grid.createTBody();
    rows.forEach((item, index) => {
      const line = body.insertRow();
      for (const field of schema.keys) {
        const cell = line.insertCell();
        if (field[0] === 'label') cell.className = 'name';
        cell.append(this.field(kind, item, index, field));
      }
      const remove = button('删除', () => {
        rows.splice(index, 1);
        this.paint();
        this.groups.querySelector('[data-group="' + kind + '"] summary').focus();
        this.changed();
      });
      remove.setAttribute('aria-label', '删除' + schema.label + ' ' + (index + 1));
      line.insertCell().append(remove);
    });
    group.append(wrap);
    return group;
  }

  focus(name) {
    if (!name) return;
    const element = [...this.meta.querySelectorAll('[data-field]'), ...this.groups.querySelectorAll('[data-field]')]
      .find(item => item.dataset.field === name);
    if (!element) return;
    const area = element.closest('details');
    if (area) area.open = true;
    element.focus();
  }
}
