import { clockText, node, table } from './forms.js';

const svgSpace = 'http://www.w3.org/2000/svg';

function svg(tag, properties, text) {
  const shape = document.createElementNS(svgSpace, tag);
  for (const [key, value] of Object.entries(properties)) shape.setAttribute(key, value);
  if (text !== undefined) shape.textContent = text;
  return shape;
}

function drawTides(report) {
  const wrap = node('div', undefined, 'forecast-graphic');
  const chart = svg('svg', { viewBox: '0 0 700 196', role: 'img', 'aria-labelledby': 'tide-chart-title' });
  chart.append(svg('title', { id: 'tide-chart-title' }, '模拟水位分段记录，灰色是没有读数的时段'));
  wrap.append(chart);
  const left = 50;
  const right = 673;
  const top = 18;
  const bottom = 153;
  const lower = report.low ?? 0;
  const upper = report.high ?? 1;
  const margin = Math.max(5, Math.round((upper - lower) * 0.15));
  const low = lower - margin;
  const high = upper + margin;
  const x = value => left + (right - left) * value / report.duration;
  const y = value => bottom - (bottom - top) * (value - low) / (high - low);
  chart.append(svg('rect', { x: left, y: top, width: right - left, height: bottom - top, fill: '#fff' }));

  for (const band of report.tide) {
    if (band.cm !== null) continue;
    chart.append(svg('rect', { x: x(band.start), y: top, width: x(band.end) - x(band.start),
      height: bottom - top, fill: '#d9e2d7' }));
  }
  const levels = [...new Set([low, lower, upper, high])];
  for (const value of levels) {
    chart.append(svg('line', { x1: left, y1: y(value), x2: right, y2: y(value),
      stroke: '#d8e0d8', 'stroke-width': 1 }));
    chart.append(svg('text', { x: left - 5, y: y(value) + 4, 'text-anchor': 'end', fill: '#355348',
      'font-size': 12 }, String(value)));
  }
  for (let index = 0; index < report.tide.length; index++) {
    const band = report.tide[index];
    if (band.cm === null) continue;
    const height = y(band.cm);
    chart.append(svg('line', { x1: x(band.start), y1: height, x2: x(band.end), y2: height,
      stroke: '#277367', 'stroke-width': 2.5 }));
    const next = report.tide[index + 1];
    if (next && next.cm !== null) {
      chart.append(svg('line', { x1: x(band.end), y1: height, x2: x(band.end), y2: y(next.cm),
        stroke: '#277367', 'stroke-width': 1.5 }));
    }
  }
  const markers = [...new Set(Array.from({ length: 5 }, (_, index) => Math.round(report.duration * index / 4)))];
  for (const minute of markers) {
    chart.append(svg('line', { x1: x(minute), x2: x(minute), y1: bottom, y2: bottom + 6, stroke: '#6e8679' }));
    chart.append(svg('text', { x: x(minute), y: bottom + 21, 'text-anchor': 'middle', fill: '#355348',
      'font-size': 12 }, clockText(report.start, minute)));
  }
  chart.append(svg('text', { x: 7, y: 15, 'font-size': 12, fill: '#355348' }, 'cm'));
  return wrap;
}

function titleSection(label, ...children) {
  const section = node('section');
  section.append(node('h3', label), ...children);
  return section;
}

function tidalWindows(items, start) {
  const result = node('div');
  if (!items.length) {
    result.append(node('p', '没有条目。'));
    return result;
  }
  const clock = value => clockText(start, value);
  for (const item of items) {
    const details = node('details');
    details.append(node('summary', item.label + ' · ' + item.departures + ' 个可起步时刻'));
    const note = '完整占用 ' + item.minutes + ' 分钟 · 最长连续开放 ' + item.longestOpen +
      ' 分钟 · 超限 ' + item.blocks['high-tide'] + ' 分钟 · 缺测 ' + item.blocks.unknown + ' 分钟';
    details.append(node('p', note));
    if (item.playable.length) {
      details.append(table(['最早开始', '最迟开始', '开放截止'], item.playable.map(window => [
        clock(window.first), clock(window.last), clock(window.end),
      ])));
    } else {
      details.append(node('p', '当前读数下没有完整时段。', 'warning'));
    }
    result.append(details);
  }
  return result;
}

function outline(access) {
  const section = node('div');
  const pass = item => item.fromBase && item.toBase ? '往返皆连通' : !item.fromBase ? '从起点不可达' : '没有回路';
  section.append(node('p', '只核对图册里画出的方向，再分别查看水位时段。'));
  section.append(table(['地点', '进入路段数', '离开路段数', '路线'], access.nodes.map(item => [
    item.label, item.entering, item.outgoing, pass(item),
  ])));
  if (access.disconnectedPlots.length) {
    const found = access.plots.filter(item => access.disconnectedPlots.includes(item.id));
    section.append(node('p', '以下样地缺少往返路线：' + found.map(item => item.label + '（' + pass(item) + '）').join('、'), 'warning'));
  }
  return section;
}

export function renderForecast(panel, data) {
  const report = data.forecast;
  const notes = node('div', undefined, 'forecast-key');
  notes.append(node('span', '水尺读数', 'tide'), node('span', '缺测 ' + report.missing + ' 分钟', 'missing'));
  const tideTable = node('details');
  tideTable.append(node('summary', '读数和缺测时段'), table(['开始', '结束', '水位'], report.tide.map(band => [
    clockText(report.start, band.start), clockText(report.start, band.end), band.cm ?? '缺测',
  ])));
  const result = node('div', undefined, 'forecast-panels');
  result.append(
    titleSection('模拟水尺', drawTides(report), notes, tideTable),
    titleSection('路段起步时刻', tidalWindows(report.segments, report.start)),
    titleSection('完成一次采样的时段', tidalWindows(report.plots, report.start)),
    titleSection('按方向复核往返路线', outline(data.access)),
  );
  panel.replaceChildren(result);
}
