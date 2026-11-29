import {
  dormAccessListQuerySchema,
  dormAccessScanSchema,
  dormBedOptionsQuerySchema,
  dormBedParamSchema,
  dormEnrollmentCreateSchema,
  dormEnrollmentListQuerySchema,
  dormEnrollmentPlanSchema,
  dormGuardianParamSchema,
  dormGuardianSchema,
  dormInstallmentListQuerySchema,
  dormLeaveCancelSchema,
  dormLeaveCreateSchema,
  dormLeaveListQuerySchema,
  dormMealCopyWeekSchema,
  dormMealUpsertSchema,
  dormMealWeekQuerySchema,
  dormParamSchema,
  dormRollCallQuerySchema,
  dormRoomBedsSchema,
  dormRoomCreateSchema,
  dormRoomListQuerySchema,
  dormRoomUpdateSchema,
  dormSettingsSchema,
  dormStudentCreateSchema,
  dormStudentListQuerySchema,
  dormStudentUpdateSchema,
  dormTermCreateSchema,
  dormTermListQuerySchema,
  dormTermStatusSchema,
  dormTermUpdateSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requireAnyPermission, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as access from './access.js';
import * as enrollments from './enrollments.js';
import { listInstallments } from './installments.js';
import * as leaves from './leaves.js';
import * as meals from './meals.js';
import * as rooms from './rooms.js';
import * as settings from './settings.js';
import * as students from './students.js';
import * as terms from './terms.js';

/**
 * Öğrenci yurdu — personel route'ları (modül 65), `/dormitory` altında. Her uç tesisin türünü denetler (yurt değilse
 * 409 `NOT_DORMITORY`).
 *
 * - `dormitory.view`: öğrenciler, kayıtlar, taksit durumu, yoklama, giriş-çıkış kaydı, izinler, odalar, dönemler.
 * - `dormitory.enroll`: öğrenci kartı ve veli, dönemlik kayıt, taksit planı, izin.
 * - `dormitory.access`: kapıda kart okutma / elle giriş-çıkış.
 * - `dormitory.manage`: oda ve yataklar, dönem ve ücretler, indirim (kayıtta), ayar.
 * - `dormitory.meals`: yemek listesini düzenleme (görmek için `view` ya da `meals`).
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function dormitoryRoutes(app) {
  const guard = (permission) => ({ preValidation: [withHotelContext, requirePermission(permission)] });
  const view = guard(PERMISSIONS.DORM_VIEW);
  const enroll = guard(PERMISSIONS.DORM_ENROLL);
  const gate = guard(PERMISSIONS.DORM_ACCESS);
  const manage = guard(PERMISSIONS.DORM_MANAGE);
  const mealsEdit = guard(PERMISSIONS.DORM_MEALS);
  const mealsView = { preValidation: [withHotelContext, requireAnyPermission(PERMISSIONS.DORM_VIEW, PERMISSIONS.DORM_MEALS)] };
  const ok = (data) => ({ success: true, data });
  const created = (reply, data) => reply.status(201).send(ok(data));

  /* ── Odalar ve yataklar ── */
  app.get('/rooms', { ...view, schema: { querystring: dormRoomListQuerySchema } }, async (req) => ok(await rooms.listDormRooms(req.hotelId, req.query)));
  app.get('/rooms/:id', { ...view, schema: { params: dormParamSchema } }, async (req) => ok(await rooms.getDormRoom(req.hotelId, req.params.id)));
  app.post('/rooms', { ...manage, schema: { body: dormRoomCreateSchema } }, async (req, reply) => created(reply, await rooms.createDormRoom(req.hotelId, req.body)));
  app.patch('/rooms/:id', { ...manage, schema: { params: dormParamSchema, body: dormRoomUpdateSchema } }, async (req) => ok(await rooms.updateDormRoom(req.hotelId, req.params.id, req.body)));
  app.delete('/rooms/:id', { ...manage, schema: { params: dormParamSchema } }, async (req) => {
    await rooms.deleteDormRoom(req.hotelId, req.params.id);
    return ok({ deleted: true });
  });
  app.post('/rooms/:id/beds', { ...manage, schema: { params: dormParamSchema, body: dormRoomBedsSchema } }, async (req) => ok(await rooms.addDormBeds(req.hotelId, req.params.id, req.body)));
  app.delete('/rooms/:id/beds/:bedId', { ...manage, schema: { params: dormBedParamSchema } }, async (req) => ok(await rooms.removeDormBed(req.hotelId, req.params.id, req.params.bedId)));

  /* ── Öğrenciler ve veliler ── */
  app.get('/students', { ...view, schema: { querystring: dormStudentListQuerySchema } }, async (req) => ok(await students.listDormStudents(req.hotelId, req.query)));
  app.get('/students/:id', { ...view, schema: { params: dormParamSchema } }, async (req) => ok(await students.getDormStudent(req.hotelId, req.params.id)));
  app.post('/students', { ...enroll, schema: { body: dormStudentCreateSchema } }, async (req, reply) => created(reply, await students.createDormStudent(req.hotelId, req.body)));
  app.patch('/students/:id', { ...enroll, schema: { params: dormParamSchema, body: dormStudentUpdateSchema } }, async (req) => ok(await students.updateDormStudent(req.hotelId, req.params.id, req.body)));
  app.post('/students/:id/guardians', { ...enroll, schema: { params: dormParamSchema, body: dormGuardianSchema } }, async (req, reply) =>
    created(reply, await students.addGuardian(req.hotelId, req.params.id, req.body)),
  );
  app.put('/students/:id/guardians/:guardianId', { ...enroll, schema: { params: dormGuardianParamSchema, body: dormGuardianSchema } }, async (req) =>
    ok(await students.updateGuardian(req.hotelId, req.params.id, req.params.guardianId, req.body)),
  );
  app.delete('/students/:id/guardians/:guardianId', { ...enroll, schema: { params: dormGuardianParamSchema } }, async (req) =>
    ok(await students.deleteGuardian(req.hotelId, req.params.id, req.params.guardianId)),
  );

  /* ── Dönemler ── */
  app.get('/terms', { ...view, schema: { querystring: dormTermListQuerySchema } }, async (req) => ok(await terms.listTerms(req.hotelId, req.query)));
  app.get('/terms/:id', { ...view, schema: { params: dormParamSchema } }, async (req) => ok(await terms.getTerm(req.hotelId, req.params.id)));
  app.post('/terms', { ...manage, schema: { body: dormTermCreateSchema } }, async (req, reply) => created(reply, await terms.createTerm(req.hotelId, req.body)));
  app.put('/terms/:id', { ...manage, schema: { params: dormParamSchema, body: dormTermUpdateSchema } }, async (req) => ok(await terms.updateTerm(req.hotelId, req.params.id, req.body)));
  app.post('/terms/:id/status', { ...manage, schema: { params: dormParamSchema, body: dormTermStatusSchema } }, async (req) => ok(await terms.setTermStatus(req.hotelId, req.params.id, req.body)));

  /* ── Kayıtlar ve taksitler ── */
  app.get('/bed-options', { ...enroll, schema: { querystring: dormBedOptionsQuerySchema } }, async (req) => ok(await enrollments.listBedOptions(req.hotelId, req.query)));
  app.get('/enrollments', { ...view, schema: { querystring: dormEnrollmentListQuerySchema } }, async (req) => ok(await enrollments.listEnrollments(req.hotelId, req.query)));
  app.get('/enrollments/:id', { ...view, schema: { params: dormParamSchema } }, async (req) => ok(await enrollments.getEnrollment(req.hotelId, req.params.id)));
  app.post('/enrollments', { ...enroll, schema: { body: dormEnrollmentCreateSchema } }, async (req, reply) => {
    const canDiscount = req.auth.permissions.includes(PERMISSIONS.DORM_MANAGE);
    return created(reply, await enrollments.createEnrollment(req.hotelId, req.body, { canDiscount }));
  });
  app.put('/enrollments/:id/plan', { ...enroll, schema: { params: dormParamSchema, body: dormEnrollmentPlanSchema } }, async (req) =>
    ok(await enrollments.replanEnrollment(req.hotelId, req.params.id, req.body)),
  );
  app.get('/installments', { ...view, schema: { querystring: dormInstallmentListQuerySchema } }, async (req) => ok(await listInstallments(req.hotelId, req.query)));

  /* ── Kapı, izin, yoklama ── */
  app.post('/access/scan', { ...gate, schema: { body: dormAccessScanSchema } }, async (req) =>
    ok(await access.scanAccess(req.hotelId, req.body, { method: req.body.cardUid ? 'CARD' : 'MANUAL' })),
  );
  app.get('/access', { ...view, schema: { querystring: dormAccessListQuerySchema } }, async (req) => ok(await access.listAccessLogs(req.hotelId, req.query)));
  app.get('/roll-call', { ...view, schema: { querystring: dormRollCallQuerySchema } }, async (req) => ok(await leaves.rollCall(req.hotelId, req.query)));
  app.get('/leaves', { ...view, schema: { querystring: dormLeaveListQuerySchema } }, async (req) => ok(await leaves.listLeaves(req.hotelId, req.query)));
  app.post('/leaves', { ...enroll, schema: { body: dormLeaveCreateSchema } }, async (req, reply) => created(reply, await leaves.createLeave(req.hotelId, req.body)));
  app.post('/leaves/:id/cancel', { ...enroll, schema: { params: dormParamSchema, body: dormLeaveCancelSchema } }, async (req) => ok(await leaves.cancelLeave(req.hotelId, req.params.id, req.body)));

  /* ── Yemek listesi ── */
  app.get('/meals', { ...mealsView, schema: { querystring: dormMealWeekQuerySchema } }, async (req) => ok(await meals.getMealWeek(req.hotelId, req.query)));
  app.put('/meals', { ...mealsEdit, schema: { body: dormMealUpsertSchema } }, async (req) => ok(await meals.upsertMeal(req.hotelId, req.body)));
  app.post('/meals/copy-week', { ...mealsEdit, schema: { body: dormMealCopyWeekSchema } }, async (req) => ok(await meals.copyMealWeek(req.hotelId, req.body)));

  /* ── Ayar ── */
  app.get('/settings', view, async (req) => ok(await settings.getDormSettings(req.hotelId)));
  app.put('/settings', { ...manage, schema: { body: dormSettingsSchema } }, async (req) => ok(await settings.saveDormSettings(req.hotelId, req.body)));
}
