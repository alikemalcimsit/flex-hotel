import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '@prisma/client';
import { DATA_INVENTORY, NOT_PERSONAL_FIELDS, RETENTION_KEYS } from '@hotelos/hotel-contracts';
import { RETENTION_STEPS } from './retention.js';

/** Adı bunlardan biri olan alan büyük ihtimalle bir kişiyi anlatır. */
const PERSONAL_FIELD =
  /^(firstName|lastName|fullName|guestName|customerName|recipient|recipientName|displayName|authorName|receiverName|buyerName|payerName|contactName|captainName|supportName|foundByName|phone|customerPhone|captainPhone|email|contactEmail|ownerEmail|waiterEmail|address|addressNote|shippingAddress|iban|nationalId|idNumber|passportNo|documentMasked|birthDate|birthPlace|fatherName|motherName|vehiclePlate|signatureKey|ip|userAgent|nationality|gender|cardUid|studentNo|buyer|companions|taxNumber|buyerTaxNumber|clinicalSealed|recordingRef|disabilityDegree|cardLast4|street|residenceCountry|memberships|problemReason|jobTitle)$/;

const models = Prisma.dmmf.datamodel.models;
const fieldsOf = new Map(models.map((model) => [model.name, new Set(model.fields.map((field) => field.name))]));

describe('kişisel veri envanteri (şemadan)', () => {
  it('kişisel görünen her alan envanterde ya da gerekçesiyle istisnada', () => {
    const listed = new Set(DATA_INVENTORY.flatMap((row) => Object.entries(row.sources).flatMap(([model, fields]) => fields.map((field) => `${model}.${field}`))));
    const missing = models.flatMap((model) => (NOT_PERSONAL_FIELDS[model.name] ? [] : model.fields.filter((field) => field.kind !== 'object' && PERSONAL_FIELD.test(field.name)).map((field) => `${model.name}.${field.name}`))).filter((field) => !listed.has(field));
    assert.deepEqual(missing, [], 'Yeni kişisel alan: contracts/privacy-inventory.js dosyasına yazın ve silme kuralını ekleyin');
  });

  it('envanterdeki her tablo ve alan şemada var', () => {
    const unknown = DATA_INVENTORY.flatMap((row) => Object.entries(row.sources).flatMap(([model, fields]) => fields.filter((field) => !fieldsOf.get(model)?.has(field)).map((field) => `${model}.${field}`)));
    assert.deepEqual(unknown, []);
    assert.deepEqual(Object.keys(NOT_PERSONAL_FIELDS).filter((model) => !fieldsOf.has(model)), []);
  });

  it('ayarlanan her sürenin silme adımı var', () => {
    assert.deepEqual(Object.keys(RETENTION_STEPS), [...RETENTION_KEYS]);
    for (const [key, steps] of Object.entries(RETENTION_STEPS)) assert.ok(steps.length > 0, key);
  });
});
