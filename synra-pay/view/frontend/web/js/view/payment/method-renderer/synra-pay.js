/* Magento checkout glue for the SynraPay hosted session.

   Keeps a session open for the billing email / phone and the quote total,
   mounts SynraPay's card fields inside the payment method, and on "Place
   Order" hands the store the Direct API order id. Magento places the order
   (pending_payment) and answers its id; synra-hs-core.js then pays + confirms
   and sends the shopper to the success page. */
define([
    'jquery',
    'ko',
    'Magento_Checkout/js/view/payment/default',
    'Magento_Checkout/js/model/quote',
    'Magento_Checkout/js/checkout-data',
    'Magento_Customer/js/model/customer',
    'Magento_Checkout/js/model/full-screen-loader',
    'Magento_Checkout/js/model/payment/additional-validators',
    'Magento_Ui/js/model/messageList',
    'Synra_Pay/js/synra-hs-core'
], function ($, ko, Component, quote, checkoutData, customer, fullScreenLoader, additionalValidators, globalMessages, HS) {
    'use strict';

    var cfg = (window.checkoutConfig && window.checkoutConfig.payment && window.checkoutConfig.payment.synra_pay) || {};
    var i18n = cfg.i18n || {};

    var TITLE_CARDS = cfg.titleCards || 'Credit / Debit card';
    var TITLE_APPLE = cfg.titleApple || 'Apple Pay / Cards';

    /** A device or page where Apple Pay never runs (hosted-session.js draws no button there). */
    function appleNever() {
        try { if (window.isSecureContext === false || window.self !== window.top) { return true; } } catch (e) { return true; }
        var nav = window.navigator || {}, ua = String(nav.userAgent || ''), uad = nav.userAgentData || {};
        if (/android/i.test(ua) || /android/i.test(String(uad.platform || ''))) { return true; }
        var appleMobile = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && Number(nav.maxTouchPoints) > 1);
        var mobile = uad.mobile === true || /Mobi|Tablet|HarmonyOS|KAIOS|Windows Phone|BlackBerry/i.test(ua);
        return mobile && !appleMobile;
    }

    /** The name drawn first: the store's last answer on Apple Pay, never on a device without it. */
    function firstTitle() {
        if (cfg.titleOwn) { return cfg.title || TITLE_CARDS; }
        return cfg.appleOffered && !appleNever() ? TITLE_APPLE : TITLE_CARDS;
    }

    return Component.extend({
        defaults: {
            template: 'Synra_Pay/payment/synra-pay',
            redirectAfterPlaceOrder: false
        },
        syncTimer: null,
        hooked: false,

        initialize: function () {
            this._super();
            var self = this;
            this.title = ko.observable(firstTitle());
            // The session follows the shopper: billing details and the total.
            quote.billingAddress.subscribe(function () { self.syncSoon(600); });
            quote.shippingAddress.subscribe(function () { self.syncSoon(600); });
            quote.totals.subscribe(function () { self.syncSoon(600); });
            this.isChecked.subscribe(function (code) { if (code === self.getCode()) { self.syncSoon(100); } });
            // Apple Pay: once the shopper authorises on Apple's sheet, the order is
            // placed here exactly as Place Order places it, and then the payment is sent.
            if (HS.setApplePlace) { HS.setApplePlace(function () { return self.placeForApple(); }); }
            // The method's name follows what the shopper can pay with: "Apple Pay /
            // Cards" while Apple's button is on the page, "Credit / Debit card"
            // otherwise. A name the merchant typed in the settings is left alone.
            HS.on('apple', function (e) {
                if (!cfg.titleOwn) { self.title(e && e.shown ? TITLE_APPLE : TITLE_CARDS); }
            });
            this.hookEvents();
            return this;
        },

        hookEvents: function () {
            if (this.hooked) { return; }
            this.hooked = true;
            var self = this;
            HS.on('busy', function (e) {
                if (e.busy) { fullScreenLoader.startLoader(); } else { fullScreenLoader.stopLoader(); }
            });
            // While the bank's 3-D Secure box is open the shopper must interact with it:
            // drop Magento's loading mask, bring it back when the box closes.
            HS.on('challenge', function (c) {
                if (c.open) { fullScreenLoader.stopLoader(); } else if (HS.busy()) { fullScreenLoader.startLoader(); }
            });
            HS.on('fail', function (e) {
                fullScreenLoader.stopLoader();
                self.isPlaceOrderActionAllowed(true);
                // Nothing was sent (a card detail to fix): the order Magento placed
                // is still unpaid, with the same card session. The next Place Order
                // pays that order; Magento has no cart left to place another.
                self.openOrderId = e && e.inline ? e.orderId : null;
                self.openDirectId = HS.orderId();
                if (e && e.message) { self.messageContainer.addErrorMessage({ message: e.message }); }
            });
        },

        getCode: function () { return 'synra_pay'; },
        getTitle: function () { return this.title(); },
        getIcon: function () { return cfg.icon || ''; },

        /** Called by the template once the mount element is in the DOM. */
        onMount: function (el) {
            if (el && el.nodeType === 1) { HS.setContainer(el); }
            this.syncSoon(0);
        },

        customer: function () {
            var b = quote.billingAddress() || quote.shippingAddress() || {};
            var email = '';
            if (customer.isLoggedIn()) {
                email = (window.checkoutConfig.customerData && window.checkoutConfig.customerData.email) || '';
            } else {
                email = quote.guestEmail || checkoutData.getValidatedEmailValue() || checkoutData.getInputFieldEmailValue() || '';
            }
            var totals = quote.totals() || {};
            return {
                email: email,
                phone: b.telephone || '',
                phone_country_code: HS.dialCode(b.countryId),
                country: b.countryId || '',
                first_name: b.firstname || '',
                last_name: b.lastname || '',
                total: String(totals.grand_total || '') + (totals.quote_currency_code || '')
            };
        },

        syncSoon: function (delay) {
            var self = this;
            clearTimeout(this.syncTimer);
            this.syncTimer = setTimeout(function () {
                // Never touch the card frame while a payment (or its 3-D Secure check) is running.
                if (HS.busy()) { return; }
                if (self.isChecked() !== self.getCode()) { return; }
                var mount = document.querySelector('[data-synra-hs-mount]');
                if (!mount) { return; }
                HS.setContainer(mount);
                HS.sync(self.customer()).catch(function () { /* shown in the box */ });
            }, delay == null ? 500 : delay);
        },

        getData: function () {
            var data = { method: this.getCode(), po_number: null, additional_data: {} };
            data.additional_data[cfg.hsField || 'synra_hs_order_id'] = HS.orderId();
            return data;
        },

        validate: function () {
            if (HS.busy()) { return false; }
            if (!HS.ready()) {
                HS.setError(i18n.notReady || 'The card form is still loading.');
                this.syncSoon(0);
                return false;
            }
            if (!HS.complete()) {
                HS.setError(i18n.incomplete || 'Please complete your card details.');
                return false;
            }
            return true;
        },

        /**
         * Apple Pay: place the order as Place Order does, without paying on the
         * card fields. Resolves with Magento's order id; rejects with the reason
         * (the sheet then closes as failed and nothing is sent).
         */
        placeForApple: function () {
            var self = this;
            return new Promise(function (resolve, reject) {
                if (HS.busy() || !HS.ready()) { reject(new Error(i18n.notReady || 'The payment form is still loading.')); return; }
                if (!additionalValidators.validate() || self.isPlaceOrderActionAllowed() !== true) {
                    reject(new Error(i18n.checkForm || 'Please complete the checkout details and accept the terms to pay.'));
                    return;
                }
                self.isPlaceOrderActionAllowed(false);
                if (self.openOrderId && self.openDirectId === HS.orderId()) { resolve(self.openOrderId); return; }
                self.getPlaceOrderDeferredObject()
                    .done(function (orderId) { resolve(String(orderId || '').replace(/"/g, '')); })
                    .fail(function () {
                        self.isPlaceOrderActionAllowed(true);
                        self.syncSoon(200);
                        reject(new Error(i18n.orderFailed || 'The order could not be placed. Please check your details and try again.'));
                    });
            });
        },

        /**
         * Place Order: Magento validates and creates the order as usual (the
         * initialize command links it to the Direct API order), then the page
         * submits the card and confirms. No redirect from here — payFor() moves
         * the shopper to the success page once the ORDER is paid.
         */
        placeOrder: function (data, event) {
            var self = this;
            if (event) { event.preventDefault(); }
            if (!this.validate() || !additionalValidators.validate() || this.isPlaceOrderActionAllowed() !== true) {
                return false;
            }
            this.isPlaceOrderActionAllowed(false);
            if (this.openOrderId && this.openDirectId === HS.orderId()) {
                HS.payFor(this.openOrderId);
                return true;
            }
            this.getPlaceOrderDeferredObject()
                .done(function (orderId) {
                    HS.payFor(String(orderId || '').replace(/"/g, ''));
                })
                .fail(function () {
                    // Magento refused the order (validation, or the total changed):
                    // the store may have dropped the session, so ask again.
                    self.isPlaceOrderActionAllowed(true);
                    self.syncSoon(200);
                });
            return true;
        }
    });
});
