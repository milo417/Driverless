// Browser entry: discovery stays synchronous; implementations load after selection.
// The legacy hid.ts/registry.ts entry retains synchronous factories for tooling.
export * from './hid-browser';
export { matchRuntimeAdapter, prepareMouseChooserSelection } from './protocols/driver-discovery';
export { loadMouseSessionFactory } from './protocols/load-mouse-driver';
export type { DeviceRuntimeState, MouseSession, RuntimeAdapterMatch, MouseSessionOptions } from './protocols/runtime';
