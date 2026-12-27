/**
 * Bellekte üretilmiş PDF'i yollar. Belgeler kayıt değiştikçe değişir ve kişisel bilgi taşır: her istekte
 * yeniden üretilir, hiçbir ara katmanda saklanmaz.
 *
 * @param {import('fastify').FastifyReply} reply
 * @param {{ buffer: Buffer, fileName: string }} file
 */
export const sendPdf = (reply, { buffer, fileName }) =>
  reply
    .header('Content-Type', 'application/pdf')
    .header('Content-Length', buffer.length)
    .header('Content-Disposition', `inline; filename="${fileName}"`)
    .header('Cache-Control', 'private, no-store')
    .send(buffer);
