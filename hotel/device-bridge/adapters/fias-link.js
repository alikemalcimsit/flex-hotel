import { EventEmitter } from 'node:events';
import net from 'node:net';
import { encodeFiasRecord, fiasDate, fiasTime, FiasStreamParser, frameFiasRecord, parseFiasRecord, splitFieldList } from '../protocols/fias.js';
import { localWallNow } from '../protocols/text.js';
import { DeviceAdapterError } from './errors.js';

/**
 * FIAS bağlantısı — otel yazılımı (PMS) tarafı (modül 62).
 *
 * Spesifikasyona göre (bölüm 7 "Client/Server") Oracle arayüz programı **TCP sunucusudur**; kilit / santral sistemi ona
 * istemci olarak bağlanır ve tek bağlantıyı açık tutar. Köprü burada Oracle arayüzünün yerini alır: yapılandırılan portu
 * dinler, karşı sistem ("Fidelio / Opera'ya bağlan" diye ayarlanır) bağlanınca el sıkışmayı başlatır:
 *
 * 1. Biz → `LS|DA..|TI..|` (Link Start)
 * 2. Karşı sistem → `LD|...|IFDL|` (Link Description; IF = arayüz ailesi: DL kilit, PB santral)
 * 3. Karşı sistem → bir ya da daha çok `LR|RIxx|FLxxxx|` (hangi kayıtları hangi alanlarla istediği)
 * 4. Karşı sistem → `LA|...` ; biz → `LA|DA..|TI..|` — bağlantı etkin.
 *
 * Etkin bağlantıda gönderilen her kayıt karşı sistemin LR'de istediği alanlarla süzülür; LR'de hiç istenmeyen kayıt
 * gönderilmez (kalıcı hata: karşı sistemin yapılandırması o işlemi desteklemiyor). Cevap bekleyen istekler (KR → KA,
 * KZ → KZ) sırayla gider: aynı anda tek açık istek (cevabı isteğe bağlamanın en güvenli yolu).
 *
 * Yeni bir istemci bağlanırsa eskisi kapatılır (spesifikasyon: "son bağlanan kazanır"). Karşı sistemden `LE` gelirse
 * bağlantı etkin değildir; yeniden `LA` gelince etkinleşir.
 */

const DEFAULT_ANSWER_TIMEOUT_MS = 60_000;

export class FiasLink extends EventEmitter {
  /**
   * @param {{ port: number, host?: string, answerTimeoutMs?: number, logger?: { info?: Function, warn?: Function },
   *   now?: () => string }} options `now`: yerel duvar saati (test için)
   */
  constructor({ port, host = '0.0.0.0', answerTimeoutMs = DEFAULT_ANSWER_TIMEOUT_MS, logger, now = () => localWallNow() }) {
    super();
    this.port = port;
    this.host = host;
    this.answerTimeoutMs = answerTimeoutMs;
    this.logger = logger;
    this.now = now;
    /** @type {net.Server | null} */
    this.server = null;
    /** @type {net.Socket | null} */
    this.socket = null;
    /** @type {'OFFLINE' | 'HANDSHAKE' | 'ACTIVE'} */
    this.state = 'OFFLINE';
    /** @type {Map<string, string[]>} kayıt kimliği → istenen alanlar */
    this.linkRecords = new Map();
    /** @type {{ version?: string, family?: string }} */
    this.vendor = {};
    /** @type {{ answerId: string, resolve: Function, reject: Function, timer: NodeJS.Timeout } | null} */
    this.pending = null;
    this.queue = Promise.resolve();
  }

  /** Dinlemeye başlar. Gerçek port (0 verildiyse işletim sisteminin seçtiği) döner. */
  start() {
    if (this.server) return Promise.resolve(this.address());
    return new Promise((resolve, reject) => {
      const server = net.createServer((socket) => this.accept(socket));
      server.once('error', reject);
      server.listen(this.port, this.host, () => {
        server.off('error', reject);
        server.on('error', (error) => this.logger?.warn?.({ err: error }, 'FIAS sunucusu hatası'));
        this.server = server;
        resolve(this.address());
      });
    });
  }

  address() {
    const address = this.server?.address();
    return typeof address === 'object' && address ? address.port : this.port;
  }

  async stop() {
    this.failPending(new DeviceAdapterError('FIAS bağlantısı kapatıldı', { code: 'FIAS_LINK_DOWN', retryable: true }));
    this.socket?.destroy();
    this.socket = null;
    this.setState('OFFLINE');
    const server = this.server;
    this.server = null;
    if (server) await new Promise((resolve) => server.close(() => resolve(undefined)));
  }

  /** @returns {{ status: 'ONLINE' | 'OFFLINE', message: string }} */
  status() {
    if (this.state === 'ACTIVE') return { status: 'ONLINE', message: `FIAS bağlantısı etkin${this.vendor.family ? ` (arayüz ${this.vendor.family}${this.vendor.version ? `, sürüm ${this.vendor.version}` : ''})` : ''}` };
    if (this.state === 'HANDSHAKE') return { status: 'OFFLINE', message: 'Karşı sistem bağlandı, el sıkışma (LD / LR / LA) bekleniyor' };
    return { status: 'OFFLINE', message: this.server ? `Port ${this.address()} dinleniyor; kilit / santral sistemi henüz bağlanmadı` : 'FIAS sunucusu başlatılmadı' };
  }

  /** @param {'OFFLINE' | 'HANDSHAKE' | 'ACTIVE'} next */
  setState(next) {
    if (this.state === next) return;
    this.state = next;
    this.emit('status', this.status());
  }

  /** @param {net.Socket} socket */
  accept(socket) {
    if (this.socket) {
      this.failPending(new DeviceAdapterError('Karşı sistem yeniden bağlandı; istek yarıda kaldı', { code: 'FIAS_RECONNECT', retryable: true }));
      this.socket.destroy();
    }
    this.socket = socket;
    this.linkRecords = new Map();
    this.vendor = {};
    socket.setKeepAlive(true, 30_000);
    const parser = new FiasStreamParser();
    socket.on('data', (chunk) => {
      for (const record of parser.push(chunk)) this.receive(record);
    });
    socket.on('error', (error) => this.logger?.warn?.({ err: error }, 'FIAS soket hatası'));
    socket.on('close', () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.failPending(new DeviceAdapterError('Karşı sistemle bağlantı koptu', { code: 'FIAS_LINK_DOWN', retryable: true }));
      this.setState('OFFLINE');
    });
    this.setState('HANDSHAKE');
    this.write('LS', [['DA', fiasDate(this.now())], ['TI', fiasTime(this.now())]]);
  }

  /** @param {string} text */
  receive(text) {
    const record = parseFiasRecord(text);
    switch (record.id) {
      case 'LD':
        this.vendor = { version: record.fields['V#'], family: record.fields.IF };
        this.linkRecords = new Map();
        return;
      case 'LR':
        if (record.fields.RI) this.linkRecords.set(record.fields.RI, splitFieldList(record.fields.FL ?? ''));
        return;
      case 'LA':
        if (this.state !== 'ACTIVE') {
          this.write('LA', [['DA', fiasDate(this.now())], ['TI', fiasTime(this.now())]]);
          this.setState('ACTIVE');
        }
        return;
      case 'LE':
        this.failPending(new DeviceAdapterError('Karşı sistem bağlantıyı sonlandırdı (LE)', { code: 'FIAS_LINK_DOWN', retryable: true }));
        this.setState('HANDSHAKE');
        return;
      default:
        break;
    }
    if (this.pending && record.id === this.pending.answerId) {
      const { resolve, timer } = this.pending;
      clearTimeout(timer);
      this.pending = null;
      resolve(record);
      return;
    }
    this.emit('record', record);
  }

  /** @param {string} recordId @param {Array<[string, unknown]>} fields */
  write(recordId, fields) {
    if (!this.socket) return false;
    this.socket.write(frameFiasRecord(encodeFiasRecord(recordId, fields)));
    return true;
  }

  /** Karşı sistem bu kaydı istedi mi (LR)? @param {string} recordId */
  wants(recordId) {
    return this.linkRecords.has(recordId);
  }

  /** Karşı sistem bu kayıtta bu alanı istedi mi? @param {string} recordId @param {string} fieldId */
  wantsField(recordId, fieldId) {
    return Boolean(this.linkRecords.get(recordId)?.includes(fieldId));
  }

  /** Etkin bağlantıyı ve kaydın istendiğini denetler. @param {string} recordId */
  assertReady(recordId) {
    if (this.state !== 'ACTIVE') {
      throw new DeviceAdapterError(this.status().message, { code: 'FIAS_LINK_DOWN', retryable: true });
    }
    if (!this.wants(recordId)) {
      throw new DeviceAdapterError(`Karşı sistem ${recordId} kaydını istemedi (Link Record); bu işlem o sistemin FIAS ayarında kapalı`, { code: 'FIAS_NOT_REQUESTED' });
    }
  }

  /**
   * Cevapsız kayıt gönderir (GI, GO, GC, RE, WR…): alanlar karşı sistemin LR'sine göre süzülür.
   * @param {string} recordId @param {Array<[string, unknown]>} fields
   */
  send(recordId, fields) {
    this.assertReady(recordId);
    const wanted = this.linkRecords.get(recordId) ?? [];
    this.write(recordId, fields.filter(([id]) => wanted.includes(id)));
  }

  /**
   * Cevap bekleyen istek (KR / KD / KM → KA, KZ → KZ). İstekler sıraya girer: aynı anda tek açık istek.
   * @param {string} recordId @param {Array<[string, unknown]>} fields @param {string} answerId
   * @returns {Promise<{ id: string, fields: Record<string, string>, list: Array<[string, string]> }>}
   */
  request(recordId, fields, answerId) {
    const run = () =>
      new Promise((resolve, reject) => {
        try {
          this.assertReady(recordId);
        } catch (error) {
          reject(error);
          return;
        }
        const timer = setTimeout(() => {
          this.pending = null;
          reject(new DeviceAdapterError(`Karşı sistem ${Math.round(this.answerTimeoutMs / 1000)} sn içinde cevap vermedi (${answerId})`, { code: 'FIAS_TIMEOUT', retryable: true }));
        }, this.answerTimeoutMs);
        this.pending = { answerId, resolve, reject, timer };
        const wanted = this.linkRecords.get(recordId) ?? [];
        this.write(recordId, fields.filter(([id]) => wanted.includes(id)));
      });
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** @param {Error} error */
  failPending(error) {
    if (!this.pending) return;
    const { reject, timer } = this.pending;
    clearTimeout(timer);
    this.pending = null;
    reject(error);
  }
}
