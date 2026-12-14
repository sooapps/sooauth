package httpserver

import (
	"context"
	"errors"
	"net/http"

	"github.com/google/uuid"

	"github.com/sooapps/sooauth/server/internal/auth"
	"github.com/sooapps/sooauth/server/internal/i18n"
	"github.com/sooapps/sooauth/server/internal/store"
)

// errSignUpDisabled is returned by app sign-up paths when the project has
// closed self-service registration.
var errSignUpDisabled = errors.New("sign_up_disabled")

// projectSignInGate backs auth.Service.SetSignInGate: no token is issued or
// refreshed for an end user whose project has sign-ins turned off.
func (s *Server) projectSignInGate(ctx context.Context, tenantID uuid.UUID) error {
	tenant, err := s.tenants.FindByID(ctx, tenantID)
	if err != nil || tenant == nil {
		return nil
	}
	if tenant.AuthConfig.SignInDisabled {
		return auth.ErrSignInDisabled
	}
	return nil
}

// writeAccessControlError answers the two project switches with a stable
// error code. It reports whether err was one of them.
func writeAccessControlError(w http.ResponseWriter, err error) bool {
	switch {
	case errors.Is(err, auth.ErrSignInDisabled):
		writeJSON(w, http.StatusForbidden, map[string]string{
			"error":   "sign_in_disabled",
			"message": i18n.T(i18n.LangEN, "error.sign_in_disabled"),
		})
		return true
	case errors.Is(err, errSignUpDisabled), errors.Is(err, store.ErrRegistrationClosed):
		writeJSON(w, http.StatusForbidden, map[string]string{
			"error":   "sign_up_disabled",
			"message": i18n.T(i18n.LangEN, "error.sign_up_disabled"),
		})
		return true
	}
	return false
}
