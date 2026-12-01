/**
 * The phone pickup door (ADR-0035; the contract is pickupContracts.ts, every rule there). BUILDER W1 owns this file after the
 * pre-pass. THIS PRE-PASS STUB BINDS NOTHING: open() refuses with 501 pickup_not_built after the owner check, list() is empty,
 * listening() is null, stop() resolves. Nothing here listens on any port until W1's door replaces it.
 */
import { EventEmitter } from 'node:events';
import os from 'node:os';
import { candidateAddresses } from './dropNet.ts';
import { pickupError, pickupOwner, type PickupDoor, type PickupDoorDeps } from './pickupContracts.ts';

export function createPickupDoor(deps: PickupDoorDeps): PickupDoor {
  const events = new EventEmitter();
  const interfaces = deps.interfaces ?? (() => os.networkInterfaces());
  const preferred = deps.preferredAddress ?? (() => null);
  return {
    events,
    addresses: () => candidateAddresses(interfaces(), deps.admitAddresses, preferred()),
    async open(by) { pickupOwner(by); throw pickupError('notBuilt'); },
    list: () => [],
    close() { throw pickupError('notFound'); },
    listening: () => null,
    async stop() { /* nothing is bound */ },
  };
}
