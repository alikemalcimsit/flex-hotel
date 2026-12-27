import { dashboardWeekQuerySchema } from '@hotelos/hotel-contracts';
import { PERMISSIONS, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import { getDashboardBudget } from './budget.js';
import { getClosedSales } from './closed-sales.js';
import * as service from './service.js';

/**
 * Günlük durum ekranı route'ları (modül 13). Salt okuma; izin
 * `dashboard.view` (gelir içerdiği için ayrı izin: müdür ve muhasebe
 * varsayılan).
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function dashboardRoutes(app) {
  const view = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.DASHBOARD_VIEW)] };

  app.get('/today', view, async (request) => ({
    success: true,
    data: await service.getDashboardToday(request.hotelId),
  }));

  /** Günün ve ayın bütçe karşılaştırması (107, paket C): bütçeyi görebilene. */
  const budget = { preValidation: [withHotelContext, requirePermission(PERMISSIONS.DASHBOARD_VIEW), requirePermission(PERMISSIONS.BUDGET_VIEW)] };
  app.get('/budget', budget, async (request) => ({
    success: true,
    data: await getDashboardBudget(request.hotelId),
  }));

  /** Önümüzdeki günlerin satışa kapalı tarihleri (acente ve kanal stop-sale'i). */
  app.get('/closed-sales', view, async (request) => ({
    success: true,
    data: await getClosedSales(request.hotelId),
  }));

  app.get('/week', { ...view, schema: { querystring: dashboardWeekQuerySchema } }, async (request) => ({
    success: true,
    data: await service.getDashboardWeek(request.hotelId, request.query),
  }));
}
