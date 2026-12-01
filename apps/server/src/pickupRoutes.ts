/**
 * The editor's pickup routes on the main listener (ADR-0035; pickupContracts.ts §10, PICKUP_EDITOR_ROUTES). LEAD PRE-PASS lands
 * the owner check COMPLETE on every route (403 owner_required before the id, the body or the project is read), `Cache-Control:
 * no-store` on every answer of these paths, refusals included, and an honest 501 pickup_not_built after the owner check.
 * BUILDER W1 owns this file after: replace each 501 with the handler of §10; the first line of every handler stays
 * `pickupOwner(need(c, 'observe'))` and the no-store middleware stays.
 */
import { PICKUP_BUILT, pickupError, pickupOwner, type PickupApp, type PickupRouteDeps } from './pickupContracts.ts';

export function registerPickupRoutes(app: PickupApp, deps: PickupRouteDeps): void {
  const { need } = deps;
  void PICKUP_BUILT;
  const noStore = async (c: { res: Response }, next: () => Promise<void>) => { await next(); c.res.headers.set('Cache-Control', 'no-store'); };
  app.use('/api/v1/projects/:id/pickup', noStore);
  app.use('/api/v1/projects/:id/pickup/*', noStore);
  const notBuilt = (): never => { throw pickupError('notBuilt'); };
  app.post('/api/v1/projects/:id/pickup', (c) => { pickupOwner(need(c, 'observe')); return notBuilt(); });
  app.get('/api/v1/projects/:id/pickup', (c) => { pickupOwner(need(c, 'observe')); return notBuilt(); });
  app.delete('/api/v1/projects/:id/pickup/:pickupId', (c) => { pickupOwner(need(c, 'observe')); return notBuilt(); });
}
