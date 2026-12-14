async function postJSON(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "request_failed");
    err.detail = data.message || "";
    throw err;
  }
  return data;
}

function t(key, fallback) {
  const dict = window.__I18N__ || {};
  return dict[key] || fallback || key;
}

const friendlyErrors = {
  invalid_credentials: () => t("js.invalid_credentials", "Wrong email or password."),
  email_not_verified: () => t("js.email_not_verified_short", "Verify your email before signing in."),
  email_delivery_failed: () => t("js.email_delivery_failed", "Email could not be sent — server SMTP may be misconfigured."),
  "email already registered": () => t("js.email_already_registered", "This email is already registered. Sign in or reset your password."),
  rate_limited: () => t("js.rate_limited_short", "Too many attempts. Wait a minute."),
  signin_failed: () => t("js.signin_failed", "Sign-in failed. Try again."),
  request_failed: () => t("js.request_failed", "Something went wrong. Try again."),
  passkey_failed: () => t("js.passkey_failed", "Passkey sign-in failed. Use email or Google."),
};

function humanError(code) {
  const fn = friendlyErrors[code];
  if (typeof fn === "function") return fn();
  return t("js.generic_error", "Something went wrong. Try again.");
}

function errorText(err) {
  if (err.detail) return err.detail;
  return humanError(err.message);
}

function showMessage(form, message) {
  let el = form.querySelector(".message");
  if (!el) {
    el = document.createElement("p");
    el.className = "message";
    form.prepend(el);
  }
  el.textContent = message;
  syncSplitHeight();
}

function showResendVerification(form, email) {
  let wrap = form.querySelector(".resend-wrap");
  if (wrap) return;

  wrap = document.createElement("div");
  wrap.className = "resend-wrap links";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn ghost";
  btn.textContent = t("js.resend_verification", "Resend verification email");
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      // Project users live in their project's tenant: without client_id the
      // server looks only for dashboard accounts and silently sends nothing.
      const body = { email };
      if (form.dataset.clientId) {
        body.client_id = form.dataset.clientId;
        const returnTo = new URLSearchParams(location.search).get("return_to");
        if (returnTo) body.return_to = returnTo;
      }
      await postJSON("/auth/resend-verification", body);
      showMessage(form, t("js.verification_sent", "Verification email sent. Check inbox and spam."));
    } catch (err) {
      showError(form, errorText(err));
    } finally {
      btn.disabled = false;
    }
  });
  wrap.appendChild(btn);
  form.appendChild(wrap);
  syncSplitHeight();
}

function showError(form, message) {
  let el = form.querySelector(".error");
  if (!el) {
    el = document.createElement("p");
    el.className = "error";
    form.prepend(el);
  }
  el.textContent = message;
  syncSplitHeight();
}

function clearFeedback(form) {
  form.querySelectorAll(".error, .message").forEach((el) => el.remove());
  syncSplitHeight();
}

function setSubmitLoading(form, loading, busyLabel) {
  const btn = form.querySelector('button[type="submit"]');
  if (!btn) return () => {};
  if (!btn.dataset.defaultLabel) {
    btn.dataset.defaultLabel = btn.textContent;
  }
  btn.disabled = loading;
  btn.setAttribute("aria-busy", loading ? "true" : "false");
  if (loading) {
    btn.classList.add("is-loading");
    btn.textContent = busyLabel || t("js.please_wait", "Please wait…");
  } else {
    btn.classList.remove("is-loading");
    btn.textContent = btn.dataset.defaultLabel;
  }
  return () => setSubmitLoading(form, false);
}

// The server validates return_to and hands over only a safe value
// (window.__sooauthReturnTo); the raw query string is never followed.
function afterLoginRedirect() {
  location.href = safeRedirect(window.__sooauthReturnTo) || "/dashboard/";
}

function safeRedirect(raw) {
  if (!raw || typeof raw !== "string") return "";
  try {
    const u = new URL(raw, location.origin);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.href;
  } catch {
    return "";
  }
}

/* ------------------------------------------------------------------
 * Split Screen Adaptive Height & Mode Toggling
 * ------------------------------------------------------------------ */
function syncSplitHeight() {
  const container = document.getElementById("auth-split-container");
  if (!container) return;

  if (window.innerWidth <= 860) {
    container.style.minHeight = "";
    return;
  }

  const isSignUp = container.classList.contains("mode-signup");
  const activeSide = isSignUp
    ? document.getElementById("sign-up-side")
    : document.getElementById("sign-in-side");
  const infoPanel = document.getElementById("auth-panel-info");

  const activeInner = activeSide ? (activeSide.querySelector(".form-inner") || activeSide) : null;
  const infoInner = infoPanel ? (infoPanel.querySelector(".info-inner") || infoPanel) : null;

  const activeH = activeInner ? activeInner.scrollHeight + 88 : 0;
  const infoH = infoInner ? infoInner.scrollHeight + 88 : 0;

  const targetH = Math.max(activeH, infoH, 680);
  container.style.minHeight = targetH + "px";
}

function setupSplitAuth() {
  const container = document.getElementById("auth-split-container");
  if (!container) return;

  const switchBtn = document.getElementById("auth-switch-btn");
  const ctaLabel = document.getElementById("info-cta-label");
  const mobileLinks = document.querySelectorAll(".mobile-switch-link");

  function setMode(mode, pushUrl = true) {
    if (mode === "signup") {
      container.classList.remove("mode-signin");
      container.classList.add("mode-signup");
      if (switchBtn) {
        switchBtn.dataset.target = "signin";
        switchBtn.textContent = t("js.cta_sign_in", "Sign in →");
      }
      if (ctaLabel) {
        ctaLabel.textContent = t("js.cta_label_have_account", "Already have an account?");
      }
      document.title = t("js.title_sign_up", "Create account") + " · " + (document.title.split(" · ")[1] || "sooauth");
      if (pushUrl && !location.pathname.endsWith("/sign-up")) {
        history.pushState(null, "", "/auth/sign-up" + location.search);
      }
    } else {
      container.classList.remove("mode-signup");
      container.classList.add("mode-signin");
      if (switchBtn) {
        switchBtn.dataset.target = "signup";
        switchBtn.textContent = t("js.cta_create_account", "Create an account →");
      }
      if (ctaLabel) {
        ctaLabel.textContent = t("js.cta_label_no_account", "Don't have an account yet?");
      }
      document.title = t("js.title_sign_in", "Sign in") + " · " + (document.title.split(" · ")[1] || "sooauth");
      if (pushUrl && !location.pathname.endsWith("/sign-in")) {
        history.pushState(null, "", "/auth/sign-in" + location.search);
      }
    }
    syncSplitHeight();
  }

  if (switchBtn) {
    switchBtn.addEventListener("click", () => {
      const isCurrentlySignin = container.classList.contains("mode-signin");
      setMode(isCurrentlySignin ? "signup" : "signin", true);
    });
  }

  mobileLinks.forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      const href = link.getAttribute("href") || "";
      setMode(href.includes("sign-up") ? "signup" : "signin", true);
    });
  });

  window.addEventListener("popstate", () => {
    if (location.pathname.includes("sign-up")) {
      setMode("signup", false);
    } else if (location.pathname.includes("sign-in")) {
      setMode("signin", false);
    }
  });

  window.addEventListener("resize", syncSplitHeight);
  syncSplitHeight();
}

/* ------------------------------------------------------------------
 * Theme Toggle (Dark / Light)
 * ------------------------------------------------------------------ */
function setupThemeToggle() {
  const toggleBtn = document.getElementById("theme-toggle");
  if (!toggleBtn) return;

  function getCurrentTheme() {
    return document.documentElement.getAttribute("data-theme") ||
      (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  }

  toggleBtn.addEventListener("click", () => {
    const current = getCurrentTheme();
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("sooauth_theme", next);
    } catch (e) {}
  });

  // Listen for system theme changes if user hasn't explicitly set localStorage
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
      try {
        if (!localStorage.getItem("sooauth_theme")) {
          document.documentElement.setAttribute("data-theme", e.matches ? "dark" : "light");
        }
      } catch (err) {}
    });
  }
}

// Initialize on DOM ready
document.addEventListener("DOMContentLoaded", () => {
  setupSplitAuth();
  setupThemeToggle();
});

// Direct initialization in case script runs after DOM is ready
if (document.readyState === "interactive" || document.readyState === "complete") {
  setupSplitAuth();
  setupThemeToggle();
}

/* ------------------------------------------------------------------
 * Form Submit Handlers
 * ------------------------------------------------------------------ */
const signIn = document.getElementById("sign-in-form");
if (signIn) {
  signIn.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (window.__sooauthProject) return; // handled by project.js
    clearFeedback(signIn);
    signIn.querySelector(".resend-wrap")?.remove();
    const stopLoading = setSubmitLoading(signIn, true, t("js.signing_in", "Signing in…"));
    const fd = new FormData(signIn);
    const rememberMeInput = signIn.querySelector('input[name="remember_me"]');
    const rememberMe = rememberMeInput ? rememberMeInput.checked : true;
    try {
      const signInBody = {
        email: fd.get("email"),
        password: fd.get("password"),
        remember_me: rememberMe,
      };
      // Project sign-in (OIDC hosted page): sign in as the project's end user
      // and keep that session apart from the dashboard session.
      if (signIn.dataset.clientId) {
        signInBody.client_id = signIn.dataset.clientId;
        signInBody.hosted = true;
      }
      await postJSON("/auth/sign-in", signInBody);
      stopLoading();
      setSubmitLoading(signIn, true, t("js.redirecting", "Redirecting…"));
      afterLoginRedirect();
    } catch (err) {
      stopLoading();
      const email = fd.get("email");
      showError(signIn, errorText(err));
      if (err.message === "email_not_verified" && email) {
        showResendVerification(signIn, email);
      }
    }
  });
}

const signUp = document.getElementById("sign-up-form");
if (signUp) {
  signUp.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (window.__sooauthProject) return; // handled by project.js
    clearFeedback(signUp);
    const stopLoading = setSubmitLoading(signUp, true, t("js.creating", "Creating account…"));
    const fd = new FormData(signUp);
    try {
      const signUpBody = {
        email: fd.get("email"),
        password: fd.get("password"),
      };
      if (signUp.dataset.clientId) {
        signUpBody.client_id = signUp.dataset.clientId;
      }
      await postJSON("/auth/sign-up", signUpBody);
      stopLoading();
      setSubmitLoading(signUp, true, t("js.redirecting", "Redirecting…"));
      const next = new URLSearchParams(location.search);
      next.set("message", t("js.verify_email_message", "Check your email to verify"));
      location.href = "/auth/sign-in?" + next.toString();
    } catch (err) {
      stopLoading();
      showError(signUp, errorText(err));
    }
  });
}

const forgot = document.getElementById("forgot-form");
if (forgot) {
  forgot.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearFeedback(forgot);
    const stopLoading = setSubmitLoading(forgot, true, t("js.sending", "Sending…"));
    const fd = new FormData(forgot);
    const clientId = forgot.dataset.clientId || "";
    const returnTo = forgot.dataset.returnTo || "";
    try {
      const res = await postJSON("/auth/forgot-password", {
        email: fd.get("email"),
        client_id: clientId,
        return_to: returnTo,
      });
      stopLoading();
      const msg = res && res.delivery === "code"
        ? t("js.forgot_sent_code", "If an account exists, we sent a 6-digit reset code to your email.")
        : t("js.forgot_sent_link", "If an account exists, we sent reset instructions.");
      showMessage(forgot, msg);
    } catch (err) {
      stopLoading();
      showError(forgot, errorText(err));
    }
  });
}

const reset = document.getElementById("reset-form");
if (reset) {
  reset.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearFeedback(reset);
    const stopLoading = setSubmitLoading(reset, true, t("js.updating", "Updating…"));
    const fd = new FormData(reset);
    const clientId = reset.dataset.clientId || "";
    const returnTo = reset.dataset.returnTo || "";
    try {
      await postJSON("/auth/reset-password", {
        token: reset.dataset.token,
        password: fd.get("password"),
      });
      stopLoading();
      setSubmitLoading(reset, true, t("js.redirecting", "Redirecting…"));
      if (returnTo) {
        location.href = returnTo;
      } else {
        const q = new URLSearchParams();
        q.set("message", t("js.password_updated", "Password updated"));
        if (clientId) q.set("client_id", clientId);
        location.href = "/auth/sign-in?" + q.toString();
      }
    } catch (err) {
      stopLoading();
      showError(reset, errorText(err));
    }
  });
}

/* ------------------------------------------------------------------
 * Passkeys (WebAuthn). Options arrive with base64url strings; the browser
 * wants ArrayBuffers, and the server wants base64url back.
 * ------------------------------------------------------------------ */
const b64u = {
  toBuf(s) {
    const pad = "=".repeat((4 - (s.length % 4)) % 4);
    const bin = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer;
  },
  fromBuf(buf) {
    let bin = "";
    new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
};

const sooauthPasskey = {
  supported() {
    return !!(window.PublicKeyCredential && navigator.credentials);
  },

  // Signs in with a passkey. clientId empty = dashboard account.
  async signIn(email, clientId, hosted) {
    const begin = await postJSON("/auth/passkey/sign-in/begin", { email, client_id: clientId || "" });
    const pk = begin.publicKey;
    pk.challenge = b64u.toBuf(pk.challenge);
    (pk.allowCredentials || []).forEach((c) => (c.id = b64u.toBuf(c.id)));
    const cred = await navigator.credentials.get({ publicKey: pk });
    const r = cred.response;
    return postJSON("/auth/passkey/sign-in/finish", {
      state: begin.state,
      client_id: clientId || "",
      hosted: !!hosted,
      response: {
        id: cred.id,
        rawId: b64u.fromBuf(cred.rawId),
        type: cred.type,
        response: {
          authenticatorData: b64u.fromBuf(r.authenticatorData),
          clientDataJSON: b64u.fromBuf(r.clientDataJSON),
          signature: b64u.fromBuf(r.signature),
          userHandle: r.userHandle ? b64u.fromBuf(r.userHandle) : "",
        },
      },
    });
  },

  // Adds a passkey to the signed-in account.
  async register(clientId) {
    const q = clientId ? "?client_id=" + encodeURIComponent(clientId) : "";
    const begin = await postJSON("/auth/passkey/register/begin" + q, {});
    const pk = begin.publicKey;
    pk.challenge = b64u.toBuf(pk.challenge);
    pk.user.id = b64u.toBuf(pk.user.id);
    (pk.excludeCredentials || []).forEach((c) => (c.id = b64u.toBuf(c.id)));
    const cred = await navigator.credentials.create({ publicKey: pk });
    const r = cred.response;
    return postJSON("/auth/passkey/register/finish" + q, {
      id: cred.id,
      rawId: b64u.fromBuf(cred.rawId),
      type: cred.type,
      response: {
        attestationObject: b64u.fromBuf(r.attestationObject),
        clientDataJSON: b64u.fromBuf(r.clientDataJSON),
        transports: r.getTransports ? r.getTransports() : [],
      },
    });
  },
};
window.sooauthPasskey = sooauthPasskey;

const passkeyBtn = document.getElementById("passkey-sign-in");
// Project pages (client_id) wire this button in project.js.
if (passkeyBtn && !window.__sooauthProject) {
  passkeyBtn.addEventListener("click", async () => {
    const form = document.getElementById("sign-in-form");
    const emailInput = form?.querySelector('input[name="email"]');
    const email = emailInput?.value?.trim();
    if (!email) {
      showError(form, t("js.enter_email_first", "Enter your email first."));
      emailInput?.focus();
      return;
    }
    try {
      await sooauthPasskey.signIn(email, "", false);
      afterLoginRedirect();
    } catch (err) {
      showError(form, errorText(err));
    }
  });
}
