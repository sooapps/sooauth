package auth

import (
	"context"
	"fmt"
	"log/slog"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/sooapps/sooauth/server/internal/crypto/token"
	"github.com/sooapps/sooauth/server/internal/emailverify"
	"github.com/sooapps/sooauth/server/internal/mail"
	"github.com/sooapps/sooauth/server/internal/store"
)

type AppVerificationEmailOpts struct {
	BrandName string
	User      *store.User
	Delivery  emailverify.Delivery
	ClientID  string
	ReturnTo  string
	Lang      string
}

type verificationMailOpts struct {
	BrandName string
	User      *store.User
	Delivery  emailverify.Delivery
	ClientID  string
	ReturnTo  string
	AppScoped bool
	Lang      string
}

func (s *Service) sendVerificationMail(ctx context.Context, opts verificationMailOpts) error {
	var tenantID *uuid.UUID
	if opts.User != nil {
		tenantID = opts.User.TenantID
	}
	mailer := s.resolveMailer(ctx, tenantID)

	if s.cfg.Env == "production" && mailer == s.mail && !s.cfg.SMTPConfigured() {
		return fmt.Errorf("SMTP not configured")
	}
	if opts.User == nil {
		return fmt.Errorf("user required")
	}

	_ = s.tokens.DeletePending(ctx, opts.User.ID, "email_verify", "email_verify_code")

	expires := time.Now().UTC().Add(24 * time.Hour)
	content := mail.VerificationDelivery{}

	if opts.Delivery.IncludesLink() {
		plain, hash, err := token.Generate()
		if err != nil {
			return err
		}
		if err := s.tokens.Create(ctx, opts.User.ID, opts.User.Email, "email_verify", hash, expires); err != nil {
			return err
		}
		q := url.Values{"token": {plain}}
		if cid := strings.TrimSpace(opts.ClientID); cid != "" {
			q.Set("client_id", cid)
		}
		if rt := strings.TrimSpace(opts.ReturnTo); rt != "" {
			q.Set("return_to", rt)
		}
		content.LinkURL = fmt.Sprintf("%s/auth/verify?%s", trimSlash(s.cfg.AppURL), q.Encode())
	}

	if opts.Delivery.IncludesCode() {
		code, hash, err := emailverify.GenerateCode()
		if err != nil {
			return err
		}
		if err := s.tokens.Create(ctx, opts.User.ID, opts.User.Email, "email_verify_code", hash, expires); err != nil {
			return err
		}
		content.Code = code
	}

	tx := mail.Transactional{BrandName: opts.BrandName, AppURL: s.cfg.AppURL, Lang: opts.Lang}
	subject, plainBody, htmlBody := tx.VerificationDeliveryEmail(content, opts.AppScoped)
	return sendLogged(mailer, "verification", mail.Outbound{
		To:      opts.User.Email,
		Subject: subject,
		Plain:   plainBody,
		HTML:    htmlBody,
	})
}

func (s *Service) sendVerificationEmail(ctx context.Context, user *store.User, lang string) error {
	return s.sendVerificationMail(ctx, verificationMailOpts{
		BrandName: s.cfg.BrandName,
		User:      user,
		Delivery:  emailverify.DeliveryLink,
		AppScoped: false,
		Lang:      lang,
	})
}

func (s *Service) ResendAppVerification(ctx context.Context, opts AppVerificationEmailOpts, tenantID uuid.UUID, email, ip string) error {
	if ok, _ := s.limit.Allow(ctx, "verify_resend_ip", ip, 5, time.Minute); !ok {
		return ErrRateLimited
	}
	if ok, _ := s.limit.Allow(ctx, "verify_resend_email", email, 3, time.Minute); !ok {
		return ErrRateLimited
	}

	user, err := s.users.FindByEmailSimpleInTenant(ctx, tenantID, email)
	if err != nil {
		return err
	}
	if user == nil || user.EmailVerifiedAt != nil {
		slog.Info("verification resend skipped", "scope", "project", "tenant_id", tenantID, "user_found", user != nil)
		return nil
	}
	opts.User = user
	if err := s.sendVerificationMail(ctx, verificationMailOpts{
		BrandName: opts.BrandName,
		User:      opts.User,
		Delivery:  opts.Delivery,
		ClientID:  opts.ClientID,
		ReturnTo:  opts.ReturnTo,
		AppScoped: true,
		Lang:      opts.Lang,
	}); err != nil {
		return fmt.Errorf("%w: %v", ErrEmailDelivery, err)
	}
	uid := user.ID
	s.audit.Log(ctx, &uid, "verification_resent", map[string]any{"email": user.Email}, ip)
	return nil
}

func (s *Service) SendAppVerificationEmail(ctx context.Context, opts AppVerificationEmailOpts) error {
	return s.sendVerificationMail(ctx, verificationMailOpts{
		BrandName: opts.BrandName,
		User:      opts.User,
		Delivery:  opts.Delivery,
		ClientID:  opts.ClientID,
		ReturnTo:  opts.ReturnTo,
		AppScoped: true,
		Lang:      opts.Lang,
	})
}

// SendSignInCode emails a one-time code through the project's mail settings.
func (s *Service) SendSignInCode(ctx context.Context, tenantID uuid.UUID, to, brand, code, lang string, mfa bool) error {
	mailer := s.resolveMailer(ctx, &tenantID)
	if s.cfg.Env == "production" && mailer == s.mail && !s.cfg.SMTPConfigured() {
		return fmt.Errorf("%w: SMTP not configured", ErrEmailDelivery)
	}
	tx := mail.Transactional{BrandName: brand, AppURL: s.cfg.AppURL, Lang: lang}
	subject, plainBody, htmlBody := tx.SignInCodeEmail(code, mfa)
	if err := sendLogged(mailer, "sign_in_code", mail.Outbound{To: to, Subject: subject, Plain: plainBody, HTML: htmlBody}); err != nil {
		return fmt.Errorf("%w: %v", ErrEmailDelivery, err)
	}
	return nil
}

// sendLogged sends msg and records the outcome, so delivery problems are
// visible in server logs. Only the recipient domain is logged.
func sendLogged(sender mail.Sender, kind string, msg mail.Outbound) error {
	toDomain := msg.To
	if i := strings.LastIndex(toDomain, "@"); i >= 0 {
		toDomain = toDomain[i+1:]
	}
	senderType := fmt.Sprintf("%T", sender)
	if err := sender.SendOutbound(msg); err != nil {
		slog.Error("email send failed", "kind", kind, "to_domain", toDomain, "sender", senderType, "err", err)
		return err
	}
	slog.Info("email handed to provider", "kind", kind, "to_domain", toDomain, "sender", senderType)
	return nil
}
