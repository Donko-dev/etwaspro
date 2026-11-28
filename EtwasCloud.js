/* ============================================================================
   ETWAS CLOUD — client de licence. « Powered by EMPIRE CODE HUB »
   ----------------------------------------------------------------------------
   Principe : le serveur (VPS) ne sert qu'à vérifier un paiement et à délivrer une
   LICENCE SIGNÉE (ECDSA P-256). L'application vérifie cette licence AVEC LA CLÉ
   PUBLIQUE embarquée (ETWAS_CONFIG.LICENSE_PUBLIC_KEY), sans aucun appel réseau.
   Après activation, tout fonctionne 100 % hors connexion jusqu'à l'expiration
   (ou à vie pour le plan « À vie »).

   Protection contre le recul d'horloge : on retient le plus grand instant jamais
   observé (« high-water mark »). Si l'horloge du téléphone repasse nettement en
   dessous, l'accès Premium est suspendu jusqu'à la prochaine synchronisation en
   ligne. NB : aucune protection purement locale n'est inviolable ; la vérité reste
   le serveur dès qu'une connexion existe.
   ============================================================================ */
(function (global) {
  "use strict";

  var CFG = global.ETWAS_CONFIG || {};
  var API_BASE = String(CFG.API_BASE || "").replace(/\/+$/, "");
  var DEMO = CFG.MODE === "demo";
  var FETCH_TIMEOUT_MS = 8000;
  var CLOCK_TOLERANCE_MS = 10 * 60 * 1000;
  var KEYS = {
    etwId: "etwas_account_id",
    companyName: "etwas_account_name",
    license: "etwas_license_v1",
    hw: "etwas_clock_hw_v1",
    demo: "etwas_demo_grant_v1"
  };

  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function emit() { try { global.dispatchEvent(new Event("etwas:license-changed")); } catch (e) {} }

  function isConfigured() { return !!API_BASE && API_BASE.indexOf("REMPLACE") === -1; }
  function isDemo() { return DEMO; }
  function getEtwId() { return ls(KEYS.etwId) || null; }

  function fetchWithTimeout(url, opts) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, FETCH_TIMEOUT_MS);
    return fetch(url, Object.assign({}, opts, { signal: controller.signal }))
      .finally(function () { clearTimeout(timer); });
  }

  /* ---------- horloge (high-water mark) ---------- */
  function getHW() { return Number(ls(KEYS.hw)) || 0; }
  function bumpHW() {
    var now = Date.now();
    if (now > getHW()) lsSet(KEYS.hw, String(now));
  }
  function setHW(t) { lsSet(KEYS.hw, String(t)); }
  function clockTampered() { return Date.now() < getHW() - CLOCK_TOLERANCE_MS; }

  /* ---------- vérification de signature (WebCrypto, ECDSA P-256) ---------- */
  function b64urlToBytes(s) {
    s = String(s).replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  var pubKeyPromise = null;
  function getPublicKey() {
    if (!pubKeyPromise) {
      var jwk = CFG.LICENSE_PUBLIC_KEY;
      if (!jwk || !global.crypto || !global.crypto.subtle) return Promise.reject(new Error("no_public_key"));
      pubKeyPromise = global.crypto.subtle.importKey(
        "jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    }
    return pubKeyPromise;
  }
  // Retourne le contenu de la licence si la signature est valide, sinon null.
  async function verifyToken(token) {
    try {
      var parts = String(token || "").trim().split(".");
      if (parts.length !== 2) return null;
      var key = await getPublicKey();
      var ok = await global.crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" }, key,
        b64urlToBytes(parts[1]), new TextEncoder().encode(parts[0]));
      if (!ok) return null;
      var payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
      if (!payload || payload.v !== 1 || !payload.id || !payload.exp) return null;
      return payload;
    } catch (e) { return null; }
  }

  function loadLicense() {
    try { return JSON.parse(ls(KEYS.license) || "null"); } catch (e) { return null; }
  }
  function storeLicense(token, payload, serverTime) {
    lsSet(KEYS.license, JSON.stringify({ token: token, id: payload.id, exp: payload.exp, iat: payload.iat, ok: true }));
    lsSet(KEYS.etwId, payload.id); // permet d'activer un autre appareil avec le même code
    if (serverTime) setHW(serverTime); else bumpHW();
    emit();
  }

  /* ---------- statut Premium (synchrone, aucun appel réseau) ---------- */
  function computeIsPremium() {
    var now = Date.now();
    if (DEMO) {
      var d = Number(ls(KEYS.demo)) || 0;
      if (d > now) return { isPremium: true, demo: true, subActive: true, expiresAt: d };
    }
    var lic = loadLicense();
    if (!lic || !lic.ok) return { isPremium: false, reason: "no_license" };
    if (clockTampered()) return { isPremium: false, reason: "clock_tampered", needsOnline: true };
    bumpHW();
    if (lic.exp > now) return { isPremium: true, subActive: true, license: true, expiresAt: lic.exp, lifetime: lic.exp - now > 3650 * 86400000 };
    return { isPremium: false, reason: "expired", expiresAt: lic.exp };
  }

  /* ---------- compte ---------- */
  async function ensureAccount(companyName) {
    var etwId = getEtwId();
    if (etwId) return etwId;
    if (!isConfigured()) return null;
    try {
      var res = await fetchWithTimeout(API_BASE + "/api/account/create", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName: companyName || "Entreprise Etwas" })
      });
      if (!res.ok) return null;
      var data = await res.json();
      lsSet(KEYS.etwId, data.etwId);
      lsSet(KEYS.companyName, data.companyName);
      return data.etwId;
    } catch (e) { return null; }
  }

  /* ---------- synchronisation en ligne (facultative) ---------- */
  async function refreshStatus() {
    var etwId = getEtwId();
    if (!etwId || !isConfigured()) return null;
    try {
      var res = await fetchWithTimeout(API_BASE + "/api/license/" + encodeURIComponent(etwId));
      if (res.status === 402) {            // le serveur confirme : aucune licence active
        var j = await res.json().catch(function () { return {}; });
        if (j.serverTime) setHW(j.serverTime);
        lsDel(KEYS.license); emit();
        return { isPremium: false };
      }
      if (!res.ok) return null;            // 404/503/451… : on garde l'état local
      var data = await res.json();
      var payload = await verifyToken(data.token);
      if (!payload) return null;
      storeLicense(data.token, payload, data.serverTime);
      return computeIsPremium();
    } catch (e) { return null; }          // hors ligne : rien ne change
  }

  function pollForActivation(options) {
    var opts = options || {};
    var timeoutMs = opts.timeoutMs || 30000, intervalMs = opts.intervalMs || 2000;
    var startedAt = Date.now();
    return new Promise(function (resolve) {
      if (!isConfigured() || !getEtwId()) { resolve({ ok: false, reason: "not_configured" }); return; }
      (function tick() {
        refreshStatus().then(function (st) {
          if (st && st.isPremium) { resolve({ ok: true, cache: st }); return; }
          if (Date.now() - startedAt >= timeoutMs) { resolve({ ok: false, reason: "timeout" }); return; }
          setTimeout(tick, intervalMs);
        });
      })();
    });
  }

  /* ---------- activation par code (licence collée) ---------- */
  async function activateWithCode(token) {
    var payload = await verifyToken(token);
    if (!payload) return { ok: false, reason: "invalid" };
    if (payload.exp <= Date.now()) return { ok: false, reason: "expired" };
    storeLicense(String(token).trim(), payload, null);
    return { ok: true, payload: payload };
  }
  function getLicenseCode() { var l = loadLicense(); return l && l.token ? l.token : null; }

  /* ---------- démo (zip public uniquement) ---------- */
  function grantDemo(days) {
    if (!DEMO) return false;
    lsSet(KEYS.demo, String(Date.now() + (days || 1) * 86400000));
    emit();
    return true;
  }

  /* ---------- paiements ---------- */
  async function confirmKkiapay(planId, transactionId) {
    var etwId = getEtwId();
    try {
      var res = await fetchWithTimeout(API_BASE + "/api/pay/kkiapay/confirm", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ etwId: etwId, planId: planId, transactionId: transactionId })
      });
      var j = await res.json().catch(function () { return {}; });
      return { ok: res.ok, status: res.status, body: j };
    } catch (e) { return { ok: false, status: 0, body: { error: "network" } }; }
  }
  async function createPlisioInvoice(planId) {
    try {
      var res = await fetchWithTimeout(API_BASE + "/api/pay/create-plisio-invoice", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ etwId: getEtwId(), planId: planId })
      });
      var j = await res.json().catch(function () { return {}; });
      return { ok: res.ok, status: res.status, body: j };
    } catch (e) { return { ok: false, status: 0, body: { error: "network" } }; }
  }
  var pubCfgPromise = null;
  function getPublicConfig() {
    if (CFG.KKIAPAY_PUBLIC_KEY) return Promise.resolve({ kkiapayPublicKey: CFG.KKIAPAY_PUBLIC_KEY, sandbox: !!CFG.SANDBOX });
    if (!isConfigured()) return Promise.resolve({});
    if (!pubCfgPromise) pubCfgPromise = fetchWithTimeout(API_BASE + "/api/public-config").then(function (r) { return r.json(); }).catch(function () { pubCfgPromise = null; return {}; });
    return pubCfgPromise;
  }

  async function sendFeedback(message) {
    if (!isConfigured()) return false;
    try {
      var res = await fetchWithTimeout(API_BASE + "/api/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ etwId: getEtwId(), message: message, module: "kalcul" })
      });
      return res.ok;
    } catch (e) { return false; }
  }

  /* ---------- démarrage : revérifie la licence stockée, puis sync opportuniste ---------- */
  (async function boot() {
    var lic = loadLicense();
    if (lic && lic.token && CFG.LICENSE_PUBLIC_KEY) {
      var p = await verifyToken(lic.token);
      if (!p) { lsDel(KEYS.license); emit(); }
    }
    bumpHW();
    if (isConfigured()) refreshStatus();
  })();
  if (typeof window !== "undefined") {
    window.addEventListener("online", function () { refreshStatus(); });
  }

  global.EtwasCloud = {
    isConfigured: isConfigured, isDemo: isDemo, ensureAccount: ensureAccount, refreshStatus: refreshStatus,
    computeIsPremium: computeIsPremium, pollForActivation: pollForActivation, sendFeedback: sendFeedback,
    getEtwId: getEtwId, getApiBase: function () { return API_BASE; },
    getCompanyName: function () { return ls(KEYS.companyName) || null; },
    activateWithCode: activateWithCode, getLicenseCode: getLicenseCode, grantDemo: grantDemo,
    confirmKkiapay: confirmKkiapay, createPlisioInvoice: createPlisioInvoice, getPublicConfig: getPublicConfig
  };
})(window);
