-- Online sipariş toplamı: otelin hariç vergisi (servis ücreti) ürün + paket ücretinin üstüne eklenir; toplam POS'un
-- vergi motoruyla hesaplanır (adisyonla birebir). Eşitlik yerine alt sınır.
ALTER TABLE "OnlineOrder" DROP CONSTRAINT "OnlineOrder_amounts";
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_amounts" CHECK (
  "itemsTotal" > 0 AND "deliveryFee" >= 0 AND "grandTotal" >= "itemsTotal" + "deliveryFee"
  AND ("changeFor" IS NULL OR ("changeFor" > 0 AND "payment" = 'DOOR_CASH'))
);
