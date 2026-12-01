/**
 * The editor's pickup routes on the main listener (ADR-0035; pickupContracts.ts §10, PICKUP_EDITOR_ROUTES). The owner check is
 * the FIRST line of every handler (403 owner_required before the id, the body or the project is read; an owner floor, ADR-0036
 * A23), and every answer of these paths, refusals included, carries `Cache-Control: no-store` (the GET holds the QR's url).
 * None of these is an MCP tool.
 */
import { z } from 'zod';
import { pickupError, pickupOwner, type PickupApp, type PickupRouteDeps } from './pickupContracts.ts';
import { ApiError } from './store.ts';

const OpenBody = z.object({ jobId: z.string().min(1).max(200), address: z.string().min(1).max(64) }).strict();

export function registerPickupRoutes(app: PickupApp, deps: PickupRouteDeps): void {
  const { need, store } = deps;
  const noStore = async (c: { res: Response }, next: () => Promise<void>) => { await next(); c.res.headers.set('Cache-Control', 'no-store'); };
  app.use('/api/v1/projects/:id/pickup', noStore);
  app.use('/api/v1/projects/:id/pickup/*', noStore);
  const door = () => { if (!deps.pickup) throw pickupError('listenFailed', deps.cfg.pickupPort); return deps.pickup; };
  const project = (id: string) => { if (!store.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(id)) throw new ApiError(404, 'project_not_found', `project ${id} not found`, { projectId: id }); };
  app.post('/api/v1/projects/:id/pickup', async (c) => {
    const p = pickupOwner(need(c, 'observe'));
    const d = door();
    const body = OpenBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) throw pickupError('invalidRequest');
    project(c.req.param('id'));
    const pickup = await d.open(p, c.req.param('id'), body.data.jobId, body.data.address);
    return c.json({ pickup }, 201);
  });
  app.get('/api/v1/projects/:id/pickup', (c) => {
    pickupOwner(need(c, 'observe'));
    const d = door();
    project(c.req.param('id'));
    return c.json({ pickups: d.list(c.req.param('id')), addresses: d.addresses() });
  });
  app.delete('/api/v1/projects/:id/pickup/:pickupId', (c) => {
    pickupOwner(need(c, 'observe'));
    const d = door();
    project(c.req.param('id'));
    return c.json({ pickup: d.close(c.req.param('id'), c.req.param('pickupId'), 'owner') });
  });
}
