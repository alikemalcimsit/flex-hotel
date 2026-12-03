# fnb-worker

Restoran aktörü (modül 39'un aktör maddesi; 2 Aralık 2026). `fnb.online_order.paid` → Sanal POS ile ödenen online paket
siparişi mutfağa düşürür (paket servis noktasının vardiyasında adisyon + tur + paket sipariş, ön ödeme adisyona `VIRTUAL_POS`).
Sipariş bu arada iptal edildiyse düşürmez, iade için kritik zil. Kapalıyken iş "Restoran" manuel görevine düşer.

Bilinçli olarak dinlemez (çift işlem olmasın): `fnb.order.placed` (mutfak fişi turun kendisi, KDS okur), `fnb.order.paid`
(stok — inventory-worker; yazarkasa kuralı modül 74'te buraya), `fnb.order.charged` (folyo — billing-worker).

Servis `hotel/backend/src/modules/pos/online-order.js` → `releasePaidOnlineOrder`; bağlama `hotel/backend/src/lib/actors.js`.
