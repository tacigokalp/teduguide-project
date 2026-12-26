# TEDU Guide — Privacy notice (KVKK) · Gizlilik bildirimi (KVKK)

> **Status: DRAFT for review (Backlog B-10).** Written by Fatima. Before it goes into the app:
> 1. Elif and Taci check that every sentence matches what the code really does (B-10 "Done when").
> 2. A Turkish speaker checks the Turkish text (Elif or Taci).
> 3. Fill in the items marked `[TODO]`.
>
> Where it is shown: the Consent screen (B-12) shows the **short version**; "Read more" opens the **full version**.
> The texts must stay true. If the app changes (for example a new data field), update this file in the same PR.

---

## English

### Short version (Consent screen)

**Before you start**

TEDU Guide helps you find your way inside TED University buildings. To do that it uses:

- **What you type or say** (for example "Where is D232?") to understand where you want to go.
- **Your position in the building**, only if you allow it: a point you pick on the map, a QR code you scan, or (Android app only) the WiFi signals your phone can hear.

We use these **only to answer your request**. We **do not store your position** and we do not need your name, an account or a login.

**Voice input:** if you use the microphone, your browser's speech service turns your voice into text. In Google Chrome the audio is sent to Google.

[**Allow position**] [**Manual position only**] · [Read more]

If you choose *Manual position only*, the app never reads WiFi signals or the camera; you choose your position yourself.

### Full version

**Who is responsible**
TEDU Guide is a senior design project (CMPE 492) of TED University Computer Engineering students. Contact: `[TODO: team e-mail address]`.

**What we process, why, and for how long**

| Data | Why | Where it goes | How long |
|---|---|---|---|
| The text of your question (typed, or turned into text from your voice) | To understand what you are looking for | Our server only. It is understood there (rules, templates and, where we have set it up, a language model running on our own machine) and **not sent to any other company**. | **Not stored.** Typed text is kept out of our logs (A-19). |
| Your position (map point, QR code, or the point computed from WiFi) | To draw your route and guide you step by step | Our server, inside the route request | **Not stored.** Used for that one request only and then discarded. Not written to our logs. |
| WiFi signal list (Android app only): IDs of nearby access points and their signal strengths | To estimate where you are in the building | **Stays on your phone.** The position is computed there; the list is not sent anywhere. | Not saved. |
| Camera image (only while you scan a QR code) | To read the QR code | Stays on your phone | Not saved. |
| Your choices on this device: consent answer, language, step-free mode, voice mode, last route | So the app remembers your settings and can show your last route for a short time without internet | Stays in your browser on your device | Until you clear the site data in your browser. |
| Your last 4 searches | To show them as suggestions in the search box | Stays in your browser on your device | Until you delete them in **Settings → Privacy → Delete recent searches**, or clear the site data. |
| Search answers (website only): the room search you typed and the list that came back | So search still answers when the internet drops | Stays in your browser's offline cache on your device | Until you clear the site data in your browser. |
| Technical connection data (for example IP address) | Needed to deliver web pages and keep the service secure | Our hosting providers `[TODO: Vercel, Render, Supabase — confirm]` | According to those providers' standard logs. |

**Voice input.** Voice recognition is done by your browser, not by us. In Google Chrome the recorded audio is sent to Google to be turned into text. If you do not want this, type your question instead.

**What we do not do.** We do not ask for your name or an account. We do not build a profile of you or track your movements. We do not sell or share your data for advertising.

**Your rights.** Under Article 11 of the Turkish Personal Data Protection Law (KVKK, No. 6698) you can ask whether data about you is processed, ask for information about it, and ask for it to be corrected or deleted. Because we do not store your position or link questions to you, in most cases there is nothing about you for us to give back or delete. Contact: `[TODO: team e-mail address]`.

**Changing your mind.** You can change your choice at any time in **Settings → Privacy**.

`[TODO: The team must check with the advisor whether using hosting/AI providers outside Turkey (Vercel, Render, Supabase) needs extra wording under KVKK Article 9 (transfer abroad).]`

---

## Türkçe

> `[TODO: Türkçe metni Elif veya Taci kontrol etsin.]`

### Kısa sürüm (Onay ekranı)

**Başlamadan önce**

TEDU Guide, TED Üniversitesi binalarında yolunuzu bulmanıza yardım eder. Bunun için şunları kullanır:

- **Yazdığınız veya söylediğiniz soru** (örneğin "D232 nerede?"): nereye gitmek istediğinizi anlamak için.
- **Bina içindeki konumunuz**, yalnızca izin verirseniz: haritada seçtiğiniz bir nokta, okuttuğunuz bir QR kod veya (yalnızca Android uygulamasında) telefonunuzun algıladığı WiFi sinyalleri.

Bu bilgileri **yalnızca isteğinizi yanıtlamak için** kullanırız. **Konumunuzu saklamayız**; adınıza, bir hesaba veya girişe ihtiyacımız yoktur.

**Sesli giriş:** Mikrofonu kullanırsanız tarayıcınızın konuşma hizmeti sesinizi yazıya çevirir. Google Chrome'da ses kaydı Google'a gönderilir.

[**Konuma izin ver**] [**Yalnızca elle konum**] · [Devamını oku]

*Yalnızca elle konum* seçerseniz uygulama WiFi sinyallerini ve kamerayı hiç kullanmaz; konumunuzu kendiniz seçersiniz.

### Tam sürüm

**Sorumlu**
TEDU Guide, TED Üniversitesi Bilgisayar Mühendisliği öğrencilerinin bitirme projesidir (CMPE 492). İletişim: `[TODO: ekip e-posta adresi]`.

**Neyi, neden ve ne kadar süreyle işliyoruz**

| Veri | Amaç | Nereye gider | Ne kadar süre |
|---|---|---|---|
| Sorunuzun metni (yazılı ya da sesinizden yazıya çevrilmiş) | Ne aradığınızı anlamak | Yalnızca sunucumuz. Soru orada (kurallar, şablonlar ve kurulu olduğu yerde kendi makinemizde çalışan bir dil modeliyle) anlaşılır ve **başka bir şirkete gönderilmez**. | **Saklanmaz.** Yazılan metin kayıtlarımıza (log) yazılmaz (A-19). |
| Konumunuz (harita noktası, QR kod veya WiFi ile hesaplanan nokta) | Rotanızı çizmek ve sizi adım adım yönlendirmek | Sunucumuz, rota isteğinin içinde | **Saklanmaz.** Yalnızca o istek için kullanılır, sonra silinir. Kayıt dosyalarımıza (log) yazılmaz. |
| WiFi sinyal listesi (yalnızca Android uygulaması): yakındaki erişim noktalarının kimlikleri ve sinyal güçleri | Bina içinde nerede olduğunuzu tahmin etmek | **Telefonunuzda kalır.** Konum orada hesaplanır; liste hiçbir yere gönderilmez. | Saklanmaz. |
| Kamera görüntüsü (yalnızca QR kod okuturken) | QR kodu okumak | Telefonunuzda kalır | Kaydedilmez. |
| Bu cihazdaki tercihleriniz: onay yanıtı, dil, basamaksız rota, sesli mod, son rota | Ayarlarınızı hatırlamak ve internet kısa süre kesildiğinde son rotanızı gösterebilmek | Cihazınızdaki tarayıcıda kalır | Tarayıcınızdan site verilerini silene kadar. |
| Son 4 aramanız | Arama kutusunda öneri olarak göstermek | Cihazınızdaki tarayıcıda kalır | **Ayarlar → Gizlilik → Son aramaları sil** ile silene ya da site verilerini temizleyene kadar. |
| Arama yanıtları (yalnızca web sitesi): yazdığınız oda araması ve gelen liste | İnternet kesildiğinde aramanın yine yanıt verebilmesi | Cihazınızdaki tarayıcının çevrimdışı önbelleğinde kalır | Tarayıcınızdan site verilerini silene kadar. |
| Teknik bağlantı verileri (örneğin IP adresi) | Sayfaları iletmek ve hizmeti güvenli tutmak için gereklidir | Barındırma sağlayıcılarımız `[TODO: Vercel, Render, Supabase — kontrol edin]` | Bu sağlayıcıların standart kayıt süreleri kadar. |

**Sesli giriş.** Ses tanıma bizim tarafımızdan değil, tarayıcınız tarafından yapılır. Google Chrome'da kaydedilen ses, yazıya çevrilmesi için Google'a gönderilir. Bunu istemiyorsanız sorunuzu yazarak sorun.

**Yapmadıklarımız.** Adınızı veya bir hesap istemeyiz. Sizin hakkınızda profil oluşturmayız ve hareketlerinizi takip etmeyiz. Verilerinizi satmayız veya reklam amacıyla paylaşmayız.

**Haklarınız.** 6698 sayılı Kişisel Verilerin Korunması Kanunu'nun (KVKK) 11. maddesi uyarınca hakkınızda veri işlenip işlenmediğini öğrenme, bilgi talep etme, düzeltilmesini veya silinmesini isteme haklarına sahipsiniz. Konumunuzu saklamadığımız ve soruları sizinle ilişkilendirmediğimiz için çoğu durumda size iletebileceğimiz veya silebileceğimiz bir veri bulunmaz. İletişim: `[TODO: ekip e-posta adresi]`.

**Fikrinizi değiştirmek.** Seçiminizi istediğiniz zaman **Ayarlar → Gizlilik** bölümünden değiştirebilirsiniz.

---

## Review checklist (for Elif and Taci)

Tick each line only if the code really does it. If a line is false, change the **code or the text**, never leave them different.

- [ ] Position / RSSI / query text are removed from server logs (Area A, A12 log test).
- [ ] No database table or cache stores positions (Area A).
- [x] No question text is sent to any other company: there is no external AI provider. The optional model (C-07, `OLLAMA_URL`) runs on a machine of the team, and questions are not cached (checked 26.12, backend/app/nlp/llm.py).
- [x] No NLP cache exists, so nothing is kept for 1 hour (checked 26.12).
- [x] The last 4 searches are stored only in the browser (`tg.recent`, lib/recent.ts) and can be deleted in Settings → Privacy (Area B).
- [ ] "Manual position only" really disables WiFi scanning and the camera (Area B, B-12 / C12).
- [ ] The last route is kept only in the browser (IndexedDB) and `/admin` is never cached (Area B, B-17).
- [ ] Hosting providers listed correctly; KVKK Art. 9 question answered with the advisor.
- [ ] Turkish text proofread.

Reviewed by: ______ (Elif) ______ (Taci) Date: ______
