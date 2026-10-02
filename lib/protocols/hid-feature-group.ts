import type { HidDevice } from '../hid';

interface FeatureInterface extends HidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: BufferSource): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
}
const MEMBERS = new WeakMap<HidDevice, readonly HidDevice[]>();
interface FeatureGroup {
  group: HidDevice;
  routes: ReadonlyMap<number, HidDevice>;
}
const GROUPS = new WeakMap<HidDevice, FeatureGroup[]>();

/** Only use interfaces returned together by one requestDevice chooser action.
 * Chromium groups that result by physical_device_id; getDevices() does not.
 */
export function groupSelectedFeatureInterfaces(
  selected: readonly HidDevice[],
  routes: ReadonlyMap<number, HidDevice>
): HidDevice {
  const members = [...new Set(routes.values())] as FeatureInterface[];
  if (
    members.length < 2 ||
    members.some(
      device =>
        !selected.includes(device) ||
        device.vendorId !== members[0].vendorId ||
        device.productId !== members[0].productId ||
        !['open', 'close', 'sendFeatureReport', 'receiveFeatureReport'].every(
          key => typeof device[key as keyof FeatureInterface] === 'function'
        )
    )
  )
    throw new Error('Invalid selected HID interface group.');
  const routing = new Map(routes) as Map<number, FeatureInterface>;
  // Repeated chooser actions can return these same browser interface objects.
  // Preserve the wrapper identity used by session ownership and failed-close
  // retention, even when the chooser or report routes use a different order.
  const existing = GROUPS.get(members[0])?.find(
    entry =>
      entry.routes.size === routing.size &&
      [...routing].every(([id, device]) => entry.routes.get(id) === device)
  );
  if (existing) return existing.group;
  const { vendorId, productId, productName } = members[0];
  const group: FeatureInterface = {
    vendorId,
    productId,
    productName,
    get collections() {
      if (
        members.some(
          device =>
            device.vendorId !== vendorId ||
            device.productId !== productId ||
            !Array.isArray(device.collections)
        )
      )
        return [];
      if (
        [...routing].some(
          ([id, owner]) =>
            !owner.collections.some(collection =>
              collection?.featureReports?.some(report => report?.reportId === id)
            )
        )
      )
        return [];
      return members.flatMap(device => device.collections);
    },
    get opened() {
      return members.some(device => device.opened);
    },
    async open() {
      if (members.some(device => device.opened))
        throw new Error('A configuration interface is already open.');
      const started: FeatureInterface[] = [];
      try {
        for (const device of members) {
          started.push(device);
          await device.open();
        }
      } catch (error) {
        await Promise.allSettled(started.filter(device => device.opened).map(device => device.close()));
        throw error;
      }
    },
    async close() {
      const results = await Promise.allSettled(
        members.filter(device => device.opened).map(device => device.close())
      );
      const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
      if (errors.length)
        throw new AggregateError(errors, 'Some configuration interfaces could not be closed.');
    },
    async sendFeatureReport(id, data) {
      const owner = routing.get(id);
      if (!owner || !owner.opened)
        throw new Error('No open configuration interface owns this Feature report.');
      await owner.sendFeatureReport(id, data);
    },
    async receiveFeatureReport(id) {
      const owner = routing.get(id);
      if (!owner || !owner.opened)
        throw new Error('No open configuration interface owns this Feature report.');
      return owner.receiveFeatureReport(id);
    },
    async forget() {
      await members[0].forget?.();
    }
  };
  MEMBERS.set(group, members);
  const entry = { group, routes: routing };
  for (const member of members) {
    const groups = GROUPS.get(member) ?? [];
    groups.push(entry);
    GROUPS.set(member, groups);
  }
  return group;
}

export function hidDeviceIncludes(selected: HidDevice | null | undefined, device: HidDevice): boolean {
  return selected === device || (!!selected && (MEMBERS.get(selected)?.includes(device) ?? false));
}
