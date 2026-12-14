package httpserver

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/mail"
	"strings"

	"github.com/sooapps/sooauth/server/internal/store"
)

// Sign-in methods for an account created from the dashboard.
const (
	createdUserCode     = "code"     // email only; signs in with a 6-digit email code
	createdUserPassword = "password" // email + generated password, shown once
)

// handleDashboardCreateUser lets a project owner create an end user directly,
// which is how accounts are added while self-service sign-up is closed.
// The email counts as verified because the owner vouches for it.
func (s *Server) handleDashboardCreateUser(w http.ResponseWriter, r *http.Request) {
	dash, ok := s.requireDashboard(w, r)
	if !ok || !accountCSRFValid(w, r) {
		return
	}
	var body struct {
		Email  string `json:"email"`
		Method string `json:"method"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	if addr, err := mail.ParseAddress(email); err != nil || addr.Address != email {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_email", "message": "Enter a valid email address."})
		return
	}
	method := strings.TrimSpace(body.Method)
	if method != createdUserCode && method != createdUserPassword {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_method", "message": `method must be "code" or "password".`})
		return
	}

	tenant := dash.tenant
	password := ""
	if method == createdUserPassword {
		var err error
		password, err = generatePassword(tenant)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "password_failed"})
			return
		}
	}

	user, err := s.users.CreateAppUserFlexible(r.Context(), tenant.ID, email, "", "", password, nil)
	if errors.Is(err, store.ErrEmailTaken) {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "email_already_registered", "message": "A user with this email already exists in this project."})
		return
	}
	if err != nil || user == nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "create_failed"})
		return
	}
	_ = s.users.MarkEmailVerified(r.Context(), user.ID)
	if err := s.tenantUsers.LinkWithMethod(r.Context(), tenant.ID, user.ID, "admin"); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "create_failed"})
		return
	}

	uid := dash.user.ID
	s.audit.Log(r.Context(), &uid, "app_user_created", map[string]any{"created_user_id": user.ID.String(), "tenant_id": tenant.ID.String(), "method": method}, clientIP(r))
	if s.webhooks != nil {
		s.webhooks.Emit(r.Context(), &tenant.ID, "user.created", user, map[string]any{"method": "dashboard"})
	}

	out := map[string]any{
		"id":     user.ID,
		"email":  user.Email,
		"method": method,
	}
	if password != "" {
		// Returned once; only the hash is stored.
		out["password"] = password
	}
	// Tell the owner when the project settings won't let this user sign in.
	cfg := tenant.AuthConfig
	switch {
	case method == createdUserCode && !cfg.AllowsOTP():
		out["warning"] = "codes_disabled"
	case method == createdUserPassword && !cfg.AllowsPassword():
		out["warning"] = "password_disabled"
	case cfg.SignInDisabled:
		out["warning"] = "sign_in_disabled"
	}
	writeJSON(w, http.StatusCreated, out)
}

const (
	pwLower   = "abcdefghjkmnpqrstuvwxyz"
	pwUpper   = "ABCDEFGHJKLMNPQRSTUVWXYZ"
	pwDigits  = "23456789"
	pwSpecial = "!@#$%*-_+=?"
)

// generatePassword returns a random password that meets the project's
// password policy: at least 16 characters with every character class.
func generatePassword(tenant *store.Tenant) (string, error) {
	length := 16
	if min := tenant.PasswordPolicy().MinLength; min > length {
		length = min
	}
	all := pwLower + pwUpper + pwDigits + pwSpecial
	out := make([]byte, 0, length)
	for _, set := range []string{pwLower, pwUpper, pwDigits, pwSpecial} {
		c, err := randChar(set)
		if err != nil {
			return "", err
		}
		out = append(out, c)
	}
	for len(out) < length {
		c, err := randChar(all)
		if err != nil {
			return "", err
		}
		out = append(out, c)
	}
	// Shuffle so the class order isn't fixed.
	for i := len(out) - 1; i > 0; i-- {
		j, err := rand.Int(rand.Reader, big.NewInt(int64(i+1)))
		if err != nil {
			return "", err
		}
		out[i], out[j.Int64()] = out[j.Int64()], out[i]
	}
	pw := string(out)
	if err := tenant.PasswordPolicy().Validate(pw); err != nil {
		return "", err
	}
	return pw, nil
}

func randChar(set string) (byte, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(int64(len(set))))
	if err != nil {
		return 0, err
	}
	return set[n.Int64()], nil
}
