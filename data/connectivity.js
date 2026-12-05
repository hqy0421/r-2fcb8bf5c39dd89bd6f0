function directedWalk(nodes, connections, root) {
  const reached = new Set();
  const queue = [root];
  while (queue.length) {
    const candidate = queue.pop();
    if (reached.has(candidate)) continue;
    reached.add(candidate);
    queue.push(...connections.get(candidate));
  }
  return nodes.map(node => ({ id: node.id, connected: reached.has(node.id) }));
}

export function checkSite(catalog) {
  const forward = new Map(catalog.nodes.map(({ id }) => [id, []]));
  const reverse = new Map(catalog.nodes.map(({ id }) => [id, []]));
  for (const segment of catalog.segments) {
    forward.get(segment.from).push(segment.to);
    reverse.get(segment.to).push(segment.from);
  }
  const outward = new Map(directedWalk(catalog.nodes, forward, catalog.base)
    .map(row => [row.id, row.connected]));
  const inward = new Map(directedWalk(catalog.nodes, reverse, catalog.base)
    .map(row => [row.id, row.connected]));
  const nodes = catalog.nodes.map(node => ({
    id: node.id, label: node.label, outgoing: forward.get(node.id).length,
    entering: reverse.get(node.id).length, fromBase: outward.get(node.id), toBase: inward.get(node.id),
  }));
  const plots = catalog.plots.map(item => ({
    id: item.id, node: item.node, label: item.label,
    fromBase: outward.get(item.node), toBase: inward.get(item.node),
  }));
  return {
    nodes, plots,
    disconnectedPlots: plots.filter(item => !item.fromBase || !item.toBase).map(item => item.id),
    waitingNodes: catalog.nodes.filter(item => item.wait).length,
  };
}
