package httpserver

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/sooapps/sooauth/server/internal/store"
)

func (f *isolationFixture) setAuthConfig(t *testing.T, mutate func(*store.AuthConfig)) {
	t.Helper()
	ctx := context.Background()
	tenant, err := f.s.tenants.FindByID(ctx, f.tenant.ID)
	if err != nil || tenant == nil {
		t.Fatalf("tenant: %v", err)
	}
	cfg := tenant.AuthConfig
	mutate(&cfg)
	if err := f.s.tenants.UpdateAuthConfigAndRegistrationSchema(ctx, tenant.ID, cfg.Normalize(), tenant.RegistrationSchema); err != nil {
		t.Fatal(err)
	}
}

func (f *isolationFixture) dashboardPost(t *testing.T, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: f.adminTok.SessionToken})
	req.AddCookie(&http.Cookie{Name: csrfCookie, Value: f.adminTok.CSRFToken})
	req.AddCookie(&http.Cookie{Name: projectCookie, Value: f.tenant.ID.String()})
	req.Header.Set(csrfHeader, f.adminTok.CSRFToken)
	w := httptest.NewRecorder()
	f.s.Router().ServeHTTP(w, req)
	return w
}

func errorCode(w *httptest.ResponseRecorder) string {
	var body map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &body)
	code, _ := body["error"].(string)
	return code
}

func TestSignUpDisabledBlocksEveryRegistrationPath(t *testing.T) {
	f := newIsolationFixture(t)
	ctx := context.Background()
	f.setAuthConfig(t, func(c *store.AuthConfig) {
		c.SignUpDisabled = true
		c.PrimaryAuthMode = store.AuthModeBoth
	})
	newEmail := "closed-" + uuid.New().String()[:8] + "@example.com"

	// Password sign-up.
	body, _ := json.Marshal(map[string]string{"client_id": f.client.ClientID, "email": newEmail, "password": "Secret123!x"})
	w := postJSONTo(t, f.s, "/auth/sign-up", string(body), nil)
	if w.Code != http.StatusForbidden || errorCode(w) != "sign_up_disabled" {
		t.Fatalf("sign-up should be refused: %d %s", w.Code, w.Body.String())
	}

	// A one-time code can't create an account either, even with a valid code.
	code, err := f.s.issueOTP(ctx, otpCacheKey(f.tenant.ID, newEmail), newEmail, f.client.ClientID)
	if err != nil {
		t.Fatal(err)
	}
	body, _ = json.Marshal(map[string]string{"client_id": f.client.ClientID, "identifier": newEmail, "code": code})
	w = postJSONTo(t, f.s, "/auth/otp/verify", string(body), nil)
	if w.Code != http.StatusForbidden || errorCode(w) != "sign_up_disabled" {
		t.Fatalf("otp sign-up should be refused: %d %s", w.Code, w.Body.String())
	}
	if u, _ := f.s.users.FindByEmailSimpleInTenant(ctx, f.tenant.ID, newEmail); u != nil {
		t.Fatal("an account was created while sign-up is closed")
	}

	// Social sign-in may sign in existing users but never create one.
	if _, _, err := f.s.users.FindOrCreateSocialUser(ctx, &f.tenant.ID, newEmail, "google", "sub-"+uuid.New().String(), false); err != store.ErrRegistrationClosed {
		t.Fatalf("social create should be refused, got %v", err)
	}
	if u, _, err := f.s.users.FindOrCreateSocialUser(ctx, &f.tenant.ID, f.appUser.Email, "google", "sub-"+uuid.New().String(), false); err != nil || u == nil || u.ID != f.appUser.ID {
		t.Fatalf("existing user should still sign in with social: %v", err)
	}

	// Existing users keep signing in.
	body, _ = json.Marshal(map[string]string{"client_id": f.client.ClientID, "identifier": f.appUser.Email, "password": "Secret123!x"})
	if w = postJSONTo(t, f.s, "/auth/sign-in", string(body), nil); w.Code != http.StatusOK {
		t.Fatalf("existing user sign-in failed: %d %s", w.Code, w.Body.String())
	}
	if w = f.s.widgetConfig(t, f.client.ClientID); !strings.Contains(w.Body.String(), `"sign_up_disabled":true`) {
		t.Fatalf("widget config should expose the switch: %s", w.Body.String())
	}
}

func (s *Server) widgetConfig(t *testing.T, clientID string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/v1/widget/config?client_id="+url.QueryEscape(clientID), nil)
	w := httptest.NewRecorder()
	s.Router().ServeHTTP(w, req)
	return w
}

func TestSignInDisabledBlocksSignInAndRefresh(t *testing.T) {
	f := newIsolationFixture(t)
	ctx := context.Background()
	f.setAuthConfig(t, func(c *store.AuthConfig) {
		c.SignInDisabled = true
		c.PrimaryAuthMode = store.AuthModeBoth
	})

	body, _ := json.Marshal(map[string]string{"client_id": f.client.ClientID, "identifier": f.appUser.Email, "password": "Secret123!x"})
	w := postJSONTo(t, f.s, "/auth/sign-in", string(body), nil)
	if w.Code != http.StatusForbidden || errorCode(w) != "sign_in_disabled" {
		t.Fatalf("password sign-in should be refused: %d %s", w.Code, w.Body.String())
	}
	// Even a wrong password gets the same answer (no password oracle).
	body, _ = json.Marshal(map[string]string{"client_id": f.client.ClientID, "identifier": f.appUser.Email, "password": "wrong"})
	if w = postJSONTo(t, f.s, "/auth/sign-in", string(body), nil); errorCode(w) != "sign_in_disabled" {
		t.Fatalf("wrong password should get the same answer: %s", w.Body.String())
	}

	body, _ = json.Marshal(map[string]string{"client_id": f.client.ClientID, "identifier": f.appUser.Email})
	if w = postJSONTo(t, f.s, "/auth/otp/send", string(body), nil); errorCode(w) != "sign_in_disabled" {
		t.Fatalf("otp send should be refused: %d %s", w.Code, w.Body.String())
	}

	// No new account either: it couldn't be used.
	newEmail := "paused-" + uuid.New().String()[:8] + "@example.com"
	body, _ = json.Marshal(map[string]string{"client_id": f.client.ClientID, "email": newEmail, "password": "Secret123!x"})
	if w = postJSONTo(t, f.s, "/auth/sign-up", string(body), nil); errorCode(w) != "sign_in_disabled" {
		t.Fatalf("sign-up should be refused while sign-ins are off: %d %s", w.Code, w.Body.String())
	}
	if u, _ := f.s.users.FindByEmailSimpleInTenant(ctx, f.tenant.ID, newEmail); u != nil {
		t.Fatal("an account was created while sign-ins are off")
	}

	// The refresh token issued before the switch no longer works.
	form := url.Values{"grant_type": {"refresh_token"}, "refresh_token": {f.appTok.RefreshToken}}
	req := httptest.NewRequest(http.MethodPost, "/oauth/token", strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	rec := httptest.NewRecorder()
	f.s.Router().ServeHTTP(rec, req)
	if rec.Code == http.StatusOK || !strings.Contains(rec.Body.String(), "sign_in_disabled") {
		t.Fatalf("refresh should be refused: %d %s", rec.Code, rec.Body.String())
	}

	// No authorization code for the existing hosted session either.
	q := url.Values{
		"client_id": {f.client.ClientID}, "redirect_uri": {f.client.RedirectURIs[0]}, "response_type": {"code"},
		"scope": {"openid"}, "state": {"s"}, "code_challenge": {"E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"}, "code_challenge_method": {"S256"},
	}
	req = httptest.NewRequest(http.MethodGet, "/oauth/authorize?"+q.Encode(), nil)
	req.AddCookie(&http.Cookie{Name: appSessionCookie, Value: f.appTok.SessionToken})
	rec = httptest.NewRecorder()
	f.s.Router().ServeHTTP(rec, req)
	if loc := rec.Header().Get("Location"); strings.Contains(loc, "code=") || !strings.Contains(loc, "error=access_denied") {
		t.Fatalf("authorize should deny, got %d %q", rec.Code, loc)
	}

	// The platform owner is not affected.
	if _, err := f.s.auth.SignIn(ctx, f.admin.Email, "Secret123!x", "127.0.0.1", "test"); err != nil {
		t.Fatalf("dashboard owner sign-in must keep working: %v", err)
	}

	// Turning it back on restores sign-in.
	f.setAuthConfig(t, func(c *store.AuthConfig) { c.SignInDisabled = false })
	body, _ = json.Marshal(map[string]string{"client_id": f.client.ClientID, "identifier": f.appUser.Email, "password": "Secret123!x"})
	if w = postJSONTo(t, f.s, "/auth/sign-in", string(body), nil); w.Code != http.StatusOK {
		t.Fatalf("sign-in after re-enable failed: %d %s", w.Code, w.Body.String())
	}
}

func TestDashboardCreatesUsers(t *testing.T) {
	f := newIsolationFixture(t)
	ctx := context.Background()
	f.setAuthConfig(t, func(c *store.AuthConfig) {
		c.SignUpDisabled = true
		c.PrimaryAuthMode = store.AuthModeBoth
	})

	// Email-only user signs in with a code.
	codeEmail := "code-" + uuid.New().String()[:8] + "@example.com"
	w := f.dashboardPost(t, "/dashboard/api/users", `{"email":"`+codeEmail+`","method":"code"}`)
	if w.Code != http.StatusCreated || strings.Contains(w.Body.String(), "password") {
		t.Fatalf("create code user: %d %s", w.Code, w.Body.String())
	}
	code, err := f.s.issueOTP(ctx, otpCacheKey(f.tenant.ID, codeEmail), codeEmail, f.client.ClientID)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := json.Marshal(map[string]string{"client_id": f.client.ClientID, "identifier": codeEmail, "code": code})
	if w = postJSONTo(t, f.s, "/auth/otp/verify", string(body), nil); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "access_token") {
		t.Fatalf("code user sign-in: %d %s", w.Code, w.Body.String())
	}

	// Password user gets a generated password, shown once, that works.
	pwEmail := "pw-" + uuid.New().String()[:8] + "@example.com"
	w = f.dashboardPost(t, "/dashboard/api/users", `{"email":"`+pwEmail+`","method":"password"}`)
	var created struct {
		Password string `json:"password"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &created)
	if w.Code != http.StatusCreated || len(created.Password) < 16 {
		t.Fatalf("create password user: %d %s", w.Code, w.Body.String())
	}
	body, _ = json.Marshal(map[string]string{"client_id": f.client.ClientID, "identifier": pwEmail, "password": created.Password})
	if w = postJSONTo(t, f.s, "/auth/sign-in", string(body), nil); w.Code != http.StatusOK {
		t.Fatalf("password user sign-in: %d %s", w.Code, w.Body.String())
	}

	// Duplicates and bad input are refused.
	if w = f.dashboardPost(t, "/dashboard/api/users", `{"email":"`+pwEmail+`","method":"code"}`); w.Code != http.StatusConflict {
		t.Fatalf("duplicate should conflict: %d %s", w.Code, w.Body.String())
	}
	if w = f.dashboardPost(t, "/dashboard/api/users", `{"email":"not-an-email","method":"code"}`); w.Code != http.StatusBadRequest {
		t.Fatalf("bad email should fail: %d", w.Code)
	}

	// An app end user can't use the endpoint.
	w = postJSONTo(t, f.s, "/dashboard/api/users", `{"email":"x-`+uuid.New().String()[:6]+`@example.com","method":"code"}`, func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+f.appTok.AccessToken)
	})
	if w.Code != http.StatusForbidden {
		t.Fatalf("app user created a user: %d %s", w.Code, w.Body.String())
	}
}

func TestPasskeySignInIsProjectScoped(t *testing.T) {
	f := newIsolationFixture(t)

	begin := func(clientID, email string) *httptest.ResponseRecorder {
		body, _ := json.Marshal(map[string]string{"client_id": clientID, "email": email})
		return postJSONTo(t, f.s, "/auth/passkey/sign-in/begin", string(body), nil)
	}

	// Off by default for projects.
	if w := begin(f.client.ClientID, f.appUser.Email); w.Code != http.StatusForbidden || errorCode(w) != "passkeys_disabled" {
		t.Fatalf("passkeys should be off: %d %s", w.Code, w.Body.String())
	}

	f.setAuthConfig(t, func(c *store.AuthConfig) { c.PasskeysEnabled = true })
	// An email that only exists outside the project is unknown here.
	if w := begin(f.client.ClientID, "nobody-"+uuid.New().String()[:6]+"@example.com"); w.Code != http.StatusUnauthorized {
		t.Fatalf("unknown project email: %d %s", w.Code, w.Body.String())
	}

	f.setAuthConfig(t, func(c *store.AuthConfig) { c.SignInDisabled = true })
	if w := begin(f.client.ClientID, f.appUser.Email); errorCode(w) != "sign_in_disabled" {
		t.Fatalf("passkey sign-in should honor the switch: %d %s", w.Code, w.Body.String())
	}

	// Registration needs the project's hosted session, not the dashboard one.
	req := httptest.NewRequest(http.MethodPost, "/auth/passkey/register/begin?client_id="+f.client.ClientID, nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: f.adminTok.SessionToken})
	rec := httptest.NewRecorder()
	f.s.Router().ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("dashboard session must not register a project passkey: %d %s", rec.Code, rec.Body.String())
	}
}
