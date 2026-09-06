// Node's ESM loader does not understand the workerd-only cloudflare: scheme.
// Scope this substitution to tests; production builds retain the real binding.
const fixtureUrl = new URL('./cloudflare-workers.mjs', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'cloudflare:workers') {
    return { url: fixtureUrl, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
