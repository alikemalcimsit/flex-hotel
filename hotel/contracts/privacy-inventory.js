/**
 * Kişisel veri envanteri (KVKK, modül 71): hangi tabloda kimin hangi bilgisi duruyor, ne zaman siliniyor.
 *
 * Kural (FLEXAI-2.0 §3, ilke 5): yeni bir kişisel veri alanı ekleyen modül onu buraya yazar. Unutulursa
 * `backend/src/modules/privacy/inventory.test.js` kırılır.
 *
 * `rule`: süresi `RETENTION_RULES`'tan (otel ayarlar), silmeyi KVKK işi yapar.
 * `fixed`: süresi sabit ya da başka bir yerde yönetilir:
 * - `PHOTO` — misafir portalı ayarındaki gün sayısı, portalın kendi işi siler
 * - `SESSION` — oturum ve cihaz bilgisi 90 gün (`lib/sessions.js`)
 * - `INVOICE` — vergi ve ticaret mevzuatı: 10 yıl; sistem silmez
 * - `AUDIT` — kim neyi değiştirdi kaydı: silinen misafirin adı, numarası içinden çıkarılır, kaydın kendisi kalır
 * - `CLINIC` — klinik ekranındaki saklama süresi
 * - `RELATION` — iş ilişkisi sürdükçe; otel kendisi siler
 */
const entry = (key, subject, source, sources) => Object.freeze({ key, subject, rule: null, fixed: null, ...source, sources: Object.freeze(sources) });

export const DATA_INVENTORY = Object.freeze([
  entry('GUEST_CARD', 'GUEST', { rule: 'GUEST_CARD' }, {
    Guest: ['firstName', 'lastName', 'phone', 'email', 'nationality', 'idNumber', 'birthDate', 'gender', 'birthPlace', 'fatherName', 'motherName', 'notes', 'preferences', 'tags', 'residenceCountry', 'language', 'vipLevel', 'memberships', 'problemReason', 'company', 'jobTitle'],
    GuestAddress: ['companyName', 'taxOffice', 'taxNumber', 'street', 'district', 'city', 'postalCode', 'country'],
    GuestContact: ['value', 'matchKey', 'label'],
    GuestPreference: ['value'],
    GuestNote: ['body'],
    Reservation: ['vehiclePlate', 'notes', 'vipLevel', 'chargesBlockedReason'],
    ReservationAlert: ['message'],
    KbsNotification: ['guestName', 'documentMasked', 'nationality'],
    PosRoomCharge: ['guestName'],
    SpaRoomCharge: ['guestName'],
  }),
  entry('RESIDENT', 'GUEST', { rule: 'GUEST_CARD' }, {
    DormStudent: ['studentNo', 'cardUid', 'dietNote', 'notes'],
    DormGuardian: ['name', 'phone', 'email', 'notes'],
    DormAccessLog: ['cardUid', 'note'],
    DormLeave: ['reason', 'destination'],
    MarinaBoat: ['registrationNo', 'captainName', 'captainPhone', 'insurancePolicyNo', 'notes'],
    TimeshareOwner: ['notes'],
    Lease: ['notes'],
  }),
  entry('PROSPECT', 'GUEST', { rule: 'PROSPECT' }, {
    Lead: ['name', 'phone', 'email', 'notes'],
    CallLog: ['phone', 'recordingRef', 'summary'],
    WaitlistEntry: ['firstName', 'lastName', 'phone', 'email', 'notes'],
  }),
  entry('MESSAGES', 'GUEST', { rule: 'MESSAGES' }, {
    Conversation: ['externalId', 'displayName', 'summary', 'lastMessagePreview'],
    Message: ['text', 'externalId'],
    ConversationAiState: ['summary'],
    Notification: ['recipient', 'recipientName', 'subject', 'body', 'params'],
    GuestRequest: ['title', 'description', 'resolutionNote'],
  }),
  entry('CHECKIN_FORM', 'GUEST', { rule: 'CHECKIN_FORM' }, {
    OnlineCheckin: ['guest', 'companions', 'searchText', 'vehiclePlate', 'note', 'signatureKey'],
  }),
  entry('CHECKIN_PHOTO', 'GUEST', { fixed: 'PHOTO' }, { OnlineCheckinDocument: ['contentType'] }),
  entry('ORDERS', 'GUEST', { rule: 'ORDERS' }, {
    DeliveryOrder: ['customerName', 'phone', 'address', 'addressNote', 'note'],
    OnlineOrder: ['customerName', 'phone', 'address', 'addressNote', 'note'],
    RoomServiceOrder: ['guestName', 'note'],
    SpaAppointment: ['customerName', 'customerPhone', 'note'],
    HouseAccount: ['name', 'phone', 'email', 'note'],
  }),
  entry('FEEDBACK', 'GUEST', { rule: 'FEEDBACK' }, {
    SurveyResponse: ['commentText', 'searchText', 'aiSummary'],
    SurveyAnswer: ['text'],
    SurveyFollowUpNote: ['text'],
    Review: ['authorName', 'text', 'externalId'],
  }),
  entry('LOST_ITEM', 'GUEST', { rule: 'LOST_ITEM' }, {
    LostItem: ['receiverName', 'shippingAddress', 'returnNote'],
    LostItemNote: ['text'],
    LostItemPhoto: ['contentType'],
  }),
  entry('CHANNEL', 'GUEST', { rule: 'CHANNEL' }, {
    ChannelBooking: ['guestName'],
    ChannelBookingRevision: ['payload'],
  }),
  entry('CLINIC', 'GUEST', { fixed: 'CLINIC' }, { ClinicPatient: ['birthDate', 'gender', 'clinicalSealed', 'adminNote'] }),
  entry('INVOICE', 'GUEST', { fixed: 'INVOICE' }, {
    Invoice: ['buyerName', 'buyerTaxNumber', 'buyer'],
    Folio: ['payerName'],
    PaymentLink: ['cardLast4'],
    LedgerAccount: ['contactName', 'phone', 'email', 'address', 'taxNumber'],
    TaxpayerLookup: ['taxNumber'],
  }),
  entry('STAFF', 'STAFF', { rule: 'STAFF' }, {
    Employee: ['firstName', 'lastName', 'nationality', 'nationalId', 'birthDate', 'phone', 'email', 'address', 'disabilityDegree', 'iban', 'notes'],
    EmployeeDocument: ['fileKey', 'title', 'note'],
    PayrollEntry: ['iban'],
  }),
  entry('STAFF_ACCOUNT', 'STAFF', { fixed: 'SESSION' }, {
    User: ['email', 'name'],
    UserSession: ['ip', 'userAgent'],
    PushSubscription: ['endpoint'],
    PasswordReset: ['email'],
    UserSsoIdentity: ['subject', 'email'],
    SpaTherapist: ['gender', 'phone'],
    LostItem: ['foundByName'],
    Event: ['ownerEmail'],
    PosShift: ['waiterEmail'],
    PosCheck: ['waiterEmail'],
  }),
  entry('AUDIT', 'BOTH', { fixed: 'AUDIT' }, {
    AuditLog: ['before', 'after'],
    EventLog: ['payload'],
    SupportAccess: ['supportName'],
  }),
  entry('REQUESTS', 'GUEST', { rule: 'REQUESTS' }, { PrivacyRequest: ['name', 'contact', 'message', 'answer', 'verifyNote'] }),
  entry('BUSINESS', 'BUSINESS', { fixed: 'RELATION' }, {
    Agency: ['contactName', 'phone', 'email', 'address', 'taxNumber'],
    Supplier: ['contactName', 'phone', 'email', 'address', 'taxNumber'],
    EventClient: ['contactName', 'phone', 'email', 'address', 'taxNumber'],
    ApiClient: ['contactEmail'],
  }),
]);

export const INVENTORY_KEYS = Object.freeze(DATA_INVENTORY.map((row) => row.key));

/** Adı kişisel veriye benzeyen ama kişiye ait olmayan alanlar ve sebebi (envanter testi bunları atlar). */
export const NOT_PERSONAL_FIELDS = Object.freeze({
  Hotel: 'otelin kendi bilgisi',
  DormRoom: 'odanın kız / erkek ayrımı',
  InvoiceSettings: 'otelin kendi bilgisi',
  PayrollSettings: 'otelin kendi bilgisi',
  EDefterSettings: 'otelin kendi bilgisi',
  EDefterPeriod: 'otelin kendi bilgisi',
  TreasuryAccount: 'otelin kendi hesabı',
  InvoiceTaxCode: 'vergi tanımı',
  TestTaxpayer: 'uydurma mükellef (test ortamı)',
  SurveyQuestion: 'otelin yazdığı soru',
  BudgetCommentary: 'bütçe yorumu',
  ChannelAriState: 'kanaldaki oda kodu',
  EventDocument: 'şirketle yapılan sözleşme dosyası',
  AccountingExportBatch: 'muhasebe dosyasının yeri',
  PlatformUser: 'FlexAI çalışanı; otelin verisi değil',
  DemoRequest: 'FlexAI satış kaydı; kendi süresiyle silinir (demo/lifecycle.js)',
});

/** Envanterin insan diliyle karşılığı: ekranda ve kişiye verilen dökümde (Kanun md. 11). */
export const INVENTORY_TEXTS = Object.freeze({
  tr: Object.freeze({
    GUEST_CARD: { title: 'Misafir kartı ve konaklama kaydı', data: 'Ad, kimlik, iletişim, adres, tercihler, konaklama tarihleri', purpose: 'Rezervasyon, giriş ve polise bildirim', basis: 'Sözleşme ve yasal zorunluluk (1774 sayılı Kanun)' },
    RESIDENT: { title: 'Yurt, marina ve kira kaydı', data: 'Öğrenci no, veli, tekne ve kaptan bilgisi', purpose: 'Uzun süreli konaklamanın yürütülmesi', basis: 'Sözleşme' },
    PROSPECT: { title: 'Teklif isteyen ve bekleme listesindeki kişiler', data: 'Ad, telefon, e-posta, görüşme notu', purpose: 'Teklif vermek, boşalan odayı haber vermek', basis: 'Sözleşme öncesi görüşme' },
    MESSAGES: { title: 'Mesajlar, istekler ve bildirimler', data: 'Yazışma, telefon, e-posta', purpose: 'Soruları cevaplamak, konaklamayı haber vermek', basis: 'Sözleşme' },
    CHECKIN_FORM: { title: 'Online check-in formu ve imza', data: 'Kimlik, refakatçiler, plaka, imza', purpose: 'Girişi hızlandırmak, konaklama belgesi', basis: 'Yasal zorunluluk' },
    CHECKIN_PHOTO: { title: 'Pasaport fotoğrafı', data: 'Online check-in\'de yüklenen pasaport görüntüsü', purpose: 'Belge bilgisini kontrol etmek', basis: 'Açık rıza' },
    ORDERS: { title: 'Sipariş, spa ve müşteri hesabı', data: 'Ad, telefon, e-posta, teslimat adresi, not', purpose: 'Siparişi, randevuyu ve hesabı yürütmek', basis: 'Sözleşme' },
    FEEDBACK: { title: 'Anket ve yorumlar', data: 'Yazılan yorum, yazanın adı', purpose: 'Hizmeti iyileştirmek', basis: 'Meşru menfaat' },
    LOST_ITEM: { title: 'Kayıp eşya teslimi', data: 'Teslim alan, kargo adresi, eşya fotoğrafı', purpose: 'Eşyayı sahibine ulaştırmak', basis: 'Yasal zorunluluk' },
    CHANNEL: { title: 'Kanaldan gelen rezervasyon', data: 'Ad ve kanalın gönderdiği içerik', purpose: 'Rezervasyonu almak, uyuşmazlıkta göstermek', basis: 'Sözleşme' },
    CLINIC: { title: 'Klinik dosyası', data: 'Sağlık verisi (şifreli)', purpose: 'Teşhis ve tedavi', basis: 'Sağlık hizmeti (Kanun md. 6)' },
    INVOICE: { title: 'Fatura ve cari', data: 'Ad ya da unvan, vergi / kimlik no, adres', purpose: 'Fatura kesmek, muhasebe', basis: 'Yasal zorunluluk (vergi ve ticaret mevzuatı)' },
    STAFF: { title: 'Personel özlük ve bordro', data: 'Kimlik, iletişim, IBAN, belgeler', purpose: 'İş ilişkisi, bordro, SGK bildirimi', basis: 'Yasal zorunluluk (İş Kanunu, 5510)' },
    STAFF_ACCOUNT: { title: 'Personel hesabı ve oturumlar', data: 'E-posta, cihaz, IP adresi, telefonun bildirim adresi', purpose: 'Sisteme giriş ve hesap güvenliği', basis: 'Meşru menfaat' },
    AUDIT: { title: 'İşlem ve güvenlik kayıtları', data: 'Kim, ne zaman, hangi kaydı değiştirdi', purpose: 'Denetim ve güvenlik', basis: 'Meşru menfaat' },
    REQUESTS: { title: 'KVKK başvuruları', data: 'Başvuran, istek, verilen cevap', purpose: 'Başvuruyu cevaplamak ve ispatlamak', basis: 'Yasal zorunluluk' },
    BUSINESS: { title: 'Acente, tedarikçi ve şirket yetkilileri', data: 'Yetkili adı, telefon, e-posta', purpose: 'İş ilişkisini yürütmek', basis: 'Meşru menfaat' },
  }),
  en: Object.freeze({
    GUEST_CARD: { title: 'Guest profile and stay record', data: 'Name, ID, contact details, address, preferences, stay dates', purpose: 'Booking, check-in and police registration', basis: 'Contract and legal obligation (Law No. 1774)' },
    RESIDENT: { title: 'Dormitory, marina and lease record', data: 'Student no., guardian, boat and captain details', purpose: 'Running long-term stays', basis: 'Contract' },
    PROSPECT: { title: 'People asking for a quote or on the waitlist', data: 'Name, phone, email, call notes', purpose: 'Sending a quote, telling them when a room frees up', basis: 'Steps before a contract' },
    MESSAGES: { title: 'Messages, requests and notifications', data: 'Conversation, phone, email', purpose: 'Answering questions, stay updates', basis: 'Contract' },
    CHECKIN_FORM: { title: 'Online check-in form and signature', data: 'ID, companions, plate, signature', purpose: 'Faster check-in, registration form', basis: 'Legal obligation' },
    CHECKIN_PHOTO: { title: 'Passport photo', data: 'Passport image uploaded at online check-in', purpose: 'Checking the document details', basis: 'Explicit consent' },
    ORDERS: { title: 'Orders, spa and customer accounts', data: 'Name, phone, email, delivery address, note', purpose: 'Fulfilling orders and appointments, running the account', basis: 'Contract' },
    FEEDBACK: { title: 'Surveys and reviews', data: 'Written comments, author name', purpose: 'Improving the service', basis: 'Legitimate interest' },
    LOST_ITEM: { title: 'Lost property handover', data: 'Recipient, shipping address, item photo', purpose: 'Returning the item to its owner', basis: 'Legal obligation' },
    CHANNEL: { title: 'Channel bookings', data: 'Name and the data sent by the channel', purpose: 'Receiving the booking, evidence in disputes', basis: 'Contract' },
    CLINIC: { title: 'Clinic file', data: 'Health data (encrypted)', purpose: 'Diagnosis and treatment', basis: 'Health service (Art. 6)' },
    INVOICE: { title: 'Invoices and accounts', data: 'Name or company, tax / ID no., address', purpose: 'Invoicing, accounting', basis: 'Legal obligation (tax and commercial law)' },
    STAFF: { title: 'Staff files and payroll', data: 'ID, contact details, IBAN, documents', purpose: 'Employment, payroll, social security', basis: 'Legal obligation (labour law)' },
    STAFF_ACCOUNT: { title: 'Staff accounts and sessions', data: 'Email, device, IP address, phone notification address', purpose: 'Sign-in and account security', basis: 'Legitimate interest' },
    AUDIT: { title: 'Activity and security logs', data: 'Who changed which record and when', purpose: 'Audit and security', basis: 'Legitimate interest' },
    REQUESTS: { title: 'Data protection requests', data: 'Applicant, request, answer given', purpose: 'Answering and proving the answer', basis: 'Legal obligation' },
    BUSINESS: { title: 'Agency, supplier and company contacts', data: 'Contact name, phone, email', purpose: 'Running the business relationship', basis: 'Legitimate interest' },
  }),
});
