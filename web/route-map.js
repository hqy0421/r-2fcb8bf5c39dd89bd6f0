import { clockText, node, table } from './forms.js';
import { mapLayout, occupancyStatus } from './map-layout.js';

const space = 'http://www.w3.org/2000/svg';
const shades = {
  open: ['#24725f', '可完整占用'],
  'too-short': ['#995421', '剩余时间不足'],
  'high-tide': ['#467088', '水位超限'],
  closure: ['#992b38', '现场封闭'],
  unknown: ['#68746c', '缺测'],
};

function svg(tag, attrs, text) {
  const shape = document.createElementNS(space, tag);
  for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
  if (text !== undefined) shape.textContent = text;
  return shape;
}

function displayName(item) {
  return item.label.length > 11 ? item.label.slice(0, 10) + '…' : item.label;
}

function definitions() {
  const result = svg('defs', {});
  for (const [status, [color]] of Object.entries(shades)) {
    const marker = svg('marker', {
      id: 'map-arrow-' + status, markerWidth: 10, markerHeight: 10, refX: 8, refY: 5,
      orient: 'auto', markerUnits: 'userSpaceOnUse',
    });
    marker.append(svg('path', { d: 'M 0 1 L 9 5 L 0 9 Z', fill: color }));
    result.append(marker);
  }
  return result;
}

function placeSymbol(item, base, unconnected, count) {
  const group = svg('g', { class: 'map-node' });
  const basePoint = item.id === base;
  const color = basePoint ? '#225749' : item.wait ? '#486e5e' : '#5c6b67';
  group.append(svg('title', {}, item.label + (basePoint ? ' · 起终点' : '') +
    (item.wait ? ' · 可等候' : ' · 不可等候') + (unconnected ? ' · 从起点不可达' : '')));
  group.append(svg('circle', {
    cx: item.x, cy: item.y, r: 14, fill: basePoint ? '#24725f' : item.wait ? '#dce9de' : '#fff',
    stroke: color, 'stroke-width': 2, 'stroke-dasharray': unconnected ? '4 3' : 'none',
  }));
  if (basePoint) group.append(svg('circle', { cx: item.x, cy: item.y, r: 5, fill: '#fff' }));
  group.append(svg('text', {
    x: item.x, y: item.y + 30, 'text-anchor': 'middle', fill: '#243d36', 'font-size': 12,
  }, displayName(item)));
  if (count) group.append(svg('text', {
    x: item.x, y: item.y + 45, 'text-anchor': 'middle', fill: '#4c675b', 'font-size': 10,
  }, count + ' 个样地'));
  return group;
}

export class RouteMap {
  constructor(target, choose) {
    this.host = target;
    this.choose = choose;
    this.data = null;
    this.report = null;
    this.minute = 0;
    this.selected = '';
    this.layout = null;
    this.control = node('div', undefined, 'route-control');
    const label = node('label', '检查出发时间');
    this.slider = node('input');
    this.slider.type = 'range';
    this.slider.min = '0';
    this.slider.step = '1';
    label.append(this.slider);
    this.timestamp = node('output');
    this.control.append(label, this.timestamp);
    this.status = node('div', undefined, 'route-key');
    for (const [key, [color, labelText]] of Object.entries(shades)) {
      const item = node('span', labelText);
      item.dataset.kind = key;
      item.style.setProperty('--band-color', color);
      this.status.append(item);
    }
    this.frame = node('div', undefined, 'route-canvas');
    this.list = node('div');
    target.append(this.control, this.status, this.frame, this.list);
    this.slider.addEventListener('input', () => {
      this.minute = Number(this.slider.value);
      this.paint();
    });
  }

  load(catalog, minute) {
    this.data = catalog;
    this.layout = mapLayout(catalog);
    this.minute = minute;
    this.slider.max = catalog.horizon - 1;
    this.slider.value = String(minute);
  }

  set(report, selection) {
    this.report = report;
    this.selected = selection;
    this.paint();
  }

  describe(item) {
    return occupancyStatus(item.bands, this.minute, item.minutes);
  }

  highlight(value) {
    this.selected = value;
    this.choose(value);
  }

  pathFor(edge, item) {
    const { kind } = this.describe(item);
    const current = this.selected === 'segment:' + edge.id;
    const path = svg('path', {
      class: 'route-edge',
      d: 'M ' + edge.x + ' ' + edge.y + ' Q ' + edge.controlX + ' ' + edge.controlY +
        ' ' + edge.endX + ' ' + edge.endY,
      fill: 'none',
      stroke: shades[kind][0],
      'stroke-width': current ? 5 : 2.5,
      'stroke-dasharray': kind === 'open' ? 'none' : '6 4',
      'marker-end': 'url(#map-arrow-' + kind + ')',
      tabindex: '0',
      role: 'button',
      'aria-label': item.label + ' · ' + shades[kind][1],
      'data-path': edge.id,
    });
    path.append(svg('title', {}, item.label + ' · ' + shades[kind][1]));
    path.addEventListener('click', () => this.highlight('segment:' + edge.id));
    path.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.highlight('segment:' + edge.id);
        [...this.frame.querySelectorAll('[data-path]')].find(item => item.dataset.path === edge.id)?.focus();
      }
    });
    return path;
  }

  paint() {
    if (!this.data || !this.report) return;
    const { point, width, height, edges, unconnected } = this.layout;
    this.timestamp.value = clockText(this.data.clockStart, this.minute);
    const map = svg('svg', {
      viewBox: '0 0 ' + width + ' ' + height, width, height, role: 'group',
      'aria-label': '演练路网示意，点击路段可查看对应时段',
    });
    map.append(definitions());
    const segments = new Map(this.report.segments.map(item => [item.id, item]));
    for (const edge of edges) map.append(this.pathFor(edge, segments.get(edge.id)));
    const counts = new Map();
    for (const plot of this.data.plots) counts.set(plot.node, (counts.get(plot.node) ?? 0) + 1);
    for (const item of point.values()) {
      map.append(placeSymbol(item, this.data.base, unconnected.includes(item.id), counts.get(item.id)));
    }
    this.frame.replaceChildren(map);
    this.paintItems();
  }

  paintItems() {
    const rows = [...this.report.segments.map(item => ['segment', item]), ...this.report.plots.map(item => ['plot', item])];
    if (!rows.length) {
      this.list.replaceChildren(node('p', '这份图册没有路段或样地。'));
      return;
    }
    const controls = node('details');
    controls.append(node('summary', '时刻对应的通行和采样判定'));
    const selected = this.selected;
    controls.open = this.list.querySelector('details')?.open ?? false;
    const sheet = table(['名称', '所需分钟', '连续可用', '状态'], rows.map(([type, item]) => {
      const result = this.describe(item);
      return [item.label, item.minutes, result.available, shades[result.kind][1]];
    }));
    for (const [index, row] of Array.from(sheet.querySelectorAll('tbody tr')).entries()) {
      const [type, item] = rows[index];
      const target = type + ':' + item.id;
      const speak = node('button', item.label, 'secondary');
      speak.type = 'button';
      speak.setAttribute('aria-pressed', String(target === selected));
      speak.addEventListener('click', () => {
        this.highlight(target);
        this.list.querySelectorAll('tbody button')[index]?.focus();
      });
      row.cells[0].replaceChildren(speak);
    }
    controls.append(sheet);
    this.list.replaceChildren(controls);
  }
}
