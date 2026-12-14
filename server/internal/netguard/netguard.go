// Package netguard makes outbound HTTP requests to URLs that tenants control
// (dynamic field options, webhooks) safe from server-side request forgery.
//
// Every connection is checked after DNS resolution, at dial time, so a public
// hostname that resolves to a private address (or is re-pointed to one later)
// is refused just like a literal private IP.
package netguard

import (
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
)

// ErrBlockedDestination is returned when a URL or connection targets an
// address that tenant-controlled requests may not reach.
var ErrBlockedDestination = errors.New("destination address is not allowed")

const maxRedirects = 3

var allowPrivate atomic.Bool

// SetAllowPrivate lets requests reach private and loopback addresses. Only
// for local development (webhooks to localhost); never enable it in production.
func SetAllowPrivate(allow bool) { allowPrivate.Store(allow) }

var blockedPrefixes = func() []netip.Prefix {
	cidrs := []string{
		"0.0.0.0/8",       // "this" network
		"10.0.0.0/8",      // private
		"100.64.0.0/10",   // carrier-grade NAT
		"127.0.0.0/8",     // loopback
		"169.254.0.0/16",  // link-local, cloud metadata
		"172.16.0.0/12",   // private
		"192.0.0.0/24",    // IETF protocol assignments
		"192.0.2.0/24",    // TEST-NET-1
		"192.168.0.0/16",  // private
		"198.18.0.0/15",   // benchmarking
		"198.51.100.0/24", // TEST-NET-2
		"203.0.113.0/24",  // TEST-NET-3
		"224.0.0.0/4",     // multicast
		"240.0.0.0/4",     // reserved, broadcast
		"::/128",          // unspecified
		"::1/128",         // loopback
		"64:ff9b::/96",    // NAT64 (can embed private IPv4)
		"64:ff9b:1::/48",  // local-use NAT64
		"100::/64",        // discard
		"2001:db8::/32",   // documentation
		"fc00::/7",        // unique local
		"fe80::/10",       // link-local
		"ff00::/8",        // multicast
	}
	out := make([]netip.Prefix, 0, len(cidrs))
	for _, c := range cidrs {
		out = append(out, netip.MustParsePrefix(c))
	}
	return out
}()

// IsBlockedAddr reports whether ip is an address tenant requests must not reach.
func IsBlockedAddr(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsValid() {
		return true
	}
	for _, p := range blockedPrefixes {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}

// ValidateURL checks the parts of a URL that can be checked without DNS:
// http(s) only, a host, no credentials, and no literal blocked IP.
func ValidateURL(raw string) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return fmt.Errorf("invalid URL")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("URL must use http or https")
	}
	if u.User != nil {
		return fmt.Errorf("URL must not contain credentials")
	}
	host := u.Hostname()
	if host == "" {
		return fmt.Errorf("URL must have a host")
	}
	if allowPrivate.Load() {
		return nil
	}
	lower := strings.ToLower(strings.TrimSuffix(host, "."))
	if lower == "localhost" || strings.HasSuffix(lower, ".localhost") {
		return ErrBlockedDestination
	}
	if ip, err := netip.ParseAddr(host); err == nil && IsBlockedAddr(ip) {
		return ErrBlockedDestination
	}
	return nil
}

func dialControl(_, address string, _ syscall.RawConn) error {
	if allowPrivate.Load() {
		return nil
	}
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return ErrBlockedDestination
	}
	ip, err := netip.ParseAddr(host)
	if err != nil || IsBlockedAddr(ip) {
		return ErrBlockedDestination
	}
	return nil
}

// NewClient returns an HTTP client for tenant-controlled URLs: it refuses
// blocked addresses at connect time, ignores proxy environment variables,
// and follows at most a few http(s) redirects.
func NewClient(timeout time.Duration) *http.Client {
	dialer := &net.Dialer{
		Timeout:   5 * time.Second,
		KeepAlive: 30 * time.Second,
		Control:   dialControl,
	}
	transport := &http.Transport{
		Proxy:                 nil,
		DialContext:           dialer.DialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          20,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   5 * time.Second,
		ResponseHeaderTimeout: timeout,
	}
	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= maxRedirects {
				return errors.New("too many redirects")
			}
			return ValidateURL(req.URL.String())
		},
	}
}
