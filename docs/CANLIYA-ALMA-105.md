# Modül 105 — canlıya alma kontrol listesi

Sunucu: `ssh root@188.132.235.142 'bash /home/public_html/api/scripts/deploy-prod.sh'` (çeker, kurar, `migrate deploy`, derler, yeniden başlatır).

## 1. Öncesi
- [ ] `main` push edildi (deploy betiği `origin/main`'i çeker).
- [ ] Veritabanı yedeği alındı (`pg_dump hotelos`).
- [ ] Migration'lar yalnızca ekleme yapar, mevcut tabloyu bozmaz:
  - `20261203150000_setup_wizard`: `SetupSession` tablosu + otel başına tek açık oturum indeksi.
  - `20261203170000_demo_requests`: `DemoRequest` tablosu, `Hotel.isDemo` (varsayılan false) ve `Hotel.demoExpiresAt`.
  - Canlı kopyası olan `hotelos_local` üzerinde uygulandı ve uçtan uca denendi.

## 2. Sunucu `.env` (`/home/public_html/api/.env`)
| Değişken | Değer / not |
|---|---|
| `PUBLIC_WEB_URL` | Pazarlama sitesi adresi (doğrulama bağlantısı buradan üretilir) |
| `PANEL_URL` | `https://hotel.flexai.tr` (e-postadaki giriş adresi) |
| `DEMO_SIGNUP_ORIGINS` | Site adresi (CORS izni), örn. `https://flexai.tr` |
| `PLATFORM_SMTP_URL` | `smtps://kullanici:parola@smtp.sunucu:465`. **Boşsa e-posta gitmez**, bağlantıyı Platform > Demo talepleri'nden elle iletirsin |
| `PLATFORM_MAIL_FROM` | Gönderen adres, örn. `FlexAI <demo@flexai.tr>` |
| `DEMO_SALES_HOTEL_ID` | "Satış kaydı" düğmesinin kaydı düşeceği otelin id'si |
| `DEMO_MAX_OPEN` / `DEMO_TTL_DAYS` | İsteğe bağlı (varsayılan 200 / 14) |

## 3. Pazarlama sitesi (`web/`)
- Derlemeden önce `VITE_DEMO_API_URL=https://hotel.flexai.tr/api` (veya API'nin gerçek adresi) verilmeli; yoksa form API'ye ulaşamaz.
- `cd web && npm install && npm run build` (autoprefixer `web/` içinde kurulur).
- API tarafında CORS: `DEMO_SIGNUP_ORIGINS` site adresiyle birebir aynı olmalı.

## 4. Sonrası (duman testi)
- [ ] `/health` 200.
- [ ] Sitede `/demo` formu gönderilir; Platform > Demo talepleri'nde kayıt görünür.
- [ ] SMTP varsa e-posta gelir; yoksa "Bağlantıyı üret" ile bağlantı alınır, "Demoyu aç" ile otel kurulur, giriş denenir.
- [ ] Demo girişinde Kanal yöneticisi / İçe aktarma gibi dış bağlantı ekranları kilitli.
- [ ] Platform > Demo talepleri'nde uzat / kapat / kalıcıya çevir bir test talebinde denenir.
- [ ] Saatlik bakım log'da çalışır (`journalctl -u hotelos | grep -i demo`).

## 5. Geri alma
Yeni tablolar ve iki sütun kullanılmıyorsa zararsızdır; geri dönüş gerekirse önceki commit'e `git checkout` + yeniden dağıtım yeterli, migration'ı geri almaya gerek yok.
