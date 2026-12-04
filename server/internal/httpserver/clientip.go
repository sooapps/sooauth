package httpserver

import (
	"net"
	"net/http"
	"net/netip"
	"strings"
)

// clientIPHeader optionally names a header that a trusted edge proxy sets to
// the real client address (CLIENT_IP_HEADER, e.g. "X-Real-IP"). Only set it
// when every request passes through that proxy.
var clientIPHeader string

// cloudflareRanges is Cloudflare's published edge list
// (https://www.cloudflare.com/ips-v4 and /ips-v6).
var cloudflareRanges = mustPrefixes(
	"173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
	"141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
	"197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
	"104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
	"2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32",
	"2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
)

// clientIP returns the address rate limits and audit logs should use. It never
// trusts the client-written (leftmost) part of X-Forwarded-For:
//
//  1. Start from the TCP peer. If the peer is a private/loopback address (a
//     local reverse proxy such as Traefik), walk X-Forwarded-For from the
//     right, skipping private hops; that entry was written by our own proxy.
//  2. If that hop is a Cloudflare edge, use CF-Connecting-IP, which Cloudflare
//     sets and clients cannot override.
//  3. CLIENT_IP_HEADER, when configured, wins over both.
func clientIP(r *http.Request) string {
	if clientIPHeader != "" {
		if ip, ok := parseIP(r.Header.Get(clientIPHeader)); ok {
			return ip.String()
		}
	}

	hop, ok := peerIP(r.RemoteAddr)
	if ok && isPrivate(hop) {
		hop = rightmostPublicForwarded(r, hop)
	}
	if !ok {
		return r.RemoteAddr
	}

	if inPrefixes(hop, cloudflareRanges) {
		if ip, ok := parseIP(r.Header.Get("CF-Connecting-IP")); ok {
			return ip.String()
		}
	}
	return hop.String()
}

func peerIP(remoteAddr string) (netip.Addr, bool) {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		host = remoteAddr
	}
	return parseIP(host)
}

func rightmostPublicForwarded(r *http.Request, fallback netip.Addr) netip.Addr {
	var hops []string
	for _, v := range r.Header.Values("X-Forwarded-For") {
		hops = append(hops, strings.Split(v, ",")...)
	}
	last := fallback
	for i := len(hops) - 1; i >= 0; i-- {
		ip, ok := parseIP(hops[i])
		if !ok {
			// Malformed entry: stop rather than trust anything further left.
			return last
		}
		last = ip
		if !isPrivate(ip) {
			return ip
		}
	}
	return last
}

func parseIP(s string) (netip.Addr, bool) {
	ip, err := netip.ParseAddr(strings.TrimSpace(s))
	if err != nil {
		return netip.Addr{}, false
	}
	return ip.Unmap(), true
}

func isPrivate(ip netip.Addr) bool {
	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast()
}

func inPrefixes(ip netip.Addr, prefixes []netip.Prefix) bool {
	for _, p := range prefixes {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}

func mustPrefixes(cidrs ...string) []netip.Prefix {
	out := make([]netip.Prefix, 0, len(cidrs))
	for _, c := range cidrs {
		out = append(out, netip.MustParsePrefix(c))
	}
	return out
}
