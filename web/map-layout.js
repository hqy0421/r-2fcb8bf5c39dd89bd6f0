const leftPad = 80;
const topPad = 68;
const columnWidth = 190;
const rowHeight = 104;

function distances(catalog) {
  const found = new Map([[catalog.base, 0]]);
  const destinations = new Map(catalog.nodes.map(item => [item.id, []]));
  for (const edge of catalog.segments) destinations.get(edge.from).push(edge.to);
  const pending = [catalog.base];
  for (let index = 0; index < pending.length; index++) {
    const source = pending[index];
    for (const target of destinations.get(source)) {
      if (found.has(target)) continue;
      found.set(target, found.get(source) + 1);
      pending.push(target);
    }
  }
  return found;
}

function groupNodes(catalog, layers) {
  const max = Math.max(...layers.values());
  const columns = Array.from({ length: max + 2 }, () => []);
  for (const item of catalog.nodes) {
    columns[layers.get(item.id) ?? max + 1].push(item);
  }
  return columns.filter(items => items.length);
}

function positions(columns, height) {
  const lookup = new Map();
  columns.forEach((items, column) => {
    const inner = height - topPad * 2;
    const group = (items.length - 1) * rowHeight;
    const top = topPad + (inner - group) / 2;
    items.forEach((item, index) => {
      lookup.set(item.id, { ...item, x: leftPad + column * columnWidth, y: top + index * rowHeight });
    });
  });
  return lookup;
}

function pairKey(from, to) {
  return [from, to].sort().join('/');
}

function arrows(catalog, byNode) {
  const pairs = new Map();
  for (const edge of catalog.segments) {
    const key = pairKey(edge.from, edge.to);
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(edge);
  }
  const drawings = [];
  for (const edges of pairs.values()) {
    edges.forEach((edge, index) => {
      const a = byNode.get(edge.from);
      const b = byNode.get(edge.to);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      const radius = 15;
      const nx = -dy / length;
      const ny = dx / length;
      const offset = (index - (edges.length - 1) / 2) * 30 * (edge.from < edge.to ? 1 : -1);
      drawings.push({
        ...edge,
        x: a.x + dx * radius / length,
        y: a.y + dy * radius / length,
        endX: b.x - dx * (radius + 5) / length,
        endY: b.y - dy * (radius + 5) / length,
        controlX: (a.x + b.x) / 2 + nx * offset,
        controlY: (a.y + b.y) / 2 + ny * offset,
      });
    });
  }
  return drawings;
}

export function mapLayout(catalog) {
  const layer = distances(catalog);
  const columns = groupNodes(catalog, layer);
  const maxRows = Math.max(...columns.map(items => items.length));
  const height = 2 * topPad + (maxRows - 1) * rowHeight + 25;
  const width = (columns.length - 1) * columnWidth + 2 * leftPad;
  const coordinates = positions(columns, height);
  return { point: coordinates, edges: arrows(catalog, coordinates), columns, width, height,
    unconnected: catalog.nodes.filter(item => !layer.has(item.id)).map(item => item.id) };
}

export function occupancyStatus(bands, start, duration) {
  const here = bands.find(item => item.start <= start && start < item.end);
  if (!here) return { kind: 'unknown', available: 0 };
  if (here.status !== 'open') return { kind: here.status, available: 0 };
  const available = here.end - start;
  return { kind: available >= duration ? 'open' : 'too-short', available };
}
