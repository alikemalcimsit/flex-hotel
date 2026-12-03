import {
  clinicAppointmentCreateSchema,
  clinicAppointmentListQuerySchema,
  clinicAppointmentStatusSchema,
  clinicAppointmentUpdateSchema,
  clinicAvailabilityQuerySchema,
  clinicCalendarQuerySchema,
  clinicClinicalSchema,
  clinicConsentSchema,
  clinicConsentWithdrawSchema,
  clinicDeviceSchema,
  clinicDoctorSchema,
  clinicExceptionSchema,
  clinicIdParamsSchema,
  clinicNoteSchema,
  clinicPatientCreateSchema,
  clinicPatientListQuerySchema,
  clinicPatientUpdateSchema,
  clinicPlanActionSchema,
  clinicPlanCancelSchema,
  clinicPlanListQuerySchema,
  clinicPlanSchema,
  clinicServiceSchema,
  clinicSettingsSchema,
  clinicSpecialtySchema,
  clinicTourismSchema,
  clinicTransferSchema,
  clinicTransferStatusSchema,
} from '@hotelos/hotel-contracts';
import { PERMISSIONS, requireAnyPermission, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import * as appointments from './appointments.js';
import * as patients from './patients.js';
import * as plans from './plans.js';
import * as setup from './setup.js';

/**
 * Klinik — personel route'ları (modül 68), `/clinic` altında. Her uç tesisin türünü denetler (klinik değilse 409 `NOT_CLINIC`).
 *
 * - `clinic.view`: takvim, boş saat, randevular, hastaların idari kartı (onay durumu, hesaplar), planlar, tanımlar, ayar.
 * - `clinic.schedule`: randevu aç / taşı / durum; hasta kartı (idari) ve KVKK onayı; plan kabulü / iptali, seans "yapıldı",
 *   sağlık turizmi paketi, transfer; hekim izni / ek çalışma.
 * - `clinic.clinical`: klinik veri (alerji, ilaç, kronik hastalık, muayene notu) okuma / yazma — her okuma erişim izine;
 *   tedavi planı hazırlama ve teklif.
 * - `clinic.manage`: hizmet, hekim + çalışma saati, uzmanlık, cihaz, ayar (KVKK metni, saklama süresi), veri imhası.
 *
 * Depozito / ödeme çekirdeğin ödeme ucuyla (`/payments/stays/:reservationId`, `payment.receive`), folyo ve fatura
 * çekirdeğin ekranlarında (16 / 17 aynen).
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function clinicRoutes(app) {
  const guard = (permission) => ({ preValidation: [withHotelContext, requirePermission(permission)] });
  const view = guard(PERMISSIONS.CLINIC_VIEW);
  const schedule = guard(PERMISSIONS.CLINIC_SCHEDULE);
  const clinical = guard(PERMISSIONS.CLINIC_CLINICAL);
  const manage = guard(PERMISSIONS.CLINIC_MANAGE);
  const scheduleOrManage = { preValidation: [withHotelContext, requireAnyPermission(PERMISSIONS.CLINIC_SCHEDULE, PERMISSIONS.CLINIC_MANAGE)] };
  const clinicalOrManage = { preValidation: [withHotelContext, requireAnyPermission(PERMISSIONS.CLINIC_CLINICAL, PERMISSIONS.CLINIC_MANAGE)] };
  const ok = (data) => ({ success: true, data });
  const created = (reply, data) => reply.status(201).send(ok(data));
  const params = clinicIdParamsSchema;
  const who = (req) => ({ userId: req.auth?.userId ?? null });

  /* ── Ayar ve tanımlar ── */
  app.get('/settings', view, async (req) => ok(await setup.getClinicSettings(req.hotelId)));
  app.put('/settings', { ...manage, schema: { body: clinicSettingsSchema } }, async (req) => ok(await setup.saveClinicSettings(req.hotelId, req.body)));
  app.get('/setup', view, async (req) => ok(await setup.getClinicSetup(req.hotelId)));
  app.post('/specialties', { ...manage, schema: { body: clinicSpecialtySchema } }, async (req, reply) => created(reply, await setup.specialties.create(req.hotelId, req.body)));
  app.put('/specialties/:id', { ...manage, schema: { params, body: clinicSpecialtySchema } }, async (req) => ok(await setup.specialties.update(req.hotelId, req.params.id, req.body)));
  app.post('/devices', { ...manage, schema: { body: clinicDeviceSchema } }, async (req, reply) => created(reply, await setup.devices.create(req.hotelId, req.body)));
  app.put('/devices/:id', { ...manage, schema: { params, body: clinicDeviceSchema } }, async (req) => ok(await setup.devices.update(req.hotelId, req.params.id, req.body)));
  app.post('/doctors', { ...manage, schema: { body: clinicDoctorSchema } }, async (req, reply) => created(reply, await setup.createDoctor(req.hotelId, req.body)));
  app.put('/doctors/:id', { ...manage, schema: { params, body: clinicDoctorSchema } }, async (req) => ok(await setup.updateDoctor(req.hotelId, req.params.id, req.body)));
  app.get('/doctors/:id/exceptions', { ...view, schema: { params } }, async (req) => ok(await setup.listExceptions(req.hotelId, req.params.id, { from: req.query?.from, to: req.query?.to })));
  app.post('/doctors/:id/exceptions', { ...scheduleOrManage, schema: { params, body: clinicExceptionSchema } }, async (req, reply) => created(reply, await setup.createException(req.hotelId, req.params.id, req.body)));
  app.delete('/exceptions/:id', { ...scheduleOrManage, schema: { params } }, async (req) => ok(await setup.deleteException(req.hotelId, req.params.id)));
  app.post('/services', { ...manage, schema: { body: clinicServiceSchema } }, async (req, reply) => created(reply, await setup.createService(req.hotelId, req.body)));
  app.put('/services/:id', { ...manage, schema: { params, body: clinicServiceSchema } }, async (req) => ok(await setup.updateService(req.hotelId, req.params.id, req.body)));

  /* ── Takvim ve randevu ── */
  app.get('/calendar', { ...view, schema: { querystring: clinicCalendarQuerySchema } }, async (req) => ok(await appointments.getCalendar(req.hotelId, req.query)));
  app.get('/availability', { ...view, schema: { querystring: clinicAvailabilityQuerySchema } }, async (req) => ok(await appointments.availability(req.hotelId, req.query)));
  app.get('/appointments', { ...view, schema: { querystring: clinicAppointmentListQuerySchema } }, async (req) => ok(await appointments.listAppointments(req.hotelId, req.query)));
  app.get('/appointments/:id', { ...view, schema: { params } }, async (req) => ok(await appointments.getAppointment(req.hotelId, req.params.id)));
  app.post('/appointments', { ...schedule, schema: { body: clinicAppointmentCreateSchema } }, async (req, reply) => {
    const result = await appointments.createAppointment(req.hotelId, req.body, { logger: req.log });
    return reply.status(result.created ? 201 : 200).send(ok(result));
  });
  app.put('/appointments/:id', { ...schedule, schema: { params, body: clinicAppointmentUpdateSchema } }, async (req) => ok(await appointments.updateAppointment(req.hotelId, req.params.id, req.body, { logger: req.log })));
  app.post('/appointments/:id/status', { ...schedule, schema: { params, body: clinicAppointmentStatusSchema } }, async (req) => ok(await appointments.changeAppointmentStatus(req.hotelId, req.params.id, req.body)));

  /* ── Hasta (idari) ve KVKK onayı ── */
  app.get('/patients', { ...view, schema: { querystring: clinicPatientListQuerySchema } }, async (req) => ok(await patients.listPatients(req.hotelId, req.query)));
  app.post('/patients', { ...schedule, schema: { body: clinicPatientCreateSchema } }, async (req, reply) => {
    const result = await patients.createPatient(req.hotelId, req.body);
    return reply.status(result.created ? 201 : 200).send(ok(result));
  });
  app.get('/patients/:id', { ...view, schema: { params } }, async (req) => ok(await patients.getPatient(req.hotelId, req.params.id)));
  app.put('/patients/:id', { ...schedule, schema: { params, body: clinicPatientUpdateSchema } }, async (req) => ok(await patients.updatePatient(req.hotelId, req.params.id, req.body)));
  app.post('/patients/:id/consents', { ...schedule, schema: { params, body: clinicConsentSchema } }, async (req) => ok(await patients.recordConsent(req.hotelId, req.params.id, req.body)));
  app.post('/patients/:id/consents/withdraw', { ...schedule, schema: { params, body: clinicConsentWithdrawSchema } }, async (req) => ok(await patients.withdrawConsent(req.hotelId, req.params.id, req.body)));

  /* ── Klinik veri (özel nitelikli; her okuma erişim izine) ── */
  app.get('/patients/:id/clinical', { ...clinical, schema: { params } }, async (req) => ok(await patients.getClinical(req.hotelId, req.params.id, who(req))));
  app.put('/patients/:id/clinical', { ...clinical, schema: { params, body: clinicClinicalSchema } }, async (req) => ok(await patients.updateClinical(req.hotelId, req.params.id, req.body, who(req))));
  app.post('/patients/:id/notes', { ...clinical, schema: { params, body: clinicNoteSchema } }, async (req, reply) => created(reply, await patients.addNote(req.hotelId, req.params.id, req.body, who(req))));
  app.get('/patients/:id/access-log', { ...clinicalOrManage, schema: { params } }, async (req) => ok(await patients.listAccessLog(req.hotelId, req.params.id)));
  app.get('/retention', manage, async (req) => ok(await patients.retentionDue(req.hotelId)));
  app.post('/retention/purge', manage, async (req) => ok(await patients.purgeExpired(req.hotelId, who(req))));

  /* ── Tedavi planı, seans, sağlık turizmi ── */
  app.get('/plans', { ...view, schema: { querystring: clinicPlanListQuerySchema } }, async (req) => ok(await plans.listPlans(req.hotelId, req.query)));
  app.get('/plans/:id', { ...view, schema: { params } }, async (req) => ok(await plans.getPlan(req.hotelId, req.params.id)));
  app.post('/plans', { ...clinical, schema: { body: clinicPlanSchema } }, async (req, reply) => created(reply, await plans.createPlan(req.hotelId, req.body)));
  app.put('/plans/:id', { ...clinical, schema: { params, body: clinicPlanSchema } }, async (req) => ok(await plans.updatePlan(req.hotelId, req.params.id, req.body)));
  app.post('/plans/:id/quote', { ...clinical, schema: { params, body: clinicPlanActionSchema } }, async (req) => ok(await plans.quotePlan(req.hotelId, req.params.id, req.body)));
  app.post('/plans/:id/accept', { ...schedule, schema: { params, body: clinicPlanActionSchema } }, async (req) => ok(await plans.acceptPlan(req.hotelId, req.params.id, req.body)));
  app.post('/plans/:id/account', { ...schedule, schema: { params } }, async (req) => ok(await plans.openPlanAccount(req.hotelId, req.params.id)));
  app.post('/plans/:id/cancel', { ...schedule, schema: { params, body: clinicPlanCancelSchema } }, async (req) => ok(await plans.cancelPlan(req.hotelId, req.params.id, req.body)));
  app.post('/plans/:id/tourism', { ...schedule, schema: { params, body: clinicTourismSchema } }, async (req) => ok(await plans.addTourism(req.hotelId, req.params.id, req.body)));
  app.post('/plans/:id/transfers', { ...schedule, schema: { params, body: clinicTransferSchema } }, async (req) => ok(await plans.addTransfer(req.hotelId, req.params.id, req.body)));
  app.post('/transfers/:id/status', { ...schedule, schema: { params, body: clinicTransferStatusSchema } }, async (req) => ok(await plans.setTransferStatus(req.hotelId, req.params.id, req.body)));
  app.post('/sessions/:id/done', { ...schedule, schema: { params } }, async (req) => ok(await plans.completeSession(req.hotelId, req.params.id)));
}
