# OkulYönetim — Çevrimdışı Okul Yönetim Sistemi

İnternet bağlantısı olmadan yerel bilgisayarda veya okul içi ağda çalışan, sıfır dış bağımlılıklı (Node.js 22 yerleşik `node:sqlite`) Türkçe MEB uyumlu okul yönetim sistemi.

## Özellikler

- **Öğrenci, Veli, Öğretmen ve Sınıf/Şube Yönetimi:** Öğrenci kartları, TC Kimlik No ve okul no takibi, şube/sınıf rehber öğretmenliği.
- **Günlük Yoklama ve Devamsızlık Takibi:** Sınıf bazlı hızlı toplu yoklama (`Var`, `Yok`, `Geç`, `İzinli`), tek tıkla "Tümü Var" ve tarih aralıklı devamsızlık raporları.
- **Sınavlar, Not Girişi, Karne ve Ders Programı:** 100'lük sistemde yazılı/sınav not girişi, 5'lik sistem karşılığı, haftalık ders saatine göre ağırlıklı ortalama ve Takdir/Teşekkür belgesi hesabı, Pazartesi–Cuma haftalık ders programı.
- **Ücret, Aidat, Taksit ve Makbuz Yönetimi:** Tekil veya tüm sınıfa toplu tahakkuk, 1–12 ay taksitlendirme, indirim/gecikme zammı, kısmi ödeme ve otomatik sıralı makbuz numarası (`MKB-YYYY-XXXX`).
- **Yazdırılabilir Resmi Belgeler:** Öğrenci Kimlik Kartı (85.6mm × 54mm), Dönem Karnesi, Öğrenci Belgesi ve Tahsilat Makbuzu (`@media print` ile doğrudan yazdırma veya PDF olarak kaydetme).
- **Rol Bazlı Erişim Kontrolü (RBAC):** Yönetici (`admin`), Öğretmen (`teacher`) ve Veli (`parent`) rolleri.

## Kurulum ve Çalıştırma

Harici paket (`npm install`) gerekmez. Node.js **v22.0.0** veya üzeri yeterlidir.

1. Windows'ta `baslat.bat` dosyasına çift tıklayın veya terminalde:
   ```bash
   npm start
   ```
2. Tarayıcıda `http://localhost:3456` adresini açın.

### Ortam Değişkenleri

- `PORT`: Sunucu portu (varsayılan: `3456`)
- `DB_PATH`: SQLite veritabanı dosya yolu (varsayılan: `./data/okul.db`)

## Demo Hesapları

İlk çalıştırmada örnek okul, öğretmen, sınıf, öğrenci, yoklama, not, ders programı ve aidat verileri otomatik oluşturulur:

| Rol | Kullanıcı Adı | Parola |
| --- | --- | --- |
| Yönetici (Müdür / İdare) | `admin` | `admin123` |
| Öğretmen | `ogretmen` | `ogretmen123` |
| Veli | `veli` | `veli123` |

## Veri Yedekleme

Tüm okul verileri tek bir dosyada saklanır: `data/okul.db`. Ayrıca Yönetici panelindeki **Ayarlar → SQLite Veritabanı Yedeği İndir** düğmesiyle sistem çalışırken anlık tutarlı `.db` yedeği alabilirsiniz.

## Testler

```bash
npm test
```
