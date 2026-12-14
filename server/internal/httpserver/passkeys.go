package httpserver

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"github.com/sooapps/sooauth/server/internal/auth"
	"github.com/sooapps/sooauth/server/internal/store"
)

// passkeyProject resolves the project a passkey request is for. An empty
// client_id means the platform (dashboard). A project must have passkeys on.
func (s *Server) passkeyProject(w http.ResponseWriter, r *http.Request, clientID string) (tenant *store.Tenant, ok bool) {
	clientID = strings.TrimSpace(clientID)
	if clientID == "" {
		return nil, true
	}
	client, err := s.oauthClients.FindByClientID(r.Context(), clientID)
	if err != nil || client == nil || client.TenantID == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_client"})
		return nil, false
	}
	tenant, err = s.tenants.FindByID(r.Context(), *client.TenantID)
	if err != nil || tenant == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_client"})
		return nil, false
	}
	if !tenant.AuthConfig.PasskeysEnabled {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "passkeys_disabled", "message": "Passkeys are not enabled for this project."})
		return nil, false
	}
	return tenant, true
}

// passkeyUser is the signed-in user a passkey is managed for. A bearer token
// wins; with a client_id the hosted project session is used, otherwise the
// dashboard session, so a browser holding both never mixes them up.
func (s *Server) passkeyUser(r *http.Request, tenant *store.Tenant) *store.User {
	var user *store.User
	if bearerToken(r) != "" || tenant == nil {
		user, _ = s.currentUser(r)
	} else {
		user = s.appSessionUser(r)
	}
	if user == nil {
		return nil
	}
	var want *uuid.UUID
	if tenant != nil {
		want = &tenant.ID
	}
	if (user.TenantID == nil) != (want == nil) || (want != nil && *user.TenantID != *want) {
		return nil
	}
	return user
}

// Registration rides on a session, so it is same-origin only (no CORS).
func (s *Server) handlePasskeyRegisterBegin(w http.ResponseWriter, r *http.Request) {
	tenant, ok := s.passkeyProject(w, r, r.URL.Query().Get("client_id"))
	if !ok {
		return
	}
	user := s.passkeyUser(r, tenant)
	if user == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthenticated"})
		return
	}
	options, err := s.passkeys.BeginRegistration(r.Context(), user.ID)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "passkey_begin_failed"})
		return
	}
	writeJSON(w, http.StatusOK, options)
}

func (s *Server) handlePasskeyRegisterFinish(w http.ResponseWriter, r *http.Request) {
	tenant, ok := s.passkeyProject(w, r, r.URL.Query().Get("client_id"))
	if !ok {
		return
	}
	user := s.passkeyUser(r, tenant)
	if user == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthenticated"})
		return
	}
	body, _ := io.ReadAll(io.LimitReader(r.Body, 64*1024))
	if err := s.passkeys.FinishRegistration(r.Context(), user.ID, bytes.NewReader(body)); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "passkey_finish_failed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "passkey_registered"})
}

// handlePasskeyStatus tells the hosted page whether to offer adding a passkey.
func (s *Server) handlePasskeyStatus(w http.ResponseWriter, r *http.Request) {
	tenant, ok := s.passkeyProject(w, r, r.URL.Query().Get("client_id"))
	if !ok {
		return
	}
	user := s.passkeyUser(r, tenant)
	if user == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthenticated"})
		return
	}
	has, err := s.passkeys.HasPasskey(r.Context(), user.ID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "passkeys_unavailable"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"has_passkey": has})
}

func (s *Server) handlePasskeySignInBegin(w http.ResponseWriter, r *http.Request) {
	setPublicCORS(w, r)
	var payload struct {
		Email    string `json:"email"`
		ClientID string `json:"client_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
		return
	}
	tenant, ok := s.passkeyProject(w, r, payload.ClientID)
	if !ok {
		return
	}
	var tenantID *uuid.UUID
	if tenant != nil {
		if tenant.AuthConfig.SignInDisabled {
			writeAccessControlError(w, auth.ErrSignInDisabled)
			return
		}
		tenantID = &tenant.ID
	}
	options, state, err := s.passkeys.BeginLogin(r.Context(), tenantID, payload.Email)
	if err == auth.ErrInvalidCredentials {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid_credentials"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "passkey_begin_failed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"publicKey": options.Response, "state": state})
}

func (s *Server) handlePasskeySignInFinish(w http.ResponseWriter, r *http.Request) {
	setPublicCORS(w, r)
	var payload struct {
		State    string          `json:"state"`
		Response json.RawMessage `json:"response"`
		ClientID string          `json:"client_id"`
		Hosted   bool            `json:"hosted"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
		return
	}
	tenant, ok := s.passkeyProject(w, r, payload.ClientID)
	if !ok {
		return
	}
	var tenantID *uuid.UUID
	if tenant != nil {
		tenantID = &tenant.ID
	}
	bundle, err := s.passkeys.FinishLogin(r.Context(), tenantID, payload.State, bytes.NewReader(payload.Response), clientIP(r), r.UserAgent())
	if writeAccessControlError(w, err) {
		return
	}
	if errors.Is(err, auth.ErrUserDisabled) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "user_disabled"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "passkey_finish_failed"})
		return
	}
	if tenant == nil {
		s.setSessionCookiesFor(w, r, bundle)
		writeJSON(w, http.StatusOK, map[string]string{"message": "signed_in"})
		return
	}
	if payload.Hosted {
		setAppSessionCookie(w, s.cfg.CookieSecure, s.cfg.CookieDomain, bundle)
	}
	writeJSON(w, http.StatusOK, appTokenResponse(bundle))
}
