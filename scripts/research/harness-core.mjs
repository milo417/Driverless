// Small, offline component runner. Components own capabilities; the runner owns order and events.
export function orderComponents(components) {
  const byId = new Map(),
    ordered = [],
    visiting = new Set(),
    visited = new Set();
  for (const component of components) {
    if (
      !/^[a-z][a-z0-9-]*$/.test(component.id ?? '') ||
      typeof component.run !== 'function' ||
      byId.has(component.id)
    )
      throw new Error('Invalid or duplicate research component');
    byId.set(component.id, component);
  }
  function visit(id) {
    if (visited.has(id)) return;
    const component = byId.get(id);
    if (!component) throw new Error(`Missing component dependency: ${id}`);
    if (visiting.has(id)) throw new Error(`Research component dependency cycle: ${id}`);
    visiting.add(id);
    for (const dependency of component.requires ?? []) visit(dependency);
    visiting.delete(id);
    visited.add(id);
    ordered.push(component);
  }
  for (const id of byId.keys()) visit(id);
  return ordered;
}

export async function runComponents(components, { onEvent = async () => {} } = {}) {
  const ordered = orderComponents(components),
    results = {};
  let sequence = 0;
  const emit = async event => onEvent({ sequence: ++sequence, ...event });
  for (const component of ordered) {
    const blockedBy = (component.requires ?? []).filter(id => results[id].status !== 'passed');
    if (blockedBy.length) {
      results[component.id] = { status: 'blocked', blockedBy };
      await emit({ type: 'component/blocked', component: component.id, blockedBy });
      continue;
    }
    if (component.unavailable) {
      results[component.id] = { status: 'not-implemented', reason: component.unavailable };
      await emit({ type: 'component/result', component: component.id, ...results[component.id] });
      continue;
    }
    await emit({ type: 'component/start', component: component.id });
    let result;
    try {
      const value = await component.run(
        Object.fromEntries((component.requires ?? []).map(id => [id, structuredClone(results[id].value)]))
      );
      // Recorded results must be replayable data, not live resources or hidden closures.
      result = { status: 'passed', value: JSON.parse(JSON.stringify(value ?? null)) };
    } catch (error) {
      result = { status: 'failed', error: error instanceof Error ? error.message : String(error) };
    }
    results[component.id] = result;
    await emit({ type: 'component/result', component: component.id, ...result });
  }
  return results;
}

export function summarizeChecks(results) {
  const entries = Object.entries(results);
  return {
    checksPassed: entries.length > 0 && entries.every(([, result]) => result.status === 'passed'),
    hasFailures: entries.some(([, result]) => result.status === 'failed' || result.status === 'blocked'),
    incomplete: entries.filter(([, result]) => result.status !== 'passed').map(([id]) => id)
  };
}
