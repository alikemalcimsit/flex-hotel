import net from 'node:net';
import { AmiStreamParser, encodeAmiAction, safeAmiKey } from '../protocols/ami.js';
import { foldToAscii, wallParts } from '../protocols/text.js';
import { defineAdapter, required } from './define.js';
import { asAdapterError, DeviceAdapterError } from './errors.js';

/**
 * Asterisk / FreePBX / Issabel santral adaptörü (modül 62), AMI üzerinden.
 *
 * Asterisk'te "misafir hattı" diye hazır bir kavram yoktur; otel durumu Asterisk'in kendi veritabanına (AstDB) yazılır ve
 * otelin arama planı (dialplan) onu okur — kılavuzda hazır kod parçası var:
 *
 * - `HOTEL/<dahili>/state` = `open` | `closed` — dış arama izni (planda okunur; `closed` ise yalnız iç arama / resepsiyon).
 * - `HOTEL/<dahili>/class` = 0–3 (FIAS anlamı: 0 yalnız iç, 1 şehir içi, 2 yurt içi, 3 sınırsız).
 * - `HOTEL/<dahili>/name`, `HOTEL/<dahili>/lang` — arayan adı / sesli mesaj dili için.
 * - Rahatsız etmeyin: FreePBX'in kendi anahtarı `DND/<dahili>` = `YES` (silinince kapalı).
 * - Uyandırma: `Originate` ile odanın telefonu aranır, cevaplanınca `wakeupContext` bağlamı çalışır. Zamanlamayı FlexHotel
 *   yapar (komut uyandırma saatinde gönderilir).
 *
 * Her komut için bağlanır: karşılama → Login → eylemler → Logoff. Şifre yalnız bu bağlantıda gider. Konuşma kayıtları (CDR
 * olayları) sürekli bağlantı gerektirir — bu sürümde yok (yetenek bildirilmez).
 *
 * Sahada doğrulanmalı: AMI kullanıcısının izinleri (`system,call,originate` yazma), FreePBX sürümünün DND anahtarı,
 * Originate kanal kalıbı (PJSIP / SIP / Local).
 */

const CONNECT_TIMEOUT_MS = 10_000;

/**
 * AMI oturumu: bağlanır, giriş yapar, verilen eylemleri sırayla gönderir (her biri `Response: Success` beklenir), çıkar.
 * @param {{ host: string, port: number, username: string, secret: string, timeoutMs?: number }} target
 * @param {Array<Record<string, string | number | boolean | null | undefined>>} actions `Action` ile başlayan alanlar
 * @returns {Promise<{ banner: string, responses: Array<Record<string, string>> }>}
 */
export function amiSession({ host, port, username, secret, timeoutMs = CONNECT_TIMEOUT_MS }, actions) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const parser = new AmiStreamParser();
    const plan = [{ Action: 'Login', Username: username, Secret: secret, Events: 'off' }, ...actions, { Action: 'Logoff' }];
    const responses = [];
    let step = -1;
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve({ banner: parser.banner ?? '', responses });
    };
    const timer = setTimeout(() => finish(Object.assign(new Error('Santral (AMI) zamanında cevap vermedi'), { code: 'TIMEOUT' })), timeoutMs);
    const next = () => {
      step += 1;
      if (step >= plan.length) return finish(null);
      socket.write(encodeAmiAction({ ...plan[step], ActionID: `fh-${step}` }));
    };
    socket.on('error', (error) => finish(error));
    socket.on('close', () => {
      if (step >= plan.length - 1) finish(null);
      else finish(Object.assign(new Error('Santral bağlantıyı kapattı'), { code: 'ECONNRESET' }));
    });
    socket.on('data', (chunk) => {
      const hadBanner = parser.banner !== null;
      const packets = parser.push(chunk);
      if (!hadBanner && parser.banner !== null) {
        if (!/Asterisk Call Manager/i.test(parser.banner)) return finish(new DeviceAdapterError(`Bu port AMI değil (karşılama: "${parser.banner.slice(0, 60)}")`, { code: 'AMI_BANNER' }));
        next();
      }
      for (const packet of packets) {
        if (!('Response' in packet) || packet.ActionID !== `fh-${step}`) continue;
        const action = plan[step].Action;
        if (action === 'Logoff') return finish(null);
        if (packet.Response !== 'Success') {
          const message = packet.Message || 'bilinmeyen hata';
          if (action === 'Login') return finish(new DeviceAdapterError(`AMI girişi reddedildi: ${message}`, { code: 'AMI_AUTH' }));
          // Silinecek anahtar zaten yoksa sorun değil.
          if (action === 'DBDel' && /not found|does not exist/i.test(message)) {
            responses.push(packet);
            next();
            continue;
          }
          return finish(new DeviceAdapterError(`Santral "${action}" eylemini reddetti: ${message}`, { code: 'AMI_ACTION' }));
        }
        responses.push(packet);
        next();
      }
    });
  });
}

/**
 * @param {{ config: Record<string, any>, secrets: Record<string, any>, session?: typeof amiSession }} options
 * @returns {import('./define.js').DeviceAdapter}
 */
export function createAsteriskAmiAdapter({ config, secrets, session = amiSession }) {
  const target = { host: String(config.host ?? ''), port: Number(config.port ?? 5038), username: String(config.username ?? ''), secret: String(secrets.secret ?? ''), timeoutMs: CONNECT_TIMEOUT_MS };
  const family = config.dbFamily || 'HOTEL';
  const dndFamily = config.dndFamily || 'DND';

  /** @param {Array<Record<string, any>>} actions */
  async function run(actions) {
    if (!target.host || !target.username || !target.secret) throw new DeviceAdapterError('AMI adresi, kullanıcı adı ya da şifre girilmemiş', { code: 'CONFIG' });
    try {
      return await session(target, actions);
    } catch (error) {
      throw asAdapterError(error);
    }
  }

  /** @param {Record<string, any>} payload @param {string} [key] */
  function extensionOf(payload, key = 'extension') {
    const value = String(required(payload, key));
    if (!safeAmiKey(value)) throw new DeviceAdapterError(`Dahili numarası geçersiz: ${value}`, { code: 'BAD_PAYLOAD' });
    return value;
  }

  const put = (ext, key, value) => ({ Action: 'DBPut', Family: family, Key: `${ext}/${key}`, Val: value });
  const del = (fam, key) => ({ Action: 'DBDel', Family: fam, Key: key });

  /** @param {Record<string, any>} payload @param {string} ext */
  const openActions = (payload, ext) => [
    put(ext, 'state', 'open'),
    put(ext, 'class', String(payload.lineClass ?? config.defaultLineClass ?? '3')),
    put(ext, 'name', foldToAscii(payload.guestName ?? '').slice(0, 60) || '-'),
    put(ext, 'lang', String(payload.language ?? 'tr').slice(0, 5)),
    del(dndFamily, ext),
  ];
  /** @param {string} ext */
  const closeActions = (ext) => [put(ext, 'state', 'closed'), put(ext, 'class', '0'), del(family, `${ext}/name`), del(dndFamily, ext)];

  return defineAdapter({
    capabilities: ['openLine', 'closeLine', 'moveLine', 'setDnd', 'wakeupCall'],
    async testConnection() {
      const { banner } = await run([{ Action: 'Ping' }]);
      return { message: `AMI bağlantısı başarılı: ${banner || 'Asterisk'} (${target.host}:${target.port}, kullanıcı ${target.username})` };
    },
    handlers: {
      async openLine(payload) {
        const ext = extensionOf(payload);
        await run(openActions(payload, ext));
        return { message: `Dahili ${ext} dış aramaya açıldı (sınıf ${payload.lineClass ?? config.defaultLineClass ?? '3'})` };
      },
      async closeLine(payload) {
        const ext = extensionOf(payload);
        await run(closeActions(ext));
        return { message: `Dahili ${ext} dış aramaya kapatıldı` };
      },
      async moveLine(payload) {
        const ext = extensionOf(payload);
        const previous = extensionOf(payload, 'previousExtension');
        await run([...closeActions(previous), ...openActions(payload, ext)]);
        return { message: `Hat dahili ${previous} → ${ext} taşındı` };
      },
      async setDnd(payload) {
        const ext = extensionOf(payload);
        await run([payload.enabled ? { Action: 'DBPut', Family: dndFamily, Key: ext, Val: 'YES' } : del(dndFamily, ext)]);
        return { message: `Dahili ${ext} rahatsız etmeyin ${payload.enabled ? 'açık' : 'kapalı'}` };
      },
      async wakeupCall(payload) {
        const ext = extensionOf(payload);
        const { hour, minute } = wallParts(required(payload, 'at'));
        const channel = String(config.wakeupChannel || 'Local/{ext}@from-internal').replaceAll('{ext}', ext);
        await run([
          {
            Action: 'Originate',
            Channel: channel,
            Context: config.wakeupContext || 'hotel-wakeup',
            Exten: 's',
            Priority: 1,
            CallerID: `"Uyandirma ${hour}:${minute}" <${ext}>`,
            Timeout: 45_000,
            Async: 'true',
            Variable: `HOTEL_ROOM=${payload.roomNumber ?? ext}`,
          },
        ]);
        return { message: `Dahili ${ext} uyandırma için arandı (${hour}:${minute})` };
      },
    },
  });
}
