package netguard

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strconv"
	"testing"
	"time"
)

func TestValidateURLRejectsUnsafeTargets(t *testing.T) {
	SetAllowPrivate(false)
	bad := []string{
		"http://127.0.0.1:8080/.well-known/openid-configuration",
		"http://169.254.169.254/latest/meta-data/",
		"http://10.0.0.5/",
		"http://192.168.1.1/",
		"http://[::1]/",
		"http://[::ffff:127.0.0.1]/",
		"http://[fd00::1]/",
		"http://localhost:8080/",
		"http://api.localhost/",
		"http://0.0.0.0/",
		"file:///etc/passwd",
		"gopher://example.com/",
		"https://user:pass@example.com/",
		"https:///nohost",
	}
	for _, raw := range bad {
		if err := ValidateURL(raw); err == nil {
			t.Errorf("ValidateURL(%q) = nil, want error", raw)
		}
	}
	good := []string{"https://api.example.com/ranks", "http://93.184.216.34/x"}
	for _, raw := range good {
		if err := ValidateURL(raw); err != nil {
			t.Errorf("ValidateURL(%q) = %v, want nil", raw, err)
		}
	}
}

func TestIsBlockedAddr(t *testing.T) {
	for _, s := range []string{"127.0.0.1", "10.1.2.3", "172.20.0.1", "169.254.169.254", "100.64.0.1", "::1", "fe80::1", "::ffff:10.0.0.1"} {
		if !IsBlockedAddr(netip.MustParseAddr(s)) {
			t.Errorf("%s should be blocked", s)
		}
	}
	for _, s := range []string{"8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"} {
		if IsBlockedAddr(netip.MustParseAddr(s)) {
			t.Errorf("%s should be allowed", s)
		}
	}
}

// A hostname that resolves to loopback is refused at connect time, which is
// what stops DNS-based bypasses of ValidateURL.
func TestClientRefusesLoopbackAfterResolution(t *testing.T) {
	SetAllowPrivate(false)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("internal secret"))
	}))
	defer srv.Close()

	client := NewClient(2 * time.Second)
	// "localhost.": resolves to loopback without being caught by the
	// literal-IP check in the dialer input.
	_, port := splitPort(t, srv.URL)
	_, err := client.Get("http://localhost." + ":" + port + "/")
	if err == nil || !errors.Is(err, ErrBlockedDestination) {
		t.Fatalf("expected blocked destination, got %v", err)
	}
	if _, err := client.Get(srv.URL); err == nil || !errors.Is(err, ErrBlockedDestination) {
		t.Fatalf("expected blocked destination for %s, got %v", srv.URL, err)
	}
}

func TestClientRefusesRedirectToLoopback(t *testing.T) {
	SetAllowPrivate(true) // let the first hop reach the test server
	internal := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	defer internal.Close()
	front := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		SetAllowPrivate(false) // from here on, act like production
		http.Redirect(w, r, internal.URL+"/admin", http.StatusFound)
	}))
	defer front.Close()
	defer SetAllowPrivate(false)

	_, err := NewClient(2 * time.Second).Get(front.URL)
	if err == nil || !errors.Is(err, ErrBlockedDestination) {
		t.Fatalf("expected redirect to loopback to be blocked, got %v", err)
	}
}

func TestAllowPrivateForDevelopment(t *testing.T) {
	SetAllowPrivate(true)
	defer SetAllowPrivate(false)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	defer srv.Close()
	resp, err := NewClient(2 * time.Second).Get(srv.URL)
	if err != nil {
		t.Fatalf("dev mode should reach local server: %v", err)
	}
	resp.Body.Close()
}

func splitPort(t *testing.T, raw string) (string, string) {
	t.Helper()
	ap, err := netip.ParseAddrPort(raw[len("http://"):])
	if err != nil {
		t.Fatal(err)
	}
	return ap.Addr().String(), strconv.Itoa(int(ap.Port()))
}
