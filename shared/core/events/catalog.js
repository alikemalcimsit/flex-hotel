import { z } from 'zod';

/**
 * Event kataloğu.
 *
 * Bir event'in adı ve gövdesi burada tanımlanmadan yayınlanamaz. Sebep:
 * event'ler modüller arası sözleşmedir — yayınlayan ile dinleyen farklı
 * zamanlarda, farklı kişiler tarafından yazılıyor. Şemasız event, iki hafta
 * sonra "bu alan neden yok" tartışmasıdır.
 *
 * `version` alanı ileriye dönük: gövde değişince eski sürüm bir süre
 * desteklenebilsin diye zarf sürümü taşıyor.
 */

const hotelScoped = z.object({ hotelId: z.string().uuid() });

/** Ayar kayıtlarının ortak kimlik gövdesi. */
const settingsEntity = hotelScoped.extend({
  id: z.string().uuid(),
  label: z.string().min(1),
});

/**
 * Event gövdeleri JSON olarak saklandığı için tarihler ISO metne indirgenir.
 * Date da kabul edilir; yayıncı her seferinde elle çevirmek zorunda kalmasın.
 */
const isoDate = z
  .union([z.string(), z.date()])
  .transform((value) => (value instanceof Date ? value.toISOString() : value))
  .refine((value) => !Number.isNaN(new Date(value).getTime()), { message: 'geçersiz tarih' });

/** Rezervasyon olaylarının ortak gövdesi (modül 4): kimlik ve envanter etkisi. */
const reservationStay = hotelScoped.extend({
  reservationId: z.string().uuid(),
  roomTypeId: z.string().uuid(),
  checkIn: isoDate,
  checkOut: isoDate,
});

/** "1234.50" / "-45.00" biçiminde tutar metni. */
const moneyText = z.string().regex(/^-?\d+(\.\d{1,2})?$/, 'tutar "1234.50" biçiminde olmalı');

/** "YYYY-MM-DD" takvim günü (otelin günü). */
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'gün "YYYY-MM-DD" biçiminde olmalı');

/** Folyo olaylarının ortak gövdesi (modül 15): hangi folyo, hangi konaklamanın. */
const folioEvent = hotelScoped.extend({
  folioId: z.string().uuid(),
  /** Müşteri hesabının folyosunda boş (`houseAccountId` dolu). */
  reservationId: z.string().uuid().nullable(),
  houseAccountId: z.string().uuid().nullable().default(null),
});

/** Ödeme olaylarının ortak gövdesi (modül 17): hangi ödeme, hangi folyoda, hangi konaklamanın ya da hesabın. */
const paymentEvent = folioEvent.extend({ paymentId: z.string().uuid() });

/**
 * Bakiyeyi değiştiren ödeme olayları: folyonun konaklaması bitmiş mi (çıkmış,
 * iptal, gelmedi). Folyo aktörü yalnızca bunlarda "bakiye sıfırlandıysa kapat"
 * işine bakar; içerideki misafirin her ödemesi için iş açmaz.
 */
const balanceChange = { stayEnded: z.boolean().default(false) };

/**
 * Dış kaynaktan (restoran siparişi, minibar tüketimi) folyoya işlenecek
 * harcama. Konaklama biliniyorsa `reservationId`; bilinmiyorsa oda (`roomId`,
 * o an odada konaklayan misafir bulunur). Tutarlar otelin para biriminde,
 * vergi dahil/hariç otelin vergi ayarına göre (kalem tipi: restoran / minibar).
 */
const externalCharge = hotelScoped
  .extend({
    reservationId: z.string().uuid().nullable().default(null),
    /** Müşteri hesabına yazılan harcama (restoran, paket B). */
    houseAccountId: z.string().uuid().nullable().default(null),
    roomId: z.string().uuid().nullable().default(null),
    /** Kaynaktaki kayıt no (adisyon, tüketim fişi) — folyoda ve denetimde görünür. */
    reference: z.string().min(1).max(60),
    items: z
      .array(
        z.object({
          description: z.string().min(1).max(200),
          unitPrice: z.string().regex(/^\d+(\.\d{1,2})?$/, 'birim fiyat "45.50" biçiminde olmalı'),
          quantity: z.number().int().min(1).max(999),
          /**
           * Vergi kategorisi; yoksa kaynağınki (restoran FNB, minibar MINIBAR…). Restoran
           * adisyonu karışık kategorili olabilir (yiyecek + perakende).
           */
          taxCategory: z.string().min(1).max(20).optional(),
        }),
      )
      .min(1)
      .max(50),
  })
  .refine((value) => Boolean(value.reservationId || value.roomId || value.houseAccountId), { message: 'konaklama, oda ya da müşteri hesabı gerekli' });

/** Onay olaylarının ortak gövdesi (modül 11). */
const approvalEvent = hotelScoped.extend({
  approvalId: z.string().uuid(),
  /** Sözleşmedeki onay türü (`APPROVAL_TYPES`). */
  type: z.string().min(1),
  /** İsteyen aktör; kişi ya da servis istediyse `null`. */
  actorName: z.string().nullable(),
});

export const EVENT_CATALOG = Object.freeze({
  'settings.hotel.updated': hotelScoped.extend({
    /** Değişen alan adları — dinleyen taraf neyin değiştiğine göre karar verebilsin. */
    changedFields: z.array(z.string()).default([]),
  }),

  'settings.roomType.created': settingsEntity,
  'settings.roomType.updated': settingsEntity.extend({ changedFields: z.array(z.string()).default([]) }),
  'settings.roomType.deleted': settingsEntity,

  'settings.tax.created': settingsEntity,
  'settings.tax.updated': settingsEntity.extend({ changedFields: z.array(z.string()).default([]) }),
  'settings.tax.deleted': settingsEntity,

  'settings.season.created': settingsEntity,
  'settings.season.updated': settingsEntity.extend({ changedFields: z.array(z.string()).default([]) }),
  'settings.season.deleted': settingsEntity,
  /** Modül 28: fiyat planı (oda tipi × pansiyon × dönem). */
  'settings.rate_plan.created': settingsEntity,
  'settings.rate_plan.updated': settingsEntity.extend({ changedFields: z.array(z.string()).default([]) }),
  'settings.rate_plan.deleted': settingsEntity,
  /** Modül 28: paket (oda + ek hizmet demeti). */
  'settings.package.created': settingsEntity,
  'settings.package.updated': settingsEntity.extend({ changedFields: z.array(z.string()).default([]) }),
  'settings.package.deleted': settingsEntity,
  /** Modül 34: yield kural parametreleri değişti. */
  'settings.yield.updated': hotelScoped.extend({ changedFields: z.array(z.string()).default([]) }),
  /** Modül 34: onaylanan fiyat ayarı uygulandı / geri alındı (gece hassasiyetli çarpan). */
  'settings.price_adjustment.changed': hotelScoped.extend({
    roomTypeIds: z.array(z.string().uuid()).max(100).default([]),
    from: isoDay,
    to: isoDay,
  }),
  /** Modül 34: günlük fiyat değerlendirmesi — pricing-agent bu olayla çalışır. */
  'pricing.review.requested': hotelScoped.extend({
    businessDate: isoDay,
    horizonDays: z.number().int().min(1).max(90),
  }),

  /* ── Oda envanteri (modül 3) ── */

  'inventory.room.created': settingsEntity.extend({ roomTypeId: z.string().uuid() }),
  'inventory.room.updated': settingsEntity.extend({
    roomTypeId: z.string().uuid(),
    changedFields: z.array(z.string()).default([]),
  }),
  'inventory.room.deleted': settingsEntity.extend({ roomTypeId: z.string().uuid() }),

  'room.assigned': hotelScoped.extend({
    reservationId: z.string().uuid(),
    roomId: z.string().uuid(),
    roomNumber: z.string(),
    /** Aktör mü yoksa personel mi attı — Activity Feed'de ayırt edilsin. */
    assignedBy: z.enum(['manual', 'auto']).default('manual'),
  }),
  'room.unassigned': hotelScoped.extend({
    reservationId: z.string().uuid(),
    roomId: z.string().uuid(),
    roomNumber: z.string(),
  }),
  /**
   * Odanın iki bağımsız durumundan biri değişti.
   *
   * `field` hangisi olduğunu söyler: `occupancy` (Boş/Dolu — yalnızca giriş ve
   * çıkış değiştirir) ya da `housekeeping` (Kirli/Temizleniyor/Temiz/Kontrol
   * edildi). Çıkışta ikisi birden değiştiği için iki ayrı event yayınlanır.
   */
  'room.status.changed': hotelScoped.extend({
    roomId: z.string().uuid(),
    roomNumber: z.string(),
    field: z.enum(['occupancy', 'housekeeping']),
    from: z.string(),
    to: z.string(),
  }),
  /**
   * Oda tarih aralığıyla arızalı ya da hizmet dışı işaretlendi.
   * `OUT_OF_ORDER` envanterden düşer; `OUT_OF_SERVICE` satışta kalır ama atanmaz.
   */
  'room.blocked': hotelScoped.extend({
    roomId: z.string().uuid(),
    roomNumber: z.string(),
    blockId: z.string().uuid(),
    type: z.enum(['OUT_OF_ORDER', 'OUT_OF_SERVICE']),
    startDate: isoDate,
    endDate: isoDate.nullable(),
    reason: z.string(),
  }),
  /**
   * Blok kaldırıldı. `CANCELLED`: henüz başlamamıştı, kayıt silindi.
   * `ENDED`: sürüyordu, bitişi bugüne çekildi (geçmiş günler değişmez).
   */
  'room.unblocked': hotelScoped.extend({
    roomId: z.string().uuid(),
    roomNumber: z.string(),
    blockId: z.string().uuid(),
    mode: z.enum(['CANCELLED', 'ENDED']),
  }),

  /* ── Kat hizmetleri (modül 14) ──
     Görev kayıtlarının olayları. Odanın kat hizmeti durumunu görevler kendisi
     yazmaz: `housekeeping.task.started/completed` ve `housekeeping.room.inspected`
     olaylarını housekeeping-worker dinler ve odayı `room.status.changed` ile
     günceller — aktör kapalıyken iş manuel göreve düşer, oda durumu kaybolmaz. */

  'housekeeping.task.created': hotelScoped.extend({
    taskId: z.string().uuid(),
    roomId: z.string().uuid(),
    roomNumber: z.string(),
    type: z.enum(['CHECKOUT_CLEAN', 'STAYOVER', 'DEEP_CLEAN', 'GUEST_REQUEST']),
    /** 1 en acil, 5 en düşük. */
    priority: z.number().int().min(1).max(5),
    /** Görevi kim açtı: zamanlayıcı/aktör mü, personel mi. */
    source: z.enum(['system', 'staff']).default('staff'),
  }),
  /** Atama, iptal ya da not değişikliği — liste ekranları tazelensin. */
  'housekeeping.task.changed': hotelScoped.extend({
    taskId: z.string().uuid(),
    roomId: z.string().uuid(),
    changedFields: z.array(z.string()).default([]),
  }),
  /** Toplu atama tek haberle duyurulur; 2500 odalı otelde görev başına event listeyi boğar. */
  'housekeeping.tasks.assigned': hotelScoped.extend({
    taskIds: z.array(z.string().uuid()).min(1),
    assignedToId: z.string().uuid().nullable(),
  }),
  /** Sabah üretimi (STAYOVER): gün ve sayı — görev başına event 2500 odada defteri boğar. */
  'housekeeping.tasks.generated': hotelScoped.extend({
    date: isoDate,
    count: z.number().int().min(1),
  }),
  /** Görevli "Başladım" dedi; temizlik görevlerinde oda `CLEANING` olur. */
  'housekeeping.task.started': hotelScoped.extend({
    taskId: z.string().uuid(),
    roomId: z.string().uuid(),
    roomNumber: z.string(),
    type: z.enum(['CHECKOUT_CLEAN', 'STAYOVER', 'DEEP_CLEAN', 'GUEST_REQUEST']),
  }),
  /** Görevli "Bitti" dedi; temizlik görevlerinde oda `CLEAN` olur, bağlı misafir isteği kapanır. */
  'housekeeping.task.completed': hotelScoped.extend({
    taskId: z.string().uuid(),
    roomId: z.string().uuid(),
    roomNumber: z.string(),
    type: z.enum(['CHECKOUT_CLEAN', 'STAYOVER', 'DEEP_CLEAN', 'GUEST_REQUEST']),
    guestRequestId: z.string().uuid().nullable().default(null),
  }),
  /** Kat şefi kontrolü: geçtiyse oda `INSPECTED`, kaldıysa yeniden `DIRTY`. */
  'housekeeping.room.inspected': hotelScoped.extend({
    taskId: z.string().uuid(),
    roomId: z.string().uuid(),
    roomNumber: z.string(),
    passed: z.boolean(),
    note: z.string().nullable().default(null),
  }),
  /** Görevli "Sorun var" dedi: iş teknik servise (modül 20 gelene dek manuel görev) taşınır. */
  'housekeeping.issue.reported': hotelScoped.extend({
    taskId: z.string().uuid(),
    roomId: z.string().uuid(),
    roomNumber: z.string(),
    note: z.string(),
  }),

  /* ── Rezervasyon (modül 4) ── */

  'reservation.created': reservationStay.extend({
    /** Rezervasyon oluşturulurken oda zaten atandıysa aktör tekrar atamaz. */
    roomId: z.string().uuid().nullable().default(null),
    /** Grup rezervasyonunun parçasıysa grup kimliği. */
    groupId: z.string().uuid().nullable().default(null),
    /**
     * Rezervasyonun kaynağı ve isteğin kimliği (modül 8): concierge yalnızca
     * kanal isteğinden (WhatsApp / web chat) açılanlarla ilgilenir; sohbete
     * yazacağı onay kodunu isteğe bu kimlikle bağlar.
     */
    source: z.string().min(1).max(30).nullable().default(null),
    requestId: z.string().min(1).max(100).nullable().default(null),
    /** Acente adına açıldıysa acente (modül 29). */
    agencyId: z.string().uuid().nullable().default(null),
  }),
  /** Tarih, oda tipi, kişi, pansiyon, fiyat, acente ya da not değişti. */
  'reservation.updated': reservationStay.extend({
    changedFields: z.array(z.string()).default([]),
  }),
  /** Opsiyonlu (bekleyen) rezervasyon kesinleşti. */
  'reservation.confirmed': hotelScoped.extend({ reservationId: z.string().uuid() }),
  /** İptal: envanter serbest kalır (bekleme listesi taranır). */
  'reservation.cancelled': reservationStay,
  /** Misafir gelmedi: envanter serbest kalır. */
  'reservation.no_show': reservationStay,
  /** İptal / gelmedi geri alındı: envanter yeniden tüketilir. */
  'reservation.reinstated': reservationStay,
  /**
   * Kanaldan (WhatsApp, web chat, e-posta, OTA) gelen rezervasyon isteği.
   * reservation-worker işler: `reservation.created` ya da `reservation.rejected`.
   * `requestId` isteği yapanın kimliğidir; aynı kimlikle ikinci rezervasyon açılmaz.
   */
  'reservation.requested': hotelScoped.extend({
    requestId: z.string().min(1).max(100),
    source: z.enum(['WEBCHAT', 'WHATSAPP', 'EMAIL', 'WIDGET', 'OTA', 'AGENCY', 'PHONE']),
    guest: z.object({
      firstName: z.string().min(1).max(100),
      lastName: z.string().min(1).max(100),
      phone: z.string().max(40).nullable().default(null),
      email: z.string().max(200).nullable().default(null),
      nationality: z.string().max(2).nullable().default(null),
    }),
    roomTypeId: z.string().uuid(),
    checkIn: isoDate,
    checkOut: isoDate,
    adults: z.number().int().min(1).max(20),
    children: z.number().int().min(0).max(20).default(0),
    boardType: z.enum(['RO', 'BB', 'HB', 'FB', 'AI', 'UAI']).nullable().default(null),
    notes: z.string().max(2000).nullable().default(null),
    /** Kanal isteği varsayılan olarak opsiyonludur: personel onaylar. */
    status: z.enum(['PENDING', 'CONFIRMED']).default('PENDING'),
    /**
     * Kanal misafiri zaten tanıyorsa (konuşma bir misafir kartına bağlı) o kart
     * kullanılır; yoksa yeni kart açılır. Modül 8.
     */
    guestId: z.string().uuid().nullable().default(null),
    /**
     * Misafirin girdiği kupon kodu (modül 31; web widget'ı — modül 32 — gönderir).
     * Kupon uymuyorsa ya da dolmuşsa istek reddedilir (`reservation.rejected`).
     */
    couponCode: z.string().min(1).max(40).nullable().default(null),
  }),
  /** Kanal isteği karşılanamadı (yer yok, kapasite, geçersiz tarih). */
  'reservation.rejected': hotelScoped.extend({
    requestId: z.string().min(1).max(100),
    code: z.string().min(1),
    reason: z.string().min(1),
  }),
  /** Bekleme listesi kaydı açıldı, yer açıldı / doldu, çevrildi ya da kapandı. */
  'waitlist.changed': hotelScoped.extend({
    waitlistId: z.string().uuid(),
    status: z.enum(['WAITING', 'AVAILABLE', 'CONVERTED', 'CANCELLED', 'EXPIRED']),
  }),

  /* ── Giriş / çıkış (modül 6) ──
     room-worker odanın doluluğunu bunlardan yazar (doluluğun tek yazıcısı);
     notification-worker hoş geldin / teşekkür bildirimini gönderir; folyo
     aktörü (modül 15) folyoyu açar, ücretleri kalem olarak işler ve çıkışta
     bakiyeyi denetler. Tutarlar "1234.50" biçiminde metin; ücret yoksa null. */
  'guest.checked_in': reservationStay.extend({
    roomId: z.string().uuid(),
    guestId: z.string().uuid(),
    /** Erken giriş ücreti (politikadan; personel uygulamadıysa null). */
    earlyCheckInFee: z.string().nullable().default(null),
    /** Girişte alınan teminat (tahsilat değil; kasaya girişi ödeme modülünde). */
    deposit: z
      .object({
        method: z.enum(['CASH', 'CARD_PREAUTH', 'TRANSFER']),
        amount: z.string(),
        reference: z.string().nullable().default(null),
      })
      .nullable()
      .default(null),
    /**
     * Kapı kartı (modül 62): personelin girişte seçtiği kart sayısı (0 = kart verilmedi) ve kodlayıcı. Kilit tanımlı değilse ya
     * da toplu girişte null: cihazın varsayılanı kullanılır.
     */
    doorKeys: z
      .object({ count: z.number().int().min(0).max(10), encoderCode: z.string().max(24).nullable().default(null) })
      .nullable()
      .default(null),
  }),

  'guest.checked_out': reservationStay.extend({
    roomId: z.string().uuid(),
    guestId: z.string().uuid(),
    lateCheckOutFee: z.string().nullable().default(null),
    /** Çıkış tarihinden önce ayrıldı: `checkOut` kısaltılmış tarihtir, kalan geceler bırakıldı. */
    earlyDeparture: z.boolean().default(false),
    /** Bakiyesi kapanmadan çıkış yapıldıysa o anki açık tutar (yetkili onayıyla). */
    openBalance: z.string().nullable().default(null),
  }),

  /** Yanlışlıkla yapılan giriş geri alındı (aynı gün): oda yeniden boş. */
  'guest.check_in_reverted': reservationStay.extend({
    roomId: z.string().uuid(),
    reason: z.string().min(1),
  }),

  /** Yanlışlıkla yapılan çıkış geri alındı (aynı gün): misafir yine içeride, oda dolu. */
  'guest.check_out_reverted': reservationStay.extend({
    roomId: z.string().uuid(),
    reason: z.string().min(1),
  }),

  /* ── Misafir mesajları ve istekleri (modül 7) ──
     Kanallar (WhatsApp, web chat) modül 8'de. Sözleşme:
     - Kanal gelen mesajı `messaging/service.js → receiveInboundMessage` ile
       teslim eder; servis kaydeder ve `guest.message.received` yayınlar
       (router/concierge ajanları bunu dinler).
     - Personelin ya da AI'ın cevabı `guest.message.reply` yayınlar; kanal
       bunu dinleyip gönderir ve `markMessageDelivery` ile sonucu bildirir. */

  'guest.message.received': hotelScoped.extend({
    conversationId: z.string().uuid(),
    messageId: z.string().uuid(),
    channel: z.string(),
    guestId: z.string().uuid().nullable(),
    /** Konuşma "manuele alınmış"sa AI asistanı cevap vermemeli. */
    mode: z.enum(['AI', 'MANUAL']),
  }),

  'guest.message.reply': hotelScoped.extend({
    conversationId: z.string().uuid(),
    messageId: z.string().uuid(),
    channel: z.string(),
    /** Kanaldaki alıcı: telefon numarası, web chat oturumu. */
    recipient: z.string(),
    author: z.enum(['STAFF', 'AI', 'SYSTEM']),
  }),

  /**
   * Router ajanı gelen misafir mesajının niyetini belirledi (modül 8).
   * Concierge ajanı bunu dinler; şikâyet ve "personelle görüşmek istiyorum"
   * konuşmayı personele devreder. `affirmative`: mesaj, misafire sunulmuş bir
   * teklife açık bir "evet" mi (rezervasyon isteği ancak bununla gönderilir).
   */
  'guest.intent.detected': hotelScoped.extend({
    conversationId: z.string().uuid(),
    messageId: z.string().uuid(),
    intent: z.enum(['RESERVATION', 'QUESTION', 'COMPLAINT', 'HUMAN', 'OTHER']),
    confidence: z.number().min(0).max(1),
    language: z.string().min(2).max(8),
    affirmative: z.boolean(),
  }),

  'guest.message.delivery': hotelScoped.extend({
    conversationId: z.string().uuid(),
    messageId: z.string().uuid(),
    delivery: z.enum(['SENT', 'DELIVERED', 'READ', 'FAILED']),
  }),

  /** Konuşmanın durumu, modu, ataması ya da bağlı konaklaması değişti. */
  'conversation.updated': hotelScoped.extend({
    conversationId: z.string().uuid(),
    changedFields: z.array(z.string()).default([]),
    mode: z.enum(['AI', 'MANUAL']),
    status: z.enum(['OPEN', 'CLOSED']),
  }),

  /** Konuşma okundu: diğer paneller okunmamış rozetini düşürsün. */
  'conversation.read': hotelScoped.extend({
    conversationId: z.string().uuid(),
  }),

  'guest.request.created': hotelScoped.extend({
    requestId: z.string().uuid(),
    category: z.string(),
    priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
    roomId: z.string().uuid().nullable(),
    conversationId: z.string().uuid().nullable(),
  }),

  'guest.request.updated': hotelScoped.extend({
    requestId: z.string().uuid(),
    status: z.enum(['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED']),
    changedFields: z.array(z.string()).default([]),
  }),

  /* ── Bildirim merkezi (modül 9) ──
     Misafir bildirimi kuyruğa yazılınca `notification.send.requested`
     yayınlanır; gönderici (backend `notifications/dispatcher.js`) üstlenip
     gönderir ve sonucu `notification.sent` / `notification.failed` ile duyurur.
     Gönderim HTTP isteğinin yolunda yapılmaz: dinleyiciler beklendiği için
     yavaş bir SMTP sunucusu oda atamasını bekletirdi. */

  'notification.send.requested': hotelScoped.extend({
    notificationId: z.string().uuid(),
    channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP']),
    source: z.string(),
  }),

  'notification.sent': hotelScoped.extend({
    notificationId: z.string().uuid(),
    channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP']),
    provider: z.string(),
  }),

  /** Sağlayıcı teslim raporu (SMS): alıcıya ulaştı. */
  'notification.delivered': hotelScoped.extend({
    notificationId: z.string().uuid(),
    channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP']),
  }),

  /**
   * Gönderim başarısız. `final: false` ise yeniden denenecek; `true` ise
   * hakkı bitti ya da hata kalıcı (yanlış parola, tanımsız başlık).
   */
  'notification.failed': hotelScoped.extend({
    notificationId: z.string().uuid(),
    channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP']),
    errorCode: z.string().nullable(),
    final: z.boolean(),
  }),

  /** Bekleyen gönderim iptal edildi ya da gönderilmedi (kanal kapalı, alıcı istemiyor). */
  'notification.cancelled': hotelScoped.extend({
    notificationId: z.string().uuid(),
    channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP']),
  }),

  /** Şablon eklendi / değişti / varsayılana döndü. */
  'notification.template.saved': hotelScoped.extend({
    templateId: z.string().uuid(),
    key: z.string(),
    channel: z.string(),
    language: z.string(),
    changedFields: z.array(z.string()).default([]),
  }),

  /** Kanal ayarı değişti (parola değişikliği yalnızca alan adıyla görünür). */
  'notification.channel.updated': hotelScoped.extend({
    channel: z.string(),
    enabled: z.boolean(),
    changedFields: z.array(z.string()).default([]),
  }),

  /**
   * Personel uyarısı açıldı ya da birleşerek öne çıktı. Kime gittiği
   * (`userId` ya da `permission`) gövdede: paneller yalnızca kendilerini
   * ilgilendiren uyarıda rozeti artırır, herkes sunucuya sormaz.
   */
  'staff.alert.raised': hotelScoped.extend({
    alertId: z.string().uuid(),
    kind: z.enum([
      'GUEST_MESSAGE',
      'URGENT_REQUEST',
      'OVERDUE_REQUEST',
      'MANUAL_TASK',
      'NOTIFICATION_FAILED',
      'APPROVAL_REQUESTED',
      'APPROVAL_DECIDED',
      'WAITLIST_AVAILABLE',
      'CHECKOUT_OPEN_BALANCE',
      'FOLIO_ATTENTION',
      'AI_HANDOFF',
      'AI_BUDGET',
      'CHANNEL_BOOKING',
      'CHANNEL_SYNC',
      'AGENCY_BONUS',
      'BANQUET',
      'POS',
      'INVOICE',
      'ONLINE_CHECKIN',
      'SURVEY_LOW_SCORE',
      'SPA',
      'MAINTENANCE',
      'SALES_FOLLOW_UP',
      'ASSET',
      'STOCK',
      'HR',
      'LOYALTY',
      'KBS',
      'DEVICE',
      'INTEGRATION',
      'PAYMENT_GATEWAY',
      'REVIEW',
      'DORMITORY',
      'MARINA',
      'APARTMENT',
      'TIMESHARE',
      'CLINIC',
      'LICENSE',
      'SECURITY',
      'PRIVACY',
    ]),
    userId: z.string().uuid().nullable(),
    permission: z.string().nullable(),
  }),

  /* ── Onay kuyruğu (modül 11) ── */

  /**
   * Bir iş personelin onayına düştü. Gövde yalnızca kimlik ve tür taşır;
   * özet ve veri ekranda HTTP ile okunur (socket'e içerik çıkmaz).
   */
  'approval.requested': approvalEvent.extend({
    /** Süreli onayın son anı; süresiz ise `null`. */
    expiresAt: isoDate.nullable(),
  }),
  /** Onaylandı: `PendingAction` varsa isteyen aktör kaldığı yerden devam eder. */
  'approval.granted': approvalEvent.extend({ decidedBy: z.string().min(1) }),
  'approval.denied': approvalEvent.extend({ decidedBy: z.string().min(1) }),
  /** Süresi kimse karar vermeden doldu; iş yapılmadı. */
  'approval.expired': approvalEvent,

  /* ── Aktör paneli (modül 12) ── */

  /**
   * Aktör bu otelde açıldı ya da kapatıldı. Kapalı aktörün işi manuel göreve
   * düşer; AI ajanları kapanınca yeni konuşmalar personelde açılır.
   */
  'actor.setting.changed': hotelScoped.extend({
    actorName: z.string().min(1),
    enabled: z.boolean(),
  }),

  /** Aktörün yapamadığı iş personelin önüne düştü (görev ekranı ve rozet tazelenir). */
  'manual_task.created': hotelScoped.extend({
    taskId: z.string().uuid(),
    module: z.string().min(1),
    actorName: z.string().nullable(),
  }),

  /** Görev üstlenildi, bırakıldı, tamamlandı ya da "gerek kalmadı" dendi. */
  'manual_task.updated': hotelScoped.extend({
    taskId: z.string().uuid(),
    module: z.string().min(1),
    status: z.enum(['PENDING', 'IN_PROGRESS', 'DONE', 'CANCELLED']),
  }),

  /* ── Folyo (modül 15) ──
     Folyo ekranı, liste ve ön büro bakiyeleri bunlarla canlı tazelenir
     (`FOLIO_EVENTS`). Gövdelerde tutar ve açıklama yok (socket'e hesap
     içeriği çıkmaz); ekran HTTP ile okur. Fatura modülü (16) `folio.closed`'u,
     sadakat (35) harcamayı dinler. */

  /** Konaklamaya folyo açıldı (girişte aktör, bölmede ya da elle personel). */
  'folio.opened': folioEvent.extend({ window: z.number().int().min(1) }),
  /** Ödeyen adı değişti. */
  'folio.updated': folioEvent,
  /** Folyoya kalem işlendi (elle harcama, indirim, giriş/çıkış ücreti, restoran, minibar). */
  'folio.charge.posted': folioEvent.extend({
    itemIds: z.array(z.string().uuid()).min(1).max(100),
    source: z.string().min(1),
    total: moneyText,
  }),
  /**
   * Bu gecenin oda ücretleri işlenmeli (zamanlayıcı, gün dönünce bir kez).
   * Folyo aktörü dinler; kapalıysa iş "oda ücretleri işlenecek" görevine düşer.
   */
  'folio.room_charges.due': hotelScoped.extend({ night: isoDay }),
  /** Oda ücretleri işlendi (gece ya da çıkışta): kaç konaklama, kaç kalem, toplam. */
  'folio.room_charges.posted': hotelScoped.extend({
    night: isoDay,
    stays: z.number().int().min(0),
    items: z.number().int().min(0),
    total: moneyText,
  }),

  /** Gün kapanışı (modül 18) başladı: görevli günü kapatmaya başladı (iş günü henüz ilerlemedi). */
  'night.audit.started': hotelScoped.extend({ businessDay: isoDay }),
  /**
   * Gün kapandı: iş günü ilerledi. FlexAI 2.0'da gece müdürü (87), kârlılık (92)
   * ve dış muhasebe (96) bunu dinler. Kapanışın yaptığı iş özeti payload'da.
   */
  'night.audit.closed': hotelScoped.extend({
    businessDay: isoDay,
    noShows: z.number().int().min(0),
    roomChargeStays: z.number().int().min(0),
    roomChargeTotal: moneyText,
  }),

  /** Arıza bileti açıldı (modül 20). Oda kapatıldıysa `roomBlockId` dolu. */
  'maintenance.ticket.created': hotelScoped.extend({
    ticketId: z.string().uuid(),
    roomId: z.string().uuid().nullable().default(null),
    priority: z.number().int().min(1).max(5),
    source: z.string(),
    roomBlockId: z.string().uuid().nullable().default(null),
  }),
  /** Bilete teknisyen atandı (ya da atama kaldırıldı). */
  'maintenance.ticket.assigned': hotelScoped.extend({
    ticketId: z.string().uuid(),
    assignedTo: z.string().uuid().nullable().default(null),
  }),
  /** Bilet çözüldü; oda kapatılmışsa açıldı. */
  'maintenance.ticket.resolved': hotelScoped.extend({
    ticketId: z.string().uuid(),
    roomId: z.string().uuid().nullable().default(null),
  }),
  /** Bilet iptal edildi. */
  'maintenance.ticket.cancelled': hotelScoped.extend({ ticketId: z.string().uuid() }),

  /** Misafir kartı güncellendi (iletişim, kimlik, etiket) — modül 22. */
  'guest.card.updated': hotelScoped.extend({ guestId: z.string().uuid() }),
  /** İki misafir kartı birleştirildi (kaynak silindi, kayıtları hedefe taşındı). */
  'guest.card.merged': hotelScoped.extend({ sourceId: z.string().uuid(), targetId: z.string().uuid() }),
  /** Misafir tercihi eklendi / değişti / silindi. */
  'guest.preference.updated': hotelScoped.extend({ guestId: z.string().uuid() }),
  /** Misafir kartına not eklendi. */
  'guest.note.added': hotelScoped.extend({ guestId: z.string().uuid() }),
  /** Kalem iptali onaya gitti. */
  'folio.item.void_requested': folioEvent.extend({ itemId: z.string().uuid(), approvalId: z.string().uuid() }),
  /** Kalem iptal edildi (ters kayıt işlendi). Onaylı iptalde `approvalId` dolu; sistemin geri alması boş. */
  'folio.item.voided': folioEvent.extend({
    itemId: z.string().uuid(),
    reversalId: z.string().uuid(),
    approvalId: z.string().uuid().nullable().default(null),
  }),
  /** İptal isteği reddedildi ya da süresi doldu: kalem olduğu gibi kalır. */
  'folio.item.void_declined': folioEvent.extend({
    itemId: z.string().uuid(),
    approvalId: z.string().uuid(),
    outcome: z.enum(['DENIED', 'EXPIRED']),
  }),
  /** Kalemler bir folyodan diğerine aktarıldı (başka konaklamanın folyosuna da olabilir). */
  'folio.items.transferred': hotelScoped.extend({
    fromFolioId: z.string().uuid(),
    toFolioId: z.string().uuid(),
    /** Etkilenen konaklamalar (kaynak ve hedef). */
    reservationIds: z.array(z.string().uuid()).max(2),
    itemIds: z.array(z.string().uuid()).min(1).max(200),
  }),
  /** Folyo bölündü: aynı konaklamada yeni folyo açıldı, seçilen kalemler taşındı. */
  'folio.split': folioEvent.extend({
    newFolioId: z.string().uuid(),
    itemIds: z.array(z.string().uuid()).max(200),
  }),
  /** Tek kalem bölündü (yüzde ya da tutar): ayrılan pay yeni kalem oldu, başka folyoya geçmiş olabilir. */
  'folio.item.split': folioEvent.extend({ itemId: z.string().uuid(), partId: z.string().uuid(), toFolioId: z.string().uuid() }),
  /** Folyolar bu folyoda birleşti (grup hesabı): kaynaklar "birleştirildi" oldu. */
  'folio.merged': folioEvent.extend({
    sourceFolioIds: z.array(z.string().uuid()).min(1).max(20),
    /** Kaynak folyoların konaklamaları (sonraki kalemleri buraya yönlendi). */
    reservationIds: z.array(z.string().uuid()).max(21),
  }),
  /** Müşteri hesabı açıldı, düzenlendi, kapatıldı ya da grubun yönlendirmesi değişti (paket B). */
  'folio.account.changed': hotelScoped.extend({ accountId: z.string().uuid() }),
  /** Konaklama harcamaya kapatıldı / açıldı ya da planlı hizmeti değişti (paket B). */
  'folio.stay.changed': hotelScoped.extend({ reservationId: z.string().uuid(), change: z.enum(['CHARGES_BLOCKED', 'CHARGES_ALLOWED', 'SERVICES']) }),
  /** Konaklamanın yönlendirmesi değişti (hangi tip hangi folyoya düşer). */
  'folio.routes.changed': hotelScoped.extend({ reservationId: z.string().uuid() }),
  /** Folyo kapandı (bakiye sıfır). Fatura modülü taslak faturayı buradan üretir. */
  'folio.closed': folioEvent.extend({ chargesTotal: moneyText, currency: z.string().length(3) }),
  /** Kapanmış folyo yeniden açıldı (yetkiliyle, gerekçeli; ya da çıkış geri alındı). */
  'folio.reopened': folioEvent.extend({ reason: z.string().min(1) }),

  /* ── Folyoya dış kaynaklı harcama (yayıncıları: modül 19 minibar, 39 / 41 restoran) ── */

  /** Restoran / oda servisi siparişi odaya yazıldı. */
  'fnb.order.charged': externalCharge,
  /** Kat görevlisi odada minibar tüketimi girdi. */
  'minibar.consumed': externalCharge,
  /** Çamaşır siparişi misafire teslim edildi: ücreti folyoya (modül 19). */
  'laundry.charged': externalCharge,
  /** Spa randevusu tamamlandı ya da iptal / gelmedi bedeli doğdu: tutar oda hesabına (modül 57). */
  'spa.charged': externalCharge,
  /** Santralden gelen konuşma kaydının ücreti odadaki misafirin folyosuna (modül 62). `reference` aramayı tekil tanımlar. */
  'phone.call.charged': externalCharge,

  /* ── Minibar ve çamaşırhane ekranları (modül 19) ──
     Kayıt ve pano ekranları bunlarla canlı tazelenir (`EXTRAS_EVENTS`).
     Folyoya giden ücret yukarıdaki `minibar.consumed` / `laundry.charged`. */

  /** Odanın minibar sayımı girildi (folyoya giden ya da kayıp). */
  'minibar.recorded': hotelScoped.extend({
    consumptionId: z.string().uuid(),
    roomId: z.string().uuid(),
    reservationId: z.string().uuid().nullable(),
    chargeTarget: z.enum(['IN_HOUSE', 'LATE', 'NONE']),
  }),
  /** Çamaşır siparişi açıldı, sayımı düzeldi ya da durumu değişti. */
  'laundry.order.changed': hotelScoped.extend({
    orderId: z.string().uuid(),
    roomId: z.string().uuid(),
    reservationId: z.string().uuid(),
    status: z.enum(['RECEIVED', 'IN_PROCESS', 'READY', 'DELIVERED', 'CANCELLED']),
  }),
  /** Minibar / çamaşır fiyat listesi ya da ekspres farkı değişti. */
  'extras.catalog.changed': hotelScoped.extend({ catalog: z.enum(['MINIBAR', 'LAUNDRY', 'SETTINGS']) }),

  /* ── Kayıp eşya (modül 21) ──
     Liste ve eşya ekranı bunlarla canlı tazelenir (`LOST_ITEM_EVENTS`).
     Yükte yalnızca kimlikler: açıklama ve misafir bilgisi socket'e çıkmaz. */

  /** Bulunan eşya kaydedildi. */
  'lost_item.recorded': hotelScoped.extend({
    itemId: z.string().uuid(),
    roomId: z.string().uuid().nullable(),
    valuable: z.boolean(),
  }),
  /** Eşya değişti: bilgi, fotoğraf, eşleşme, iletişim notu, teslim ya da kapatma. */
  'lost_item.changed': hotelScoped.extend({
    itemId: z.string().uuid(),
    status: z.enum(['STORED', 'MATCHED', 'RETURNED', 'DISPOSED']),
    change: z.enum(['UPDATED', 'PHOTO_ADDED', 'PHOTO_REMOVED', 'MATCHED', 'UNMATCHED', 'CONTACTED', 'RETURNED', 'DISPOSED', 'PHOTOS_PURGED']),
    guestId: z.string().uuid().nullable().default(null),
  }),
  /** Saklama süreleri değişti ("süresi dolan" listesi yeniden hesaplanır). */
  'lost_items.settings.changed': hotelScoped,

  /* ── Tahmin (modül 25) ── */

  /** Kritik gün eşikleri değişti (tahmin ekranı yeniden işaretler). */
  'forecast.settings.changed': hotelScoped,

  /* ── Bütçe (modül 27) ──
     Bütçe ve sapma ekranı bunlarla canlı tazelenir (`BUDGET_EVENTS`); yükte
     yalnızca kimlik ve dönem. AI yorumu: istek → budget-agent → tamamlandı. */

  /** Bütçe sürümü değişti: açıldı (ilk / revize), satırları kaydedildi, onaylandı. */
  'budget.changed': hotelScoped.extend({
    budgetId: z.string().uuid(),
    year: z.number().int(),
    change: z.enum(['CREATED', 'REVISED', 'LINES_SAVED', 'APPROVED']),
  }),
  /** Gider kalemi eklendi, adı değişti ya da arşivlendi. */
  'budget.expense_items.changed': hotelScoped,
  /** Gerçekleşen giderler girildi. */
  'budget.actuals.changed': hotelScoped.extend({ year: z.number().int() }),
  /** Dönem için AI sapma yorumu istendi (budget-agent dinler). */
  'budget.commentary.requested': hotelScoped.extend({
    commentaryId: z.string().uuid(),
    budgetId: z.string().uuid(),
    year: z.number().int(),
    month: z.number().int().min(1).max(12),
    scope: z.enum(['MONTH', 'YTD']),
  }),
  /** Yorum yazıldı ya da yazılamadı. */
  'budget.commentary.completed': hotelScoped.extend({
    commentaryId: z.string().uuid(),
    status: z.enum(['READY', 'FAILED']),
  }),

  /* ── Doğal dil raporlama (modül 24) ──
     Soru sorulunca rapor ajanı (report-agent) olayı alır, raporu seçer ve cevabı yazar; ekranlar `report-chat.changed`
     kanalıyla tazelenir. Ajan kapalıysa soru "rapor talebi" manuel görevine düşer (görev başlığı sorudan). */

  'report.question.asked': hotelScoped.extend({ questionId: z.string().uuid(), question: z.string().max(500) }),
  'report.question.completed': hotelScoped.extend({ questionId: z.string().uuid(), status: z.enum(['READY', 'FAILED']) }),
  'report.saved.changed': hotelScoped.extend({ savedReportId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED', 'DELETED']) }),

  /* ── Rapor tasarımcısı ve Excel yükleme (modül 26) ── */

  /** Tasarım raporu kaydedildi / değişti / silindi (kayıtlı raporlar ekranı `report-chat.changed` kanalından tazelenir). */
  'report.definition.changed': hotelScoped.extend({ definitionId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED', 'DELETED']) }),
  /** Excel'den toplu yükleme yazıldı (misafir listesi / fiyat planı); fiyat planlarının kendi olayları ayrıca yayınlanır. */
  'data.import.completed': hotelScoped.extend({ importId: z.string().uuid(), kind: z.enum(['GUESTS', 'RATE_PLANS']), created: z.number().int().min(0), skipped: z.number().int().min(0) }),

  /* ── Acente ve kontrat (modül 29) ──
     Acente listesi / kartı, kontrat ekranı ve rezervasyon formundaki acente
     fiyat önizlemesi bunlarla canlı tazelenir (`AGENCY_EVENTS`); yükte yalnızca kimlik. */

  /** Acente kartı açıldı, düzenlendi, pasife alındı ya da yeniden aktif oldu. */
  'agency.changed': hotelScoped.extend({
    agencyId: z.string().uuid(),
    change: z.enum(['CREATED', 'UPDATED', 'ACTIVATED', 'DEACTIVATED']),
  }),
  /** Kontrat açıldı, başlığı / fiyatları değişti, satışa açıldı, sonlandı ya da taslak silindi. */
  'agency.contract.changed': hotelScoped.extend({
    agencyId: z.string().uuid(),
    contractId: z.string().uuid(),
    change: z.enum(['CREATED', 'UPDATED', 'RATES_SAVED', 'ACTIVATED', 'ENDED', 'DELETED']),
  }),
  /** Kontrata stop-sale eklendi ya da kaldırıldı (satışı hemen etkiler). */
  'agency.stop_sale.changed': hotelScoped.extend({
    agencyId: z.string().uuid(),
    contractId: z.string().uuid(),
    change: z.enum(['ADDED', 'REMOVED']),
  }),
  /* ── Satış CRM (modül 36) ──
     Fırsat panosu ve teklif ekranı bunlarla canlı tazelenir; yükte yalnızca kimlik. */

  /** Fırsat açıldı, düzenlendi, durumu değişti (pano sütunu) ya da kazanıldı/kaybedildi. */
  'sales.lead.changed': hotelScoped.extend({
    leadId: z.string().uuid(),
    change: z.enum(['CREATED', 'UPDATED', 'STATUS_CHANGED', 'WON', 'LOST']),
  }),
  /** Teklif taslağı açıldı, gönderildi, kabul/red edildi ya da süresi doldu. */
  'sales.quote.changed': hotelScoped.extend({
    leadId: z.string().uuid(),
    quoteId: z.string().uuid(),
    change: z.enum(['CREATED', 'UPDATED', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED']),
  }),

  /** Allotment / kota açıldı, düzenlendi ya da silindi (modül 30; müsaitliği hemen etkiler). */
  'agency.allotment.changed': hotelScoped.extend({
    agencyId: z.string().uuid(),
    allotmentId: z.string().uuid(),
    roomTypeId: z.string().uuid(),
    from: isoDay,
    to: isoDay,
    change: z.enum(['CREATED', 'UPDATED', 'DELETED']),
  }),

  /* ── Banket / etkinlik (modül 37) ──
     Salon takvimi, etkinlik dosyası ve kasa bunlarla canlı tazelenir
     (`BANQUET_EVENTS`); yükte yalnızca kimlik. */

  'banquet.venue.changed': hotelScoped.extend({ venueId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED']) }),
  'banquet.equipment.changed': hotelScoped.extend({ equipmentId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED']) }),
  'banquet.client.changed': hotelScoped.extend({ clientId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED']) }),
  'banquet.settings.changed': hotelScoped,
  /** Etkinlik dosyası: başlık, oturum, kalem, ödeme planı, durum (opsiyon, kesin, gerçekleşti, iptal, kayıp, opsiyon düştü). */
  'banquet.event.changed': hotelScoped.extend({
    eventId: z.string().uuid(),
    change: z.enum([
      'CREATED',
      'UPDATED',
      'SESSIONS',
      'ITEMS',
      'INSTALLMENTS',
      'TENTATIVE',
      'OPTION_EXTENDED',
      'RELEASED',
      'OPTION_EXPIRED',
      'DEFINITE',
      'COMPLETED',
      'CANCELLED',
      'LOST',
      // Modül 43: etkinlik menüsü eklendi / değişti / kaldırıldı / mutfağa kesinleşti / yeniden açıldı.
      'MENUS',
    ]),
  }),
  /** Set menü kataloğu (modül 43). */
  'banquet.menu.changed': hotelScoped.extend({ menuId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED']) }),
  'banquet.document.changed': hotelScoped.extend({
    eventId: z.string().uuid(),
    documentId: z.string().uuid(),
    change: z.enum(['ISSUED', 'ACCEPTED', 'DECLINED', 'SIGNED']),
  }),
  /** Etkinlik ödemesi: alındı, onaya gitti, onaylandı / reddedildi, iptal edildi. Kasa ekranı da tazelenir. */
  'banquet.payment.changed': hotelScoped.extend({
    eventId: z.string().uuid(),
    paymentId: z.string().uuid(),
    change: z.enum(['RECEIVED', 'PENDING', 'POSTED', 'DECLINED', 'VOID_REQUESTED', 'VOIDED', 'VOID_DECLINED']),
  }),

  /* ── Reçete ve malzeme kartı (modül 38'in reçete kısmı, 43'te kuruldu) ──
     Reçete / malzeme ekranları ve banket F&B ekranları (maliyet) bunlarla tazelenir. */

  'recipe.stock_item.changed': hotelScoped.extend({ stockItemId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED']) }),
  'recipe.changed': hotelScoped.extend({ recipeId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED']) }),

  /* ── Satın alma talebi (modül 45'in talep kısmı, 43'te kuruldu) ──
     Talep listesi ve banket ihtiyaç ekranı ("talep edildi" sütunu) bunlarla tazelenir. */

  'purchase.request.changed': hotelScoped.extend({
    requestId: z.string().uuid(),
    change: z.enum(['CREATED', 'CANCELLED', 'UPDATED']),
    source: z.enum(['BANQUET', 'MANUAL', 'STOCK']),
  }),

  /* ── Satın alma (modül 45) ──
     Tedarikçi, teklif turu, sipariş ve mal kabul ekranları (`purchasing.changed`), stok ekranları (`stock.changed`). */

  'purchase.supplier.changed': hotelScoped.extend({ supplierId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED']) }),
  'purchase.round.changed': hotelScoped.extend({ roundId: z.string().uuid(), change: z.enum(['CREATED', 'QUOTED', 'AWARDED', 'REOPENED', 'CANCELLED']) }),
  'purchase.order.changed': hotelScoped.extend({
    orderId: z.string().uuid(),
    change: z.enum(['CREATED', 'APPROVED', 'REJECTED', 'CANCELLED', 'RECEIVED', 'CLOSED']),
  }),
  /**
   * İş olayı: mal kabul edildi — tedarikçi borcu doğdu (ön muhasebe / cari, modül 47 dinler). Tutarlar kabul
   * edilen miktarın sipariş fiyatıyla (KDV hariç / KDV / dahil); vade = kabul günü + tedarikçinin vadesi.
   */
  'purchase.goods.received': hotelScoped.extend({
    receiptId: z.string().uuid(),
    orderId: z.string().uuid(),
    supplierId: z.string().uuid(),
    netTotal: z.string(),
    taxTotal: z.string(),
    grandTotal: z.string(),
    currency: z.string(),
    dueDate: z.string(),
  }),
  /**
   * Stok değişti: mal kabul girişi, depo tanımı, minimum seviye (modül 45); elle hareket (çıkış / fire / transfer),
   * sayım onayı, satış düşümü (adisyon kapanışında reçeteden) ve satış noktası → depo ayarı (modül 44).
   * `stockItemIds` miktarı değişen malzemeler: inventory-worker minimum altına düşeni buradan izler.
   */
  'stock.changed': hotelScoped.extend({
    change: z.enum(['RECEIPT', 'WAREHOUSE', 'MIN_LEVEL', 'MOVEMENT', 'COUNT', 'SALE', 'SETTINGS']),
    stockItemIds: z.array(z.string().uuid()).max(500).default([]),
  }),

  /* ── Demirbaş ve amortisman (modül 46) ──
     Demirbaş listesi, kart, sayım, amortisman tablosu ve garanti ekranları (`assets.changed`); yükte yalnız kimlikler. */

  /** Kart(lar) açıldı / düzeltildi / taşındı / zimmetlendi / iade alındı / elden çıkarıldı; Excel yüklemesi ve sayım kapanışındaki taşımalar tek olayda. */
  'asset.changed': hotelScoped.extend({
    change: z.enum(['CREATED', 'UPDATED', 'TRANSFERRED', 'ASSIGNED', 'RETURNED', 'DISPOSED', 'IMPORTED']),
    assetIds: z.array(z.string().uuid()).max(1000).default([]),
  }),
  /** Sayım açıldı / etiket okutuldu / kapandı / iptal edildi. */
  'asset.count.changed': hotelScoped.extend({ countId: z.string().uuid(), change: z.enum(['OPENED', 'SCANNED', 'CLOSED', 'CANCELLED']) }),
  /** Bir yılın amortismanı kaydedildi ya da (son yıl) geri alındı. */
  'asset.depreciation.changed': hotelScoped.extend({ year: z.number().int(), change: z.enum(['POSTED', 'REVERSED']), total: z.string() }),
  /** Kategori ya da alan tanımı değişti. */
  'asset.settings.changed': hotelScoped.extend({ change: z.enum(['CATEGORY', 'AREA']) }),

  /* ── Ön muhasebe (modül 47) ──
     Cari, kasa / banka, çek / senet ve fiş ekranları (`accounting.changed`); yükte yalnız kimlikler. Otomatik
     kayıtları muhasebe aktörü (`accounting-worker`) ödeme, mal kabul, prim ve etkinlik olaylarından yazar. */

  'accounting.account.changed': hotelScoped.extend({ accountId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED']) }),
  'accounting.treasury.changed': hotelScoped.extend({ treasuryAccountId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED']) }),
  /** Cari ve / veya kasa-banka hareketi yazıldı (otomatik kayıt, fiş, çek / senet işlemi): ekstre ve bakiyeler tazelenir. */
  'accounting.posted': hotelScoped.extend({
    source: z.string().min(1).max(40),
    // Kaynak belgenin kimliği (ödeme, fiş, mal kabul, bordro, çek…): genel muhasebe (48) bu belgenin hareketlerini yevmiye fişine çevirir.
    sourceId: z.string().min(1).max(80).nullable().default(null),
    ledgerAccountIds: z.array(z.string().uuid()).max(50).default([]),
    treasuryAccountIds: z.array(z.string().uuid()).max(50).default([]),
  }),
  'accounting.voucher.changed': hotelScoped.extend({
    voucherId: z.string().uuid(),
    change: z.enum(['POSTED', 'PENDING', 'APPROVED', 'DECLINED', 'VOIDED']),
  }),
  'accounting.instrument.changed': hotelScoped.extend({ instrumentId: z.string().uuid(), action: z.string().min(1).max(20) }),
  'accounting.settings.changed': hotelScoped,
  /**
   * Genel muhasebe (modül 48): yevmiye fişi yazıldı / iptal edildi, hesap planı, kural ya da dönem kilidi değişti.
   * Ekranlar (mizan, fiş listesi, hesap planı) bununla tazelenir.
   */
  'ledger.changed': hotelScoped.extend({
    change: z.enum(['JOURNAL', 'CHART', 'RULES', 'SETTINGS']),
    journalIds: z.array(z.string().uuid()).max(50).default([]),
  }),
  /**
   * Durum olayı (modül 49, e-Defter): ayın defteri oluşturuldu / gönderildi / berat geldi / gönderilemedi ya da e-Defter
   * ayarı değişti. Genel muhasebe ekranları (`ledger.changed` kanalı) bununla tazelenir.
   */
  'edefter.changed': hotelScoped.extend({
    period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable(),
    change: z.enum(['SETTINGS', 'GENERATED', 'SENT', 'BERAT', 'UPLOADED', 'FAILED']),
  }),
  /**
   * Durum olayı (modül 96, dış muhasebe aktarımı): parti sıraya girdi / hazır / başarısız / geri alındı / yeniden
   * üretildi, ayar ya da eşleme değişti. Genel muhasebe ekranları bununla tazelenir.
   */
  'accounting.export.changed': hotelScoped.extend({
    batchId: z.string().uuid().nullable(),
    change: z.enum(['SETTINGS', 'MAPPING', 'QUEUED', 'READY', 'FAILED', 'CANCELLED', 'REGENERATED']),
  }),
  /** İş olayı (modül 96): aktarım partisinin dosyası hazır (mutabakat tuttu). */
  'accounting.export.completed': hotelScoped.extend({
    batchId: z.string().uuid(),
    number: z.string().min(1).max(40),
    target: z.enum(['LOGO', 'MIKRO', 'NETSIS', 'LUCA', 'GENERIC_CSV']),
    entryCount: z.number().int().min(0),
    total: moneyText,
  }),
  /**
   * İş olayı (modül 16 / 49): fatura kesildi. Ön muhasebe folyo ve etkinlik faturasını **ikinci alacak
   * olarak yazmaz** — alacak operasyondan doğmuştur (folyo cariye aktarıldığında, etkinlik gerçekleştiğinde);
   * fatura numarası o cari harekete bağlanır. Serbest fatura (kaynağı yok) cariye alacak yazar.
   */
  'invoice.issued': hotelScoped.extend({
    invoiceId: z.string().uuid(),
    number: z.string().min(1).max(40),
    source: z.enum(['FOLIO', 'EVENT', 'MANUAL']),
    documentType: z.enum(['E_FATURA', 'E_ARSIV']),
    folioId: z.string().uuid().nullable().default(null),
    eventId: z.string().uuid().nullable().default(null),
    ledgerAccountId: z.string().uuid().nullable().default(null),
    total: z.string(),
    taxTotal: z.string(),
    currency: z.string().length(3),
    issuedOn: z.string(),
  }),
  /** İş olayı: fatura iptal edildi (onaydan sonra). Ön muhasebe bağı çözer, serbest faturanın alacağını ters kayıtla düşer. */
  'invoice.cancelled': hotelScoped.extend({
    invoiceId: z.string().uuid(),
    number: z.string().min(1).max(40),
    source: z.enum(['FOLIO', 'EVENT', 'MANUAL']),
    folioId: z.string().uuid().nullable().default(null),
    eventId: z.string().uuid().nullable().default(null),
    ledgerAccountId: z.string().uuid().nullable().default(null),
  }),
  /** Ekran olayı: fatura listesi / ekranı tazelenir (taslak, kesim, iptal isteği, e-belge durumu). */
  'invoice.changed': hotelScoped.extend({
    invoiceId: z.string().uuid(),
    change: z.enum(['CREATED', 'UPDATED', 'DELETED', 'ISSUED', 'CANCEL_REQUESTED', 'CANCEL_DECLINED', 'CANCELLED', 'EDOC']),
    folioId: z.string().uuid().nullable().default(null),
    eventId: z.string().uuid().nullable().default(null),
  }),
  'invoice.settings.changed': hotelScoped,

  /* ── Personel ve bordro (modül 51) ── */
  /** Ekran olayı: personel kartı açıldı / değişti / çıkış yaptı / çıkışı geri alındı / silindi. Muhasebe personel carisinin adını eşitler. */
  'employee.changed': hotelScoped.extend({
    employeeId: z.string().uuid(),
    change: z.enum(['CREATED', 'UPDATED', 'TERMINATED', 'REINSTATED', 'DELETED']),
  }),
  /** Ekran olayı: bordro açıldı / hesaplandı / onaya gitti / onaylandı / reddedildi / silindi / ödendi. */
  'payroll.run.changed': hotelScoped.extend({
    runId: z.string().uuid(),
    year: z.number().int(),
    month: z.number().int().min(1).max(12),
    change: z.enum(['CREATED', 'CALCULATED', 'SUBMITTED', 'APPROVED', 'DECLINED', 'DELETED', 'PAID']),
  }),
  /** İş olayı: bordro dört gözle onaylandı. Muhasebe aktörü net ücret, SGK, vergi, BES ve icra / nafaka borçlarını carilere yazar. */
  'payroll.run.approved': hotelScoped.extend({
    runId: z.string().uuid(),
    year: z.number().int(),
    month: z.number().int().min(1).max(12),
    kind: z.enum(['MONTHLY', 'SUPPLEMENTARY']),
  }),
  /** Ekran olayı: bordro ayarı, parametre seti, kalem, departman, servis payı, avans, icra / nafaka, teşvik ya da puantaj değişti. */
  'payroll.settings.changed': hotelScoped.extend({ area: z.string().min(1).max(40) }),

  /* ── İK (modül 52) ── */

  /** İş olayı: izin talebi açıldı / onaylandı / reddedildi / iptal edildi (88 işgücü planlama ve 76 mobil dinler). */
  'hr.leave.changed': hotelScoped.extend({
    leaveId: z.string().uuid(),
    employeeId: z.string().uuid(),
    type: z.string().min(1).max(20),
    change: z.enum(['REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED']),
    startDate: isoDay,
    endDate: isoDay,
  }),
  /** Ekran olayı: vardiya çizelgesi, günlük puantaj, bordroya aktarım, özlük belgesi ya da İK ayarı değişti. */
  'hr.changed': hotelScoped.extend({ area: z.enum(['SHIFTS', 'TIMESHEETS', 'ATTENDANCE_EXPORT', 'DOCUMENTS', 'SETTINGS', 'LEAVE_BALANCE']) }),

  /* ── Sadakat (modül 56) ── */

  /** İş olayı: puan hareketi yazıldı (kazanma, harcama, iade, süre dolumu, düzeltme); 80 / 82 / 102 dinler. */
  'loyalty.points.changed': hotelScoped.extend({
    accountId: z.string().uuid(),
    guestId: z.string().uuid(),
    kind: z.enum(['EARN', 'EARN_REVERSAL', 'REDEEM', 'REDEEM_REVERSAL', 'EXPIRE', 'ADJUST']),
    points: z.number().int(),
    balance: z.number().int(),
  }),
  /** İş olayı: misafirin seviyesi değişti (80 misafir tanıma, 75 patron uygulaması). */
  'loyalty.tier.changed': hotelScoped.extend({ accountId: z.string().uuid(), guestId: z.string().uuid(), from: z.string().nullable(), to: z.string() }),
  /** Ekran olayı: üyelik açıldı / kapandı ya da program ayarı değişti. */
  'loyalty.changed': hotelScoped.extend({ area: z.enum(['ACCOUNT', 'SETTINGS']) }),

  /* ── KBS kimlik bildirimi (modül 58) ──
     Kuyruğa giren, gönderilen, hata alan, tekrar gönderilen ya da elle bildirildi işaretlenen her bildirim. Kimlik verisi taşımaz. */
  'kbs.notification.changed': hotelScoped.extend({
    notificationId: z.string().uuid(),
    reservationId: z.string().uuid(),
    kind: z.enum(['CHECK_IN', 'CHECK_OUT', 'ROOM_CHANGE']),
    state: z.enum(['PENDING', 'SENDING', 'SENT', 'FAILED', 'CANCELLED', 'MANUAL']),
  }),
  'kbs.settings.changed': hotelScoped.extend({ isEnabled: z.boolean(), provider: z.string() }),

  /* ── Donanım (modül 62) ──
     Durum değişince yazılır (ham cihaz akışı değil). Misafir adı / kart verisi taşımaz. */
  /** Komut sıraya girdi, cihaza gitti, tamamlandı, yapılamadı, iptal edildi ya da elle yapıldı işaretlendi. */
  'device.command.changed': hotelScoped.extend({
    commandId: z.string().uuid(),
    deviceId: z.string().uuid(),
    reservationId: z.string().uuid().nullable(),
    action: z.string().min(1).max(40),
    status: z.enum(['PENDING', 'SENT', 'DONE', 'FAILED', 'CANCELLED', 'MANUAL']),
  }),
  /** Cihaz çevrim içi / dışı oldu ya da hata verdi (köprünün bildirdiği bağlantı durumu, bağlantı denemesi). */
  'device.status.changed': hotelScoped.extend({
    deviceId: z.string().uuid(),
    status: z.enum(['UNKNOWN', 'ONLINE', 'OFFLINE', 'ERROR']),
    previousStatus: z.enum(['UNKNOWN', 'ONLINE', 'OFFLINE', 'ERROR']),
  }),
  /** Köprü bağlandı, koptu, iptal edildi ya da anahtarı yenilendi. */
  'device.bridge.changed': hotelScoped.extend({
    bridgeId: z.string().uuid(),
    status: z.enum(['NEW', 'ONLINE', 'OFFLINE', 'REVOKED']),
    change: z.enum(['CREATED', 'RENAMED', 'TOKEN_ROTATED', 'REVOKED', 'ONLINE', 'OFFLINE']),
  }),
  /** Cihaz tanımı eklendi / değişti / silindi. */
  'device.settings.changed': hotelScoped.extend({
    deviceId: z.string().uuid(),
    change: z.enum(['CREATED', 'UPDATED', 'DELETED']),
  }),

  /* ── Sanal POS (modül 50) ──
     Ödeme linki açıldı, gönderildi, ödeme başladı / sonuçlandı, süresi doldu, iptal edildi, iade istendi / sonuçlandı. Kart bilgisi taşımaz.
     Ödeme folyoya düşünce ayrıca `payment.received` (yöntem VIRTUAL_POS). */
  'payment_gateway.link.changed': hotelScoped.extend({
    linkId: z.string().uuid(),
    /** Online paket siparişin linkinde boş (modül 42'nin public sayfası). */
    reservationId: z.string().uuid().nullable(),
    status: z.enum(['OPEN', 'PROCESSING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED']),
    change: z.enum(['CREATED', 'SENT', 'STARTED', 'SESSION', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED', 'REFUND_REQUESTED', 'REFUNDED', 'REFUND_FAILED', 'REFUND_REJECTED']),
  }),
  'payment_gateway.settings.changed': hotelScoped.extend({ isEnabled: z.boolean(), provider: z.string() }),

  /* ── Temassız uygulamalar (modül 53) ── */
  /** Online check-in gönderildi / onaylandı / düzeltme istendi / giriş yapıldı / belgeleri silindi. Kişisel veri taşımaz. */
  'online_checkin.changed': hotelScoped.extend({
    onlineCheckinId: z.string().uuid(),
    reservationId: z.string().uuid(),
    status: z.enum(['SUBMITTED', 'APPROVED', 'REJECTED', 'COMPLETED']),
    change: z.enum(['SUBMITTED', 'APPROVED', 'REJECTED', 'COMPLETED', 'DOCUMENTS_PURGED']),
  }),
  /** Portal bağlantısı verildi / iptal edildi ya da davet gönderildi. */
  'guest_portal.link.changed': hotelScoped.extend({ reservationId: z.string().uuid(), change: z.enum(['ISSUED', 'REVOKED', 'INVITED']) }),
  'guest_portal.settings.changed': hotelScoped,

  /* ── Anket ve memnuniyet (modül 55) ── */
  /** Misafir anketi cevapladı (kişisel veri taşımaz). Düşük puan takibi açıldıysa `lowScore`. */
  'survey.response.submitted': hotelScoped.extend({ responseId: z.string().uuid(), reservationId: z.string().uuid(), kind: z.enum(['POST_STAY', 'MID_STAY']), npsScore: z.number().int().min(0).max(10).nullable(), lowScore: z.boolean() }),
  /** Açık uçlu cevabın AI etiketi istendi (insight-agent) / yazıldı. */
  'survey.analysis.requested': hotelScoped.extend({ responseId: z.string().uuid() }),
  'survey.analysis.completed': hotelScoped.extend({ responseId: z.string().uuid(), status: z.enum(['DONE', 'FAILED']) }),

  /* ── Misafir yorumları (modül 54) ── insight-agent yorumu etiketler ve cevap önerir; anomali işi olumsuz konu artışında zil çalar. */
  'review.analysis.requested': hotelScoped.extend({ reviewId: z.string().uuid() }),
  'review.analysis.completed': hotelScoped.extend({ reviewId: z.string().uuid(), status: z.enum(['DONE', 'FAILED']) }),
  'reviews.changed': hotelScoped.extend({ area: z.enum(['REVIEW', 'IMPORT', 'ANOMALY']), reviewId: z.string().uuid().nullable().default(null) }),
  /** Öğrenci yurdu (modül 65): ekranlar bununla tazelenir; `entityId` değişen kaydın kimliği (varsa). */
  'dormitory.changed': hotelScoped.extend({
    area: z.enum(['ROOM', 'STUDENT', 'TERM', 'ENROLLMENT', 'ACCESS', 'LEAVE', 'MEAL', 'SETTINGS']),
    entityId: z.string().uuid().nullable().default(null),
  }),
  /** Apart / rezidans (modül 64): ekranlar bununla tazelenir. */
  'apartment.changed': hotelScoped.extend({
    area: z.enum(['UNIT', 'LEASE', 'PERIOD', 'METER', 'SETTINGS']),
    entityId: z.string().uuid().nullable().default(null),
  }),
  /** Klinik (modül 68): ekranlar bununla tazelenir. Hasta adı / klinik bilgi taşımaz (yalnız alan ve kimlik). */
  'clinic.changed': hotelScoped.extend({
    area: z.enum(['APPOINTMENT', 'PATIENT', 'CONSENT', 'CLINICAL', 'PLAN', 'SESSION', 'TRANSFER', 'DOCTOR', 'SERVICE', 'SETUP', 'SETTINGS']),
    entityId: z.string().uuid().nullable().default(null),
  }),
  /**
   * Otelin lisansı (etkin modül listesi) değişti (modül 72): abonelik yazıldı, paketin modülleri değişti, deneme / dönem
   * bitti ya da askıya alındı. Lisans önbelleği bununla temizlenir; paneller menüyü yeniler.
   */
  'license.changed': hotelScoped.extend({
    reason: z.enum(['SUBSCRIPTION_CHANGED', 'PACKAGE_CHANGED', 'EXPIRED', 'SUSPENDED']),
  }),
  /**
   * Giriş güvenliği (modül 71). Gövdelerde e-posta, IP ya da kod yok: yalnız kimlik ve sebep. Var olmayan hesaba yapılan
   * deneme olay üretmez (otel bilinmez); hesap kilidi yine işler.
   */
  'security.login.failed': hotelScoped.extend({
    userId: z.string().uuid(),
    /** `SSO`: doğru e-posta, ama daha önce eşleşenden başka bir Google / Microsoft hesabı. */
    step: z.enum(['PASSWORD', 'TWO_FACTOR', 'SSO']),
    failures: z.number().int().positive(),
    locked: z.boolean(),
  }),
  'security.session.revoked': hotelScoped.extend({
    userId: z.string().uuid(),
    sessionIds: z.array(z.string().uuid()).min(1),
    reason: z.enum(['USER', 'ADMIN', 'PASSWORD_CHANGED', 'DEACTIVATED', 'TWO_FACTOR_RESET', 'TOKEN_REUSE']),
  }),
  'security.two_factor.changed': hotelScoped.extend({
    userId: z.string().uuid(),
    change: z.enum(['ENABLED', 'REPLACED', 'DISABLED', 'RESET', 'CODES_REGENERATED', 'RECOVERY_CODE_USED']),
  }),
  /** Yüz / parmak iziyle giriş (modül 73): cihaz eklendi ya da kaldırıldı. */
  'security.passkey.changed': hotelScoped.extend({ userId: z.string().uuid(), change: z.enum(['ADDED', 'REMOVED']), device: z.string().nullable() }),
  /** Şifremi unuttum: bağlantı gönderildi (REQUESTED), kişi yeni şifresini yazdı (COMPLETED). */
  'security.password.reset': hotelScoped.extend({ userId: z.string().uuid(), step: z.enum(['REQUESTED', 'COMPLETED']) }),
  'security.policy.updated': hotelScoped.extend({ twoFactorRoles: z.array(z.string()) }),
  /** Kurumsal girişte açık yöntemler; `trusted`: telefondaki kod ayrıca sorulmuyor. */
  'security.sso.updated': hotelScoped.extend({ providers: z.array(z.enum(['GOOGLE', 'MICROSOFT'])), trusted: z.boolean() }),
  /** Panele giriş. Cihaz ve IP olayda değil oturum kaydındadır (90 gün sonra silinir). */
  'security.login.succeeded': hotelScoped.extend({ userId: z.string().uuid(), sessionId: z.string().uuid(), twoFactor: z.boolean(), method: z.enum(['PASSWORD', 'GOOGLE', 'MICROSOFT', 'PASSKEY']).default('PASSWORD') }),
  /** Yetki değişikliği: kullanıcı açıldı / kapatıldı, rolü ya da rolün izinleri değişti, zincirde otel erişimi, API anahtarı. */
  'security.permission.changed': hotelScoped.extend({
    change: z.enum([
      'USER_CREATED', 'ROLE_CHANGED', 'DEACTIVATED', 'ACTIVATED', 'MATRIX_CHANGED',
      'HOTEL_ACCESS_GRANTED', 'HOTEL_ACCESS_CHANGED', 'HOTEL_ACCESS_REMOVED', 'API_KEY_CREATED', 'API_KEY_REVOKED',
    ]),
    userId: z.string().uuid().nullable(),
    role: z.string().nullable(),
    previousRole: z.string().nullable(),
  }),
  /** Toplu veri taşıyan dosya indirildi (bordro, muhasebe, belge). */
  'security.data.exported': hotelScoped.extend({
    userId: z.string().uuid(),
    kind: z.enum(['PAYROLL', 'EMPLOYEE_DOCUMENT', 'ACCOUNTING', 'LEDGER_BOOKS', 'AGENCY_BONUS', 'COUPONS']),
    offHours: z.boolean(),
  }),
  /** Bir kişi kısa sürede olağandışı sayıda misafir kartı açtı. */
  'security.data.bulk_read': hotelScoped.extend({
    userId: z.string().uuid(),
    guests: z.number().int().positive(),
    windowMinutes: z.number().int().positive(),
    offHours: z.boolean(),
  }),
  /** Süreli destek erişimi (FlexAI ekibi): istendi → onaylandı → kapandı. Süre dolması ayrıca olay üretmez. */
  'security.access.requested': hotelScoped.extend({ accessId: z.string().uuid(), supportName: z.string().min(1) }),
  'security.access.granted': hotelScoped.extend({ accessId: z.string().uuid(), supportName: z.string().min(1), expiresAt: z.string().datetime() }),
  'security.access.closed': hotelScoped.extend({
    accessId: z.string().uuid(),
    supportName: z.string().min(1),
    outcome: z.enum(['DENIED', 'CANCELLED', 'ENDED']),
    by: z.enum(['HOTEL', 'SUPPORT']),
  }),
  /** Kişisel veriler (KVKK, modül 71): başvurunun adımları, saklama kuralı, verisi silinen misafir. Ad ve iletişim taşınmaz. */
  'privacy.request.changed': hotelScoped.extend({
    requestId: z.string().uuid(),
    change: z.enum(['CREATED', 'LINKED', 'VERIFIED', 'ERASED', 'ANSWERED', 'REJECTED', 'WITHDRAWN']),
  }),
  'privacy.policy.updated': hotelScoped.extend({ autoErase: z.boolean() }),
  'privacy.guest.erased': hotelScoped.extend({ guestId: z.string().uuid(), level: z.enum(['LIMITED', 'FULL']) }),
  /** İlk kurulum sihirbazı (modül 105): boş otel kuruldu (tesis türü, oda tipi / oda sayısı, açılan modül sayısı). */
  'setup.completed': hotelScoped.extend({
    sessionId: z.string().uuid(),
    templateKey: z.string().min(1),
    roomTypes: z.number().int().nonnegative(),
    rooms: z.number().int().nonnegative(),
    seasons: z.number().int().nonnegative(),
    modulesGranted: z.boolean(),
  }),
  /**
   * Uzun iş (modül 69): durumu değişti (sıraya girdi, başladı, ilerledi, bitti, başarısız, iptal). İlerleme haberi seyrek
   * (en sık `JOB_PROGRESS_SIGNAL_MS`); ekran işi `/jobs/:id`'den okur. Otelsiz (platform) işler olay yayınlamaz.
   */
  'job.changed': hotelScoped.extend({ jobId: z.string().uuid(), kind: z.string().min(1).max(60), status: z.enum(['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED']) }),
  /**
   * Self-servis demo (modül 105): demo oteli kuruldu / süresi doluyor / doldu / kalıcı otele çevrildi. Olaylar otel
   * kapsamlıdır; otel yokken (talep, doğrulama bekliyor) olay yayınlanmaz, talep `DemoRequest` kaydında durur.
   */
  'demo.provisioned': hotelScoped.extend({ demoRequestId: z.string().uuid(), templateKey: z.string().min(1), expiresAt: z.string() }),
  'demo.expiring': hotelScoped.extend({ demoRequestId: z.string().uuid(), daysLeft: z.number().int().nonnegative() }),
  'demo.expired': hotelScoped.extend({ demoRequestId: z.string().uuid() }),
  'demo.converted': hotelScoped.extend({ demoRequestId: z.string().uuid(), convertedHotelId: z.string().uuid() }),
  /** Devremülk (modül 66): ekranlar bununla tazelenir. */
  'timeshare.changed': hotelScoped.extend({
    area: z.enum(['OWNER', 'SHARE', 'USAGE', 'SWAP', 'POINTS', 'DUES', 'SETTINGS']),
    entityId: z.string().uuid().nullable().default(null),
  }),
  /** Marina (modül 67): ekranlar bununla tazelenir. */
  'marina.changed': hotelScoped.extend({
    area: z.enum(['PIER', 'BERTH', 'BOAT', 'TARIFF', 'CONTRACT', 'METER', 'SERVICE', 'ORDER', 'SETTINGS']),
    entityId: z.string().uuid().nullable().default(null),
  }),
  /** Dönemin tema özeti istendi (insight-agent) / yazıldı. */
  'survey.insight.requested': hotelScoped.extend({ insightId: z.string().uuid() }),
  'survey.insight.completed': hotelScoped.extend({ insightId: z.string().uuid(), status: z.enum(['READY', 'FAILED']) }),
  /** Takip açıldı / üstlenildi / not eklendi / kapandı / yeniden açıldı. */
  'survey.followup.changed': hotelScoped.extend({ followUpId: z.string().uuid(), change: z.enum(['OPENED', 'ASSIGNED', 'NOTED', 'RESOLVED', 'REOPENED']) }),
  /** Ekran olayı: anket tasarımı, ayar ya da davetler değişti. */
  'survey.settings.changed': hotelScoped.extend({ area: z.enum(['SETTINGS', 'QUESTIONS', 'INVITATIONS']) }),

  /* ── Spa ve spor salonu (modül 57) ──
     Takvim, randevu, ders ve tanım ekranları bunlarla tazelenir (`SPA_EVENTS`). Yükte yalnız kimlikler:
     misafir adı ve tutar socket'e çıkmaz. Folyoya giden ücret yukarıdaki `spa.charged`. */

  /** Randevu / ders kaydı açıldı, değişti, tamamlandı, iptal edildi, gelmedi, geri alındı, odaya yazıldı, yedekten asıla geçti. */
  'spa.appointment.changed': hotelScoped.extend({
    appointmentId: z.string().uuid(),
    sessionId: z.string().uuid().nullable(),
    change: z.enum(['BOOKED', 'WAITLISTED', 'PROMOTED', 'UPDATED', 'PRICED', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'RESTORED', 'CHARGED']),
    source: z.enum(['STAFF', 'PORTAL']),
  }),
  /** Grup dersi seansı açıldı / değişti / yapıldı / iptal edildi. */
  'spa.session.changed': hotelScoped.extend({ sessionId: z.string().uuid(), change: z.enum(['CREATED', 'UPDATED', 'COMPLETED', 'CANCELLED']) }),
  /** Spa kasasında ödeme: alındı, onaya gitti, işlendi, reddedildi, iptali istendi / uygulandı / reddedildi. */
  'spa.payment.changed': hotelScoped.extend({
    appointmentId: z.string().uuid(),
    paymentId: z.string().uuid(),
    change: z.enum(['RECEIVED', 'PENDING', 'POSTED', 'DECLINED', 'VOID_REQUESTED', 'VOIDED', 'VOID_DECLINED']),
  }),
  /** Tanım ya da ayar değişti (hizmet, terapist, oda, blok, ayar). */
  'spa.setup.changed': hotelScoped.extend({ entity: z.enum(['SERVICE', 'THERAPIST', 'ROOM', 'BLOCK', 'SETTINGS']) }),

  /* ── Restoran POS (modül 39) ──
     Masa planı, adisyon ekranı ve mutfak ekranı (modül 40) bunlarla canlı tazelenir
     (`POS_EVENTS`); yükte yalnızca kimlik ve süzgeç alanları. */

  /** Satış noktası, masa, menü grubu / ürünü (tükendi dahil) ya da politika değişti. */
  'pos.setup.changed': hotelScoped.extend({ entity: z.enum(['OUTLET', 'TABLE', 'CATEGORY', 'ITEM', 'SETTINGS']), entityId: z.string().min(1) }),
  /** Adisyon açıldı / değişti / kapandı (masa planı bu olayla tazelenir). */
  'pos.check.changed': hotelScoped.extend({
    checkId: z.string().uuid(),
    outletId: z.string().uuid(),
    tableId: z.string().uuid().nullable(),
    change: z.enum(['OPENED', 'UPDATED', 'BILL', 'ADJUSTED', 'SPLIT', 'MOVED', 'MERGED', 'TRANSFERRED', 'CLOSED', 'VOIDED', 'REOPENED']),
  }),
  /** Sipariş turu mutfağa gönderildi: mutfak ekranı (modül 40) kalemleri istasyonlara dağıtır. */
  'pos.order.sent': hotelScoped.extend({
    checkId: z.string().uuid(),
    orderId: z.string().uuid(),
    outletId: z.string().uuid(),
    stations: z.array(z.string()).max(10),
  }),
  /** Mutfak turunun durumu ilerledi (modül 40 KDS): garson ekranı "hazır"ı bununla görür. */
  'fnb.order.status_changed': hotelScoped.extend({
    checkId: z.string().uuid(),
    orderId: z.string().uuid(),
    outletId: z.string().uuid(),
    seq: z.number().int().min(1),
    status: z.enum(['PREPARING', 'READY', 'SERVED']),
    tableName: z.string().nullable().default(null),
    roomNumber: z.string().nullable().default(null),
  }),
  /** Restoran ödemesi alındı, onaya gitti, onaylandı / reddedildi, iptal edildi. Kasa ekranı da tazelenir. */
  'pos.payment.changed': hotelScoped.extend({
    checkId: z.string().uuid(),
    paymentId: z.string().uuid(),
    change: z.enum(['RECEIVED', 'PENDING', 'POSTED', 'DECLINED', 'VOID_REQUESTED', 'VOIDED', 'VOID_DECLINED']),
  }),
  /** Garson vardiyası açıldı / kapandı. */
  'pos.shift.changed': hotelScoped.extend({ shiftId: z.string().uuid(), change: z.enum(['OPENED', 'CLOSED']) }),
  /**
   * Oda servisi siparişi (modül 41) açıldı / kabul edildi / reddedildi / mutfağa düştü / adım ilerledi / teslim
   * edildi / iptal edildi / tepsisi toplandı. Teslim panosu, hazırlık listesi ve misafir sayfası (modül 53) tazelenir.
   */
  'pos.room_service.changed': hotelScoped.extend({
    orderId: z.string().uuid(),
    outletId: z.string().uuid(),
    reservationId: z.string().uuid(),
    status: z.enum(['REQUESTED', 'SCHEDULED', 'RECEIVED', 'PREPARING', 'READY', 'ON_THE_WAY', 'DELIVERED', 'CANCELLED', 'REJECTED']),
    change: z.enum(['CREATED', 'ACCEPTED', 'REJECTED', 'RELEASED', 'ADVANCED', 'DELIVERED', 'CANCELLED', 'TRAY_COLLECTED', 'UPDATED']),
  }),
  /**
   * Paket sipariş (modül 42) alındı / adım ilerledi / kurye atandı / teslim edildi / iptal edildi / tur eklendi.
   * Paket panosu ve sipariş ekranı tazelenir.
   */
  'pos.delivery.changed': hotelScoped.extend({
    orderId: z.string().uuid(),
    outletId: z.string().uuid(),
    status: z.enum(['RECEIVED', 'PREPARING', 'READY', 'ON_THE_WAY', 'DELIVERED', 'CANCELLED']),
    change: z.enum(['CREATED', 'ADVANCED', 'ASSIGNED', 'DELIVERED', 'CANCELLED', 'UPDATED']),
  }),
  /** Online paket sipariş (müşterinin sayfasından) geldi / ödendi / onaylandı / mutfağa düştü / iptal; ayar değişikliğinde kimlik boş. */
  'pos.online_order.changed': hotelScoped.extend({
    onlineOrderId: z.string().uuid().nullable(),
    status: z.enum(['PENDING_PAYMENT', 'PAID', 'PENDING_CONFIRMATION', 'RELEASED', 'CANCELLED']).nullable(),
    change: z.enum(['CREATED', 'PAID', 'RELEASED', 'CANCELLED', 'SETTINGS']),
  }),
  /**
   * Online paket sipariş Sanal POS ile ödendi (sağlayıcı sonucu doğrulandı; para bankada). Restoran aktörü
   * (fnb-worker) siparişi mutfağa düşürür; kapalıyken "Restoran" manuel görevi. Sipariş bu arada iptal edildiyse
   * aktör iade uyarısı çalar.
   */
  'fnb.online_order.paid': hotelScoped.extend({
    onlineOrderId: z.string().uuid(),
    linkId: z.string().uuid(),
    number: z.string().min(1).max(40),
    amount: moneyText,
    currency: z.string().length(3),
  }),

  /* ── Restoran siparişinin iş olayları (yayıncı modül 39; tüketiciler: fnb-worker, mutfak ekranı 40,
     stok 44). Ekran tazelemesi değil, iş sözleşmesi: yük kendine yeter (tüketici POS tablosunu okumaz). ── */

  /**
   * Sipariş turu mutfağa gönderildi ("Gönder"). Kalemler gönderildiği anki ad, adet, istasyon ve
   * notla; mutfağa gitmeyen (istasyonu NONE) kalemler de listede (tüketici süzer). Tur bir kez
   * yayınlanır (istek kimliğiyle tekrar gönderim yeni tur açmaz).
   */
  'fnb.order.placed': hotelScoped.extend({
    checkId: z.string().uuid(),
    orderId: z.string().uuid(),
    outletId: z.string().uuid(),
    outletName: z.string().min(1),
    /** Adisyon no ("ADS-2026-000123"). */
    number: z.string().min(1).max(40),
    /** Turun sırası (adisyon içinde 1, 2, …). */
    seq: z.number().int().min(1),
    tableName: z.string().nullable(),
    /** Oda servisi turu (modül 41): teslim edilecek oda ve istenen teslim anı (hemen ise boş). Salonda yok. */
    roomNumber: z.string().min(1).max(20).nullable().default(null),
    deliverAt: z.string().datetime().nullable().default(null),
    covers: z.number().int().min(1),
    waiterEmail: z.string().min(1),
    lines: z
      .array(
        z.object({
          lineId: z.string().uuid(),
          menuItemId: z.string().uuid(),
          name: z.string().min(1),
          quantity: z.number().int().min(1),
          station: z.enum(['HOT', 'COLD', 'BAR', 'PASTRY', 'NONE']),
          note: z.string().nullable(),
        }),
      )
      .min(1)
      .max(60),
  }),
  /**
   * Adisyon kapandı (ödendi / odaya yazıldı): ürün başına satılan, ikram edilen ve zayi (hazırlanıp
   * iptal edilen) adet — stok düşümü bunlardan (hazırlanmadan iptal edilen düşülmez). Adisyon
   * yeniden açılıp tekrar kapanırsa yeniden yayınlanır: tüketici adisyon kimliğine göre **son
   * yayını** esas alır (`closedAt` sırası; fark kadar düzeltir).
   */
  'fnb.order.paid': hotelScoped.extend({
    checkId: z.string().uuid(),
    outletId: z.string().uuid(),
    number: z.string().min(1).max(40),
    /** Kapandığı iş günü "YYYY-AA-GG". */
    businessDate: isoDay,
    closedAt: z.string().datetime(),
    grandTotal: moneyText,
    items: z
      .array(
        z.object({
          menuItemId: z.string().uuid(),
          name: z.string().min(1),
          sold: z.number().int().min(0),
          comped: z.number().int().min(0),
          wasted: z.number().int().min(0),
        }),
      )
      .max(400),
  }),

  /* ── Acente bonusu (modül 35) ──
     Prim kuralları, ilerleme paneli ve hak ediş raporu bunlarla canlı tazelenir
     (`AGENCY_BONUS_EVENTS`); yükte yalnızca kimlik. */

  /** Prim kuralı açıldı, düzenlendi, yürürlüğe alındı, iptal edildi ya da (taslak) silindi. */
  'agency.bonus.rule.changed': hotelScoped.extend({
    ruleId: z.string().uuid(),
    agencyId: z.string().uuid(),
    change: z.enum(['CREATED', 'UPDATED', 'ACTIVATED', 'CANCELLED', 'DELETED']),
  }),
  /** Hak ediş hesaplandı / onaya gitti / karar verildi / ödendi / yeniden açıldı. */
  'agency.bonus.changed': hotelScoped.extend({
    bonusId: z.string().uuid(),
    ruleId: z.string().uuid(),
    agencyId: z.string().uuid(),
    change: z.enum(['CALCULATED', 'RECALCULATED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'EXPIRED', 'PAID', 'PAYMENT_REVERTED', 'REOPENED']),
  }),
  /** Acente dönem içinde bir prim kademesine ulaştı (gerçekleşen üretimle; kademe başına bir kez). */
  'agency.bonus.tier_reached': hotelScoped.extend({
    ruleId: z.string().uuid(),
    agencyId: z.string().uuid(),
    tier: z.number().int().min(1),
  }),
  /** Zamanlanmış iş kuralların ilerleme özetini tazeledi (değişen kural sayısı). */
  'agency.bonus.progress.refreshed': hotelScoped.extend({
    rules: z.number().int().min(1),
  }),

  /* ── Promosyon ve kupon (modül 31) ──
     Promosyon listesi / ekranı ve rezervasyon formunun fiyat önizlemesi bunlarla
     canlı tazelenir (`PROMOTION_EVENTS`); yükte yalnızca kimlik. */

  /** Promosyon açıldı, düzenlendi, yayına alındı, durduruldu ya da (kullanılmamış taslak) silindi. */
  'promotion.changed': hotelScoped.extend({
    promotionId: z.string().uuid(),
    change: z.enum(['CREATED', 'UPDATED', 'ACTIVATED', 'PAUSED', 'DELETED']),
  }),
  /** Promosyona kupon üretildi ya da bir kupon kapatıldı / yeniden açıldı. */
  'promotion.coupons.changed': hotelScoped.extend({
    promotionId: z.string().uuid(),
    change: z.enum(['GENERATED', 'DISABLED', 'ENABLED']),
    count: z.number().int().min(1).default(1),
  }),

  /* ── Satış fiyatı ve kanal yönetimi (modül 33) ──
     `rate.changed` satış fiyatının (liste fiyatı) değiştiğini söyler: yayıncıları
     ayarlar (taban fiyat, sezon) ve ileride fiyat planı / yield (modül 28, 34).
     Kanal aktörü (`channel-sync-worker`) bunu ve envanter olaylarını dinleyip
     kanalları "gönderilecek değişiklik var" diye işaretler; gönderim zamanlanmış
     işte, birleştirilerek ve kanalın hız sınırına uyarak yapılır. Kanal ekranları
     `CHANNEL_EVENTS` ile canlı tazelenir; yükte yalnızca kimlik. */

  /**
   * Satış fiyatı değişti. `roomTypeIds` boşsa bütün oda tipleri; `from` / `to`
   * boşsa bütün tarihler (iki uç dahil, otelin günü).
   */
  'rate.changed': hotelScoped.extend({
    roomTypeIds: z.array(z.string().uuid()).max(500).default([]),
    from: isoDay.nullable().default(null),
    to: isoDay.nullable().default(null),
    /** Değişikliğin kaynağı ("Sezon: Yaz", "Taban fiyat: Standart") — iz için. */
    reason: z.string().min(1).max(200),
  }),
  /** Kanal açıldı, ayarı / eşleştirmesi değişti, senkrona alındı, durduruldu ya da silindi. */
  'channel.changed': hotelScoped.extend({
    channelId: z.string().uuid(),
    change: z.enum(['CREATED', 'UPDATED', 'MAPPINGS_SAVED', 'ACTIVATED', 'PAUSED', 'DELETED', 'WEBHOOK_SET']),
  }),
  /** Kanala stop-sale eklendi ya da kaldırıldı. */
  'channel.stop_sale.changed': hotelScoped.extend({
    channelId: z.string().uuid(),
    change: z.enum(['ADDED', 'REMOVED']),
  }),
  /** Senkron işi bitti (log satırı yazıldı): gönderim, tam eşitleme, rezervasyon alımı, takvim okuma. */
  'channel.synced': hotelScoped.extend({
    channelId: z.string().uuid(),
    logId: z.string().uuid(),
    kind: z.enum(['DELTA', 'FULL', 'BOOKINGS', 'ICAL_IMPORT', 'SETUP']),
    status: z.enum(['SUCCESS', 'PARTIAL', 'FAILED']),
  }),
  /**
   * Kanaldan rezervasyon revizyonu geldi (yeni, değişiklik ya da iptal) ve
   * kalıcı olarak saklandı. Kanal aktörü rezervasyonu açar / değiştirir / iptal
   * eder; yapamazsa personele görev düşer.
   */
  'channel.booking.received': hotelScoped.extend({
    channelId: z.string().uuid(),
    bookingId: z.string().uuid(),
    revisionId: z.string().uuid(),
  }),
  /** Kanal rezervasyonunun bizdeki durumu değişti (işlendi, doğrulanmalı, elle işlenmeli, kapatıldı). */
  'channel.booking.changed': hotelScoped.extend({
    channelId: z.string().uuid(),
    bookingId: z.string().uuid(),
    state: z.enum(['PENDING', 'PROCESSED', 'REVIEW', 'ATTENTION']),
  }),

  /* ── Ödeme (modül 17) ──
     Folyo ekranı (bakiye) ve kasa görünümü bunlarla canlı tazelenir
     (`PAYMENT_EVENTS`). Tutar folyonun para biriminde (`amount`, iade ve
     iptal kaydında eksi); socket'e yalnızca kimlikler çıkar. Folyo aktörü
     işlenen ödemeden sonra çıkmış misafirin bakiyesi sıfırlandıysa folyoyu
     kapatır; gece kapanışı (18) kasayı veritabanından okur. */

  /** Ödeme ya da iade onaya gitti (eşik üstü ödeme, her iade): bakiyeye henüz girmedi. */
  'payment.requested': paymentEvent.extend({ kind: z.enum(['PAYMENT', 'REFUND', 'PAID_OUT']), approvalId: z.string().uuid() }),
  /** Ödeme işlendi (doğrudan ya da onaylanınca): bakiye düştü. */
  'payment.received': paymentEvent.extend({
    ...balanceChange,
    method: z.string().min(1),
    source: z.string().min(1),
    amount: moneyText,
    currency: z.string().length(3),
    approvalId: z.string().uuid().nullable().default(null),
  }),
  /** Misafir adına kasadan ödendi (paid out): bakiye arttı, kasa azaldı. */
  'payment.paid_out': paymentEvent.extend({
    ...balanceChange,
    amount: moneyText,
    currency: z.string().length(3),
    approvalId: z.string().uuid().nullable().default(null),
  }),
  /** İade işlendi (onaylandı): bakiye arttı, para misafire döndü. */
  'payment.refunded': paymentEvent.extend({
    ...balanceChange,
    method: z.string().min(1),
    amount: moneyText,
    currency: z.string().length(3),
    approvalId: z.string().uuid(),
  }),
  /**
   * Onay bekleyen ödeme / iade işlenmedi: reddedildi, süresi doldu ya da
   * onaylandığında folyo kapanmıştı (yalnızca yarışla).
   */
  'payment.declined': paymentEvent.extend({
    kind: z.enum(['PAYMENT', 'REFUND', 'PAID_OUT']),
    approvalId: z.string().uuid(),
    outcome: z.enum(['DENIED', 'EXPIRED', 'FOLIO_CLOSED']),
  }),
  /** Hatalı ödeme girişi için iptal istendi (onaya gitti). */
  'payment.void_requested': paymentEvent.extend({ approvalId: z.string().uuid() }),
  /**
   * Ödeme iptal edildi: iptal kaydı (ters tutar) işlendi. Onaylı iptalde
   * `approvalId` dolu; sistemin geri alması (giriş geri alındı → teminat) boş.
   */
  'payment.voided': paymentEvent.extend({
    ...balanceChange,
    reversalId: z.string().uuid(),
    amount: moneyText,
    currency: z.string().length(3),
    approvalId: z.string().uuid().nullable().default(null),
  }),
  /** Ödeme iptali reddedildi ya da süresi doldu: ödeme olduğu gibi kalır. */
  'payment.void_declined': paymentEvent.extend({
    approvalId: z.string().uuid(),
    outcome: z.enum(['DENIED', 'EXPIRED', 'FOLIO_CLOSED']),
  }),
  /** Günün döviz kurları girildi / düzeltildi. */
  'exchange_rate.updated': hotelScoped.extend({
    date: isoDay,
    currencies: z.array(z.string().length(3)).min(1).max(20),
  }),
});

/** @typedef {keyof typeof EVENT_CATALOG} EventName */

/**
 * Event adının katalogda olup olmadığını söyler.
 * @param {string} name
 */
export function isKnownEvent(name) {
  return Object.hasOwn(EVENT_CATALOG, name);
}

/**
 * Gövdeyi katalogdaki şemaya göre doğrular.
 * @param {string} name
 * @param {unknown} payload
 * @returns {Record<string, unknown>}
 */
export function validatePayload(name, payload) {
  const schema = EVENT_CATALOG[name];
  if (!schema) {
    throw new Error(`Bilinmeyen event: "${name}". Önce shared/core/events/catalog.js içinde tanımlayın.`);
  }
  const result = schema.safeParse(payload);
  if (!result.success) {
    const detail = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join(', ');
    throw new Error(`"${name}" event gövdesi geçersiz — ${detail}`);
  }
  return result.data;
}

/** Cache invalidation gibi toplu dinlemeler için: ayar değişikliği event'leri. */
export const SETTINGS_CHANGED_EVENTS = Object.freeze(
  Object.keys(EVENT_CATALOG).filter((name) => name.startsWith('settings.')),
);

/**
 * Müsaitliği etkileyen her şey: oda eklenmesi, atanması, arıza kaydı ve
 * misafir giriş-çıkışı. Canlı güncellenen ekranlar (modül 5 oda planı, socket
 * yayını) bu listeyi dinleyerek yeniden hesaplar. Müsaitliğin kendisi
 * cache'lenmez — bkz. `hotel/backend/src/modules/rooms/service.js`.
 */
export const INVENTORY_CHANGED_EVENTS = Object.freeze([
  'inventory.room.created',
  'inventory.room.updated',
  'inventory.room.deleted',
  'room.assigned',
  'room.unassigned',
  'room.blocked',
  'room.unblocked',
  'reservation.created',
  'reservation.updated',
  'reservation.cancelled',
  'reservation.no_show',
  'reservation.reinstated',
  'guest.checked_in',
  'guest.checked_out',
  'guest.check_in_reverted',
  'guest.check_out_reverted',
  // Allotment (modül 30): kota değişikliği satılabilir oda sayısını değiştirir
  // (kanal senkronu ve canlı ekranlar tazelenir).
  'agency.allotment.changed',
]);

/**
 * Envanteri **artırabilen** değişiklikler: bekleme listesi bunlardan sonra
 * taranır (yer açıldı mı). Tarih değişikliği ve oda tipi düzenlemesi iki
 * yöne de gidebildiği için listede.
 */
export const INVENTORY_RELEASING_EVENTS = Object.freeze([
  'inventory.room.created',
  'inventory.room.updated',
  'room.unblocked',
  'reservation.updated',
  'reservation.cancelled',
  'reservation.no_show',
  'guest.checked_out',
  // Kota azaltma / silme genel havuza yer açabilir (iki yöne gidebilen değişiklik).
  'agency.allotment.changed',
]);

/**
 * Canlı ekranları (oda planı, oda listesi) etkileyen her şey: envanter
 * değişiklikleri + oda durumu (Boş/Dolu, Kirli/Temiz). Socket yayını ve canlı
 * ekranların okuma önbelleği bu listeyi kullanır — ikisi ayrışırsa ekran ya
 * haber alır ama eski cevabı görür ya da hiç haber almaz.
 */
export const LIVE_VIEW_EVENTS = Object.freeze([
  ...new Set([...INVENTORY_CHANGED_EVENTS, 'room.status.changed', 'reservation.confirmed']),
]);

/**
 * Misafir kartının ekranlara yansıyan değişikliği: ad, VIP, sorunlu ve sadık işaretleri rezervasyon listesinde, ön büroda
 * ve oda planında görünür. Envanteri değiştirmez (`INVENTORY_CHANGED_EVENTS`'e girmez: kanal senkronunu tetiklemesin).
 */
export const GUEST_CARD_EVENTS = Object.freeze(['guest.card.updated', 'guest.card.merged']);

/** Rezervasyon listesi ve detayını etkileyen event'ler (canlı yayın: `reservations.changed`). */
export const RESERVATIONS_CHANGED_EVENTS = Object.freeze([
  ...GUEST_CARD_EVENTS,
  'reservation.created',
  'reservation.updated',
  'reservation.confirmed',
  'reservation.cancelled',
  'reservation.no_show',
  'reservation.reinstated',
  'room.assigned',
  'room.unassigned',
  'guest.checked_in',
  'guest.checked_out',
  'guest.check_in_reverted',
  'guest.check_out_reverted',
  'waitlist.changed',
]);

/** Gelen kutusunu etkileyen event'ler (canlı yayın: `messaging.changed`). */
export const MESSAGING_CHANGED_EVENTS = Object.freeze([
  'guest.message.received',
  'guest.message.reply',
  'guest.message.delivery',
  'guest.intent.detected',
  'conversation.updated',
  'conversation.read',
]);

/** İstek listesini etkileyen event'ler (canlı yayın: `requests.changed`). */
export const REQUESTS_CHANGED_EVENTS = Object.freeze(['guest.request.created', 'guest.request.updated']);

/** Bildirim geçmişini etkileyen event'ler (canlı yayın: `notifications.changed`). */
export const NOTIFICATIONS_CHANGED_EVENTS = Object.freeze([
  'notification.send.requested',
  'notification.sent',
  'notification.delivered',
  'notification.failed',
  'notification.cancelled',
  'notification.template.saved',
  'notification.channel.updated',
]);

/** Zil (canlı yayın: `staff.alerts`). */
export const STAFF_ALERT_EVENTS = Object.freeze(['staff.alert.raised']);

/** Manuel görev listesini ve rozetini etkileyen event'ler (canlı yayın: `manual-tasks.changed`). */
export const MANUAL_TASK_EVENTS = Object.freeze(['manual_task.created', 'manual_task.updated']);

/**
 * Folyo ekranlarını ve bakiyeleri etkileyen event'ler (canlı yayın:
 * `folios.changed`). `folio.room_charges.due` iç tetikleyicidir, listede yok.
 */
export const FOLIO_EVENTS = Object.freeze(
  Object.keys(EVENT_CATALOG).filter((name) => name.startsWith('folio.') && name !== 'folio.room_charges.due'),
);

/**
 * Ödeme olayları (modül 17): folyo ekranı (bakiye, ödemeler) ve kasa
 * görünümü bunlarla tazelenir (canlı yayın: `folios.changed`, `cash.changed`).
 */
export const PAYMENT_EVENTS = Object.freeze(Object.keys(EVENT_CATALOG).filter((name) => name.startsWith('payment.')));

/** Kasa görünümünü ve kur ekranını etkileyen olaylar (canlı yayın: `cash.changed`). */
/** Kasa: folyo ödemeleri, kur ve etkinlik ödemeleri (modül 37, kaynak "Etkinlik"). */
export const CASH_EVENTS = Object.freeze([...PAYMENT_EVENTS, 'exchange_rate.updated', 'banquet.payment.changed', 'pos.payment.changed', 'spa.payment.changed']);

/** Minibar / çamaşırhane ekranlarını etkileyen olaylar (canlı yayın: `extras.changed`, modül 19). */
export const EXTRAS_EVENTS = Object.freeze(['minibar.recorded', 'laundry.order.changed', 'extras.catalog.changed']);

/** Kayıp eşya ekranlarını etkileyen olaylar (canlı yayın: `lost-items.changed`, modül 21). */
export const LOST_ITEM_EVENTS = Object.freeze(['lost_item.recorded', 'lost_item.changed', 'lost_items.settings.changed']);

/** Kat hizmeti ekranlarını etkileyen olaylar (canlı yayın: `housekeeping.changed`, modül 14). */
export const HOUSEKEEPING_EVENTS = Object.freeze([
  'housekeeping.task.created',
  'housekeeping.task.changed',
  'housekeeping.tasks.assigned',
  'housekeeping.tasks.generated',
  'housekeeping.task.started',
  'housekeeping.task.completed',
  'housekeeping.room.inspected',
  'housekeeping.issue.reported',
]);

/** Tahmin (modül 25): eşik değişince açık günlük durum ekranları yeniden işaretler (`inventory.changed` kanalı). */
export const FORECAST_EVENTS = Object.freeze(['forecast.settings.changed']);

/** Bütçe (modül 27): bütçe ve sapma ekranı bunlarla tazelenir (`budget.changed` kanalı). */
export const BUDGET_EVENTS = Object.freeze([
  'budget.changed',
  'budget.expense_items.changed',
  'budget.actuals.changed',
  'budget.commentary.requested',
  'budget.commentary.completed',
]);

/** Rapor asistanı (modül 24): soru cevaplandı, kayıtlı rapor değişti (`report-chat.changed` kanalı). */
export const REPORT_CHAT_EVENTS = Object.freeze(['report.question.asked', 'report.question.completed', 'report.saved.changed', 'report.definition.changed']);

/** Acente ve kontrat (modül 29): ekranlar bunlarla tazelenir (`agencies.changed` kanalı). */
export const AGENCY_EVENTS = Object.freeze(['agency.changed', 'agency.contract.changed', 'agency.stop_sale.changed', 'agency.allotment.changed']);

/** Restoran POS (modül 39), oda servisi (41) ve paket servis (42): masa planı, adisyon, vardiya, teslim / paket panosu ve tanım ekranları (`pos.changed` kanalı). */
export const POS_EVENTS = Object.freeze([
  'pos.setup.changed',
  'pos.check.changed',
  'pos.order.sent',
  'pos.payment.changed',
  'pos.shift.changed',
  'pos.room_service.changed',
  'pos.delivery.changed',
  'pos.online_order.changed',
  'fnb.order.status_changed',
]);

/** Mutfak ekranı (modül 40 KDS): yeni tur düşer, durum ilerler, adisyon kapanır/iptal olur. */
export const KITCHEN_EVENTS = Object.freeze(['fnb.order.placed', 'fnb.order.status_changed', 'pos.check.changed']);

/** Banket / etkinlik (modül 37): ekranlar bunlarla tazelenir (`banquet.changed` kanalı). */
export const BANQUET_EVENTS = Object.freeze([
  'banquet.venue.changed',
  'banquet.equipment.changed',
  'banquet.client.changed',
  'banquet.settings.changed',
  'banquet.event.changed',
  'banquet.menu.changed',
  'banquet.document.changed',
  'banquet.payment.changed',
]);

/** Reçete ve malzeme kartı (modül 43): ekranlar bunlarla tazelenir (`recipes.changed` kanalı). */
export const RECIPE_EVENTS = Object.freeze(['recipe.stock_item.changed', 'recipe.changed']);

/** Satın alma talebi (modül 43 / 45): ekranlar bunlarla tazelenir (`purchasing.changed` kanalı). */
export const PURCHASE_EVENTS = Object.freeze(['purchase.request.changed', 'purchase.supplier.changed', 'purchase.round.changed', 'purchase.order.changed', 'purchase.goods.received']);

/** Stok (modül 45 / 44): stok ekranları bunlarla tazelenir (`stock.changed` kanalı). */
export const STOCK_EVENTS = Object.freeze(['stock.changed']);

/** Demirbaş ve amortisman (modül 46): liste, kart, sayım, amortisman ve garanti ekranları (`assets.changed` kanalı). */
export const ASSET_EVENTS = Object.freeze(['asset.changed', 'asset.count.changed', 'asset.depreciation.changed', 'asset.settings.changed']);

/** Ön muhasebe (modül 47): cari, kasa / banka, çek / senet ve fiş ekranları (`accounting.changed` kanalı). */
export const ACCOUNTING_EVENTS = Object.freeze(['accounting.account.changed', 'accounting.treasury.changed', 'accounting.posted', 'accounting.voucher.changed', 'accounting.instrument.changed', 'accounting.settings.changed']);

/** Genel muhasebe (modül 48) ve e-Defter (49): hesap planı, yevmiye, mizan, e-Defter ekranları (`ledger.changed` kanalı). */
export const LEDGER_EVENTS = Object.freeze(['ledger.changed', 'edefter.changed', 'accounting.export.changed']);

/** Fatura ve e-belge (modül 16 / 49): ekranlar bunlarla tazelenir (`invoices.changed` kanalı). */
export const INVOICE_EVENTS = Object.freeze(['invoice.changed', 'invoice.settings.changed']);

/** Personel ve bordro (modül 51): ekranlar bunlarla tazelenir (`payroll.changed` kanalı). */
export const PAYROLL_EVENTS = Object.freeze(['employee.changed', 'payroll.run.changed', 'payroll.settings.changed']);

/** İK (modül 52): izin, vardiya, puantaj, belge ekranları (`hr.changed` kanalı). */
export const HR_EVENTS = Object.freeze(['hr.leave.changed', 'hr.changed', 'employee.changed']);

/** Sadakat (modül 56): üyeler, puan, seviye, ayar ekranları (`loyalty.changed` kanalı). */
export const LOYALTY_EVENTS = Object.freeze(['loyalty.points.changed', 'loyalty.tier.changed', 'loyalty.changed']);
/** KBS (modül 58): bildirim listesi, mutabakat, ayar (`kbs.changed` kanalı). */
export const KBS_EVENTS = Object.freeze(['kbs.notification.changed', 'kbs.settings.changed']);
/** Donanım (modül 62): cihazlar, köprüler, komutlar, rezervasyondaki kart / hat kartı (`devices.changed` kanalı). */
export const DEVICE_EVENTS = Object.freeze(['device.command.changed', 'device.status.changed', 'device.bridge.changed', 'device.settings.changed']);
/** Sanal POS (modül 50): ödeme linkleri, işlemler, ayar (`payment-gateway.changed` kanalı). */
export const PAYMENT_GATEWAY_EVENTS = Object.freeze(['payment_gateway.link.changed', 'payment_gateway.settings.changed']);

/** Misafir portalı ve online check-in (modül 53): ekranlar bunlarla tazelenir (`guest-portal.changed` kanalı). */
export const GUEST_PORTAL_EVENTS = Object.freeze(['online_checkin.changed', 'guest_portal.link.changed', 'guest_portal.settings.changed']);

/** Spa ve spor salonu (modül 57): ekranlar bunlarla tazelenir (`spa.changed` kanalı). */
export const SPA_EVENTS = Object.freeze(['spa.appointment.changed', 'spa.session.changed', 'spa.payment.changed', 'spa.setup.changed']);

/** Anket ve memnuniyet (modül 55): ekranlar bunlarla tazelenir (`surveys.changed` kanalı). */
/** Misafir yorumları (modül 54): liste, ayrıntı, trend (`reviews.changed` kanalı). */
export const REVIEW_EVENTS = Object.freeze(['review.analysis.completed', 'reviews.changed']);
/** Öğrenci yurdu (modül 65): `dormitory.changed` kanalı. */
export const DORM_EVENTS = Object.freeze(['dormitory.changed']);
/** Marina (modül 67): `marina.changed` kanalı. */
export const MARINA_EVENTS = Object.freeze(['marina.changed']);
/** Apart (modül 64). */
export const APARTMENT_EVENTS = Object.freeze(['apartment.changed']);
/** Devremülk (modül 66). */
export const TIMESHARE_EVENTS = Object.freeze(['timeshare.changed']);
/** Klinik (modül 68). */
export const CLINIC_EVENTS = Object.freeze(['clinic.changed']);
export const SURVEY_EVENTS = Object.freeze(['survey.response.submitted', 'survey.analysis.completed', 'survey.insight.requested', 'survey.insight.completed', 'survey.followup.changed', 'survey.settings.changed']);

/** Acente bonusu (modül 35): ekranlar bunlarla tazelenir (`agency-bonus.changed` kanalı). */
export const AGENCY_BONUS_EVENTS = Object.freeze([
  'agency.bonus.rule.changed',
  'agency.bonus.changed',
  'agency.bonus.tier_reached',
  'agency.bonus.progress.refreshed',
]);

/** Promosyon ve kupon (modül 31): ekranlar bunlarla tazelenir (`promotions.changed` kanalı). */
export const PROMOTION_EVENTS = Object.freeze(['promotion.changed', 'promotion.coupons.changed']);

/** Kanal yönetimi (modül 33): ekranlar bunlarla tazelenir (`channel-manager.changed` kanalı). */
export const CHANNEL_EVENTS = Object.freeze([
  'channel.changed',
  'channel.stop_sale.changed',
  'channel.synced',
  'channel.booking.received',
  'channel.booking.changed',
]);

/** Onay kuyruğunu etkileyen event'ler (canlı yayın: `approvals.changed`). */
export const APPROVAL_EVENTS = Object.freeze([
  'approval.requested',
  'approval.granted',
  'approval.denied',
  'approval.expired',
]);
