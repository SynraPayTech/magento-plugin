# 💳 SynraPay for Magento 2 / Adobe Commerce

Accept **Visa, Mastercard and American Express** on your Magento 2 store with
SynraPay. The card fields are SynraPay's own, shown **inside your checkout page**
(no redirect), with 3-D Secure in an overlay. Card data never touches your
server.

| | |
|---|---|
| 📦 Module | `Synra_Pay` v1.0.10 — folder [`synra-pay/`](./synra-pay) (= `app/code/Synra/Pay`) |
| 🛒 Magento | 2.4.6 or greater (Luma and Hyvä-compatible Knockout checkout) |
| 🐘 PHP | 8.2 or greater |
| 🔐 Integration | SynraPay Direct API — hosted session, signature v2 |

---

## ✨ What the shopper sees

1. Picks **Credit / Debit card** at the payment step.
2. SynraPay's card fields load inside the payment method box.
3. Clicks **Place Order** → the card is sent from SynraPay's frame to SynraPay, 3-D Secure opens in an overlay.
4. Lands on the normal Magento **success page**. The order is in *Processing* with an invoice.

---

## ✅ Before you start

You need these from the **SynraPay Merchant Portal** (sign in → pick the store → **Developers**):

| Item | Where in the portal |
|---|---|
| **Merchant ID** (`x-merchant-id`) | Developers → **API Keys** → Request Signing |
| **API Signature Key** | Developers → **API Keys** → Request Signing (Direct API grant required) |
| **Webhook secret (KEY_SHA512)** | Developers → **API Keys** → Webhook Verification. One secret signs every webhook |
| **Allowed origin** | Developers → **Integrations** → add your store's origin, e.g. `https://shop.example.com` |

Sandbox and Live each have their **own portal and own keys**. Start with Sandbox.

---

## 📦 Installation

### Option A — upload the ready zip

1. Download [`synra-pay-magento2.zip`](https://github.com/SynraPayTech/magento-plugin/releases/latest/download/synra-pay-magento2.zip) (always the latest release).
2. The zip holds the module's files directly (`composer.json`, `registration.php`, `etc/`, `Model/`, ...). Extract it into `app/code/Synra/Pay/` under your Magento root:
   ```sh
   mkdir -p /var/www/magento/app/code/Synra/Pay
   unzip synra-pay-magento2.zip -d /var/www/magento/app/code/Synra/Pay
   ```

### Option B — copy the folder

1. Clone this repository.
2. Copy `synra-pay/` to `<magento root>/app/code/Synra/Pay/` (rename the folder to `Pay`).

### Then enable the module

```sh
bin/magento module:enable Synra_Pay
bin/magento setup:upgrade
bin/magento setup:di:compile                 # production mode
bin/magento setup:static-content:deploy -f   # production mode
bin/magento cache:flush
```

---

## ⚙️ Configuration

**Stores → Configuration → Sales → Payment Methods → SynraPay — Credit / Debit card**

| Setting | What to enter |
|---|---|
| Enabled | Yes |
| Title / Description | What shoppers see at checkout |
| 🌍 Environment | **Sandbox** while testing, **Live** when you go live |
| 🆔 Merchant ID | From API Keys (for the chosen environment) |
| 🔑 API Key (signature key) | From API Keys. Stored encrypted, never sent to the browser |
| 📞 Fallback customer phone | SynraPay requires a phone on every order; this is used when the shopper's phone is missing or invalid |
| 🔔 Webhook secret (KEY_SHA512) | From API Keys → Webhook Verification |
| Webhook API-Key header name / value | Optional extra check on webhooks (API Keys → Webhook Verification) |
| Payment from Applicable Countries | Optional country restriction |
| 🐞 Debug log | Writes each step to `var/log/synra-pay.log` (never card data or keys) |

Save, then **copy two values printed on the same page**:

- 🔗 **Your Webhook URL** → Merchant Portal → Developers → Webhooks → *Update Webhook* → Endpoint URL, with **All events** subscribed.
- 🌐 **Origin to register** → Merchant Portal → Developers → Integrations → allowed origins.
  Without it the card form answers `ORIGIN_NOT_REGISTERED`. Live requires `https://`; Sandbox also accepts `http://localhost`.

🕒 **Cron**: make sure Magento's cron is running. The module adds `synra_pay_recheck` (every 5 minutes) which settles orders left waiting for SynraPay's final confirmation. The webhook remains the primary path.

---

## 🧪 Testing

1. Set Environment = **Sandbox** with Sandbox keys, register the Sandbox webhook URL and origin.
2. Place an order with a SynraPay sandbox test card.
3. Check: order in **Processing** with an invoice, status history shows *SynraPay: payment captured*, and the webhook arrived (`var/log/synra-pay.log` with Debug log on).
4. Switch Environment to **Live**, paste the Live keys, register the Live webhook URL and origin.

---

## 🔄 How a payment flows

```
checkout page   POST synra/hs/session                       (form_key)
   store        POST /v1/direct/create-order                merchant_order_id MAG-<site>-<time>-<rand>, amount = quote grand total
   store        POST /v1/direct/hosted-session              origin = your store → client_token
   page         SynraHostedSession.mount({ clientToken }) card fields mount in the payment box

Place Order  →  Magento places the order as usual (pending_payment, no email yet)
                 the module links it to that SynraPay order (same quote, amount and currency, or refuses)
   page         session.pay()                             3-D Secure in an overlay
   page         POST synra/hs/confirm (polls)
   store        GET /v1/direct/payment/{order_id}/status
                   CAPTURED / AUTHORIZED  → invoice (captured at SynraPay), Processing, order email → success page
                   FAILED / DECLINED …    → order canceled, cart restored, new card session for a retry
                   approved, not final    → order stays pending_payment, shopper sees success; cron / webhook finish it
   webhook      POST synra/webhook/index/token/<per-store token>   signed (v2), source of truth
```

---

## 🔒 Security

- The browser only ever holds a short-lived **client token**. Merchant ID and API key stay on your server and sign every call (`HMAC-SHA512`, signature v2).
- The store **never trusts the browser** about the outcome: only SynraPay's order status settles the Magento order.
- The **amount paid must equal the order total** (same currency) or the order goes **on hold** for review.
- Webhooks are accepted only with a valid **signature + timestamp (5 min window)**, a per-store secret token in the URL and, optionally, your API-key header.
- Per-session and per-IP **rate limits** on the checkout endpoints; Magento `form_key` CSRF on every AJAX call.
- Nothing logs card data or keys.

---

## 🛠️ Troubleshooting

| Message | Meaning / fix |
|---|---|
| `ORIGIN_NOT_REGISTERED` | Register the exact origin printed on the settings page (scheme + host + port) under Developers → Integrations. |
| `MERCHANT_NOT_IDENTIFIED` | Merchant ID is wrong or belongs to another environment. |
| `ENVIRONMENT_MISMATCH` | The keys pasted are for a different environment than the one selected. |
| Card form keeps loading | Open `var/log/synra-pay.log`; usually a missing phone (set a fallback phone) or an unregistered origin. |
| Webhook answers 401 | Webhook secret (KEY_SHA512) differs from the portal, or the API-key header name/value does not match. |
| Order stays *Pending Payment* | Cron not running, or the webhook URL is not registered. Run `bin/magento cron:run` and check the webhook in the portal. |

---

## 📁 Repository layout

```
synra-pay/                               the module (= app/code/Synra/Pay)
├── etc/                                 module, config, di (gateway Adapter), events, crontab, admin form, routes
├── Model/                               Config, Api/Client (signed Direct API), HostedSession, OrderSettler, OrderFinder, Ui/ConfigProvider
├── Gateway/Command/                     Initialize (links the Magento order)
├── Controller/Hs/                       session + confirm (checkout AJAX)
├── Controller/Webhook/                  signed webhook
├── Cron/Recheck.php                     re-check pending orders
├── Block/                               admin order info, settings-page helpers
└── view/frontend/                       Knockout renderer, synra-hs-core.js, template, css
build-zip.sh                             builds dist/synra-pay-magento2.zip
dist/                                    ready-to-install zip
```

### 🧑‍💻 Notes for developers

- Rebuild the zip with `sh build-zip.sh` (uses `zip` or Windows `tar`; forward-slash entries).
- Order data: `sales_order.ext_order_id` = SynraPay order id; payment `additional_information` carries `synra_merchant_order_id`, `synra_direct_order_id`, `synra_transaction_id`, `synra_authorization_code`, `synra_env`.
- Refunds are made in the SynraPay Merchant Portal. A credit memo in Magento is offline: it records the refund in Magento and sends nothing to SynraPay.
- Not included on purpose: hosted-checkout redirect mode, admin-placed orders (`can_use_internal` = 0), saved cards.

---

## 📝 Changelog

- **1.0.10** (2026-12-03) Paid orders no longer stay in Pending Payment when the shopper leaves the page before the confirmation. The 5-minute re-check and the webhook now read the full SynraPay order id from the payment; before, they used a Magento order column that only keeps its first 32 characters, so the re-check always got "order not found".
- **1.0.9** (2026-12-01) Choosing SynraPay at checkout no longer leaves a new "Created" order behind each time the card form cannot open (for example when the store address is refused). The order made for the cart is kept and used again on the next try; a new one is made only when that order is closed or the cart, amount or shopper changes.
- **1.0.8** (2026-12-01) Apple Pay, for an account that has it and a store domain verified with Apple (Live only: Sandbox has no Apple Pay). Apple's button appears above the card form with "or" between the two: at once in Safari, and in Chrome, Edge or Firefox on a computer as a code to scan with an iPhone. An Apple Pay payment the bank approved goes to the success page at once, as a card payment does. The method is named "Apple Pay / Cards" where the button is shown and "Credit / Debit card" everywhere else, unless you typed a name of your own in the settings. The description under the method's name is no longer shown. Magento's content policy allows Apple's addresses for the button.
- **1.0.7** (2026-11-19) The card form's script is loaded from SynraPay's one public address (`https://js.synrapay.com/hosted-session.js`, Sandbox: `https://sandbox.js.synrapay.com/hosted-session.js`). An order is marked paid only when SynraPay reports it CAPTURED; AUTHORIZED is not paid. A payment SynraPay still marks `awaiting_confirmation` is not final: the order waits for the webhook. Run `setup:upgrade`, `setup:di:compile` and redeploy static content after updating.
- **1.0.6** (2026-11-18) A cancelled or declined payment now leaves the checkout for the module's own page (`synra/hs/failed`): "You cancelled the payment. You have not been charged", with a **Try again** button back to the cart. Arriving there cancels the unpaid order and restores the cart; if SynraPay says the order is paid after all, the shopper goes to the success page instead. In 1.0.5 the checkout could stay on a dead card form ("There is nothing to pay for yet"), and the "cart has been restored" notice could appear later on the success page of the next, paid, order; the page now carries its own text and no notice is queued for another page. Run `setup:upgrade`, `setup:di:compile`, redeploy static content and flush the cache after updating.
- **1.0.5** (2026-11-18) A cancelled or declined payment no longer costs the shopper their cart. Magento empties the cart when the order is placed, before the card is charged; the module now cancels the unpaid order, restores the cart and sends the shopper to the cart page with the reason ("Payment cancelled. You have not been charged"). A shopper who reloads or leaves during the payment gets the cart back on their next visit to the cart or checkout, unless SynraPay says the order is paid or still being confirmed. Only a paid order keeps the cart empty. Run `setup:upgrade`, `setup:di:compile` and redeploy static content after updating.
- **1.0.4** (2026-11-17) The plugin calls its own door on SynraPay (`/v1/direct/plugins/magento`): the bank's 3-D Secure check opens over the checkout page. The Gateway URLs settings are gone: the SynraPay API address is set by Environment. Refunds are made in the SynraPay Merchant Portal; a credit memo in Magento is offline. Run `setup:upgrade`, `setup:di:compile` and redeploy static content after updating. The two checkout controllers import the response and form-key classes they use, so `setup:di:compile` no longer fails.
- **1.0.3** (2026-11-14) SynraPay made its card-fields script (sdk.js) internal: a store page that loads it directly now gets "Something went wrong" and no card form. The card form is loaded through SynraPay's public hosted-session.js (SynraHostedSession.mount) instead. Environments are Sandbox and Live only (a store saved on Develop runs as Sandbox). The webhook secret is the one "Webhook secret (KEY_SHA512)" from Developers → API Keys; the per-endpoint Signing secret is gone from the portal. A card detail to fix keeps the placed order and the card session: the next Place Order pays that same order. Run `setup:upgrade` and redeploy static content after updating.
- **1.0.2** (2026-11-11) One transaction id. The Direct API order id is the Transaction ID the merchant dashboard shows, and every Direct API answer carries `transaction_id` equal to it. The Magento transaction / invoice id is `transaction_id` (falling back to `order_id`); `synrapay_transaction_id` is no longer read. Webhook settlement takes the Transaction ID from the webhook body's `transactionId` and no longer makes a status read for it. The admin payment block and the order comment show one Transaction ID line; the separate "SynraPay order ID" line is gone because it would repeat it (`synra_direct_order_id` is still stored for status reads and refunds).
- **1.0.1** — The Magento transaction / invoice id is now the SynraPay merchant dashboard's Transaction ID (`synrapay_transaction_id`, falling back to the Direct API order id on older API answers); the Direct API order id is kept separately as "SynraPay order ID", and the authorization code is shown when present. The gateway reference is no longer stored or shown. Webhook settlement reads the order status once to pick up the Transaction ID.
- **1.0.0** — First release: hosted-session card fields on the checkout page, webhook, cron re-check, admin settings.

## 🙋 Support

Open an issue in this repository or contact your SynraPay account manager through the Merchant Portal.
