package httpserver

import (
	"net/http/httptest"
	"testing"
)

func TestClientIP(t *testing.T) {
	cases := []struct {
		name    string
		remote  string
		headers map[string]string
		header  string // CLIENT_IP_HEADER
		want    string
	}{
		{
			name:   "direct connection ignores spoofed forwarded headers",
			remote: "203.0.113.7:5555",
			headers: map[string]string{
				"X-Forwarded-For":  "1.2.3.4",
				"CF-Connecting-IP": "5.6.7.8",
			},
			want: "203.0.113.7",
		},
		{
			name:    "local proxy: spoofed leftmost XFF entry is ignored",
			remote:  "10.0.5.2:40000",
			headers: map[string]string{"X-Forwarded-For": "1.2.3.4, 198.51.100.9"},
			want:    "198.51.100.9",
		},
		{
			name:   "local proxy behind Cloudflare uses CF-Connecting-IP",
			remote: "10.0.5.2:40000",
			headers: map[string]string{
				"X-Forwarded-For":  "1.2.3.4, 188.114.96.8",
				"CF-Connecting-IP": "198.51.100.20",
			},
			want: "198.51.100.20",
		},
		{
			name:   "CF-Connecting-IP is ignored when the hop is not Cloudflare",
			remote: "10.0.5.2:40000",
			headers: map[string]string{
				"X-Forwarded-For":  "198.51.100.9",
				"CF-Connecting-IP": "5.6.7.8",
			},
			want: "198.51.100.9",
		},
		{
			name:    "skips private hops between proxies",
			remote:  "127.0.0.1:1",
			headers: map[string]string{"X-Forwarded-For": "198.51.100.9, 10.0.0.3, 172.18.0.4"},
			want:    "198.51.100.9",
		},
		{
			name:    "malformed entry stops the walk",
			remote:  "10.0.5.2:40000",
			headers: map[string]string{"X-Forwarded-For": "198.51.100.9, garbage, 10.0.0.3"},
			want:    "10.0.0.3",
		},
		{
			name:    "local proxy without XFF falls back to peer",
			remote:  "10.0.5.2:40000",
			headers: nil,
			want:    "10.0.5.2",
		},
		{
			name:    "configured header wins",
			remote:  "10.0.5.2:40000",
			headers: map[string]string{"X-Real-IP": "198.51.100.33", "X-Forwarded-For": "1.2.3.4"},
			header:  "X-Real-IP",
			want:    "198.51.100.33",
		},
		{
			name:    "invalid configured header value is ignored",
			remote:  "203.0.113.7:5555",
			headers: map[string]string{"X-Real-IP": "nope"},
			header:  "X-Real-IP",
			want:    "203.0.113.7",
		},
	}
	defer func(prev string) { clientIPHeader = prev }(clientIPHeader)
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			clientIPHeader = tc.header
			r := httptest.NewRequest("POST", "/auth/resend-verification", nil)
			r.RemoteAddr = tc.remote
			for k, v := range tc.headers {
				r.Header.Set(k, v)
			}
			if got := clientIP(r); got != tc.want {
				t.Fatalf("clientIP = %q, want %q", got, tc.want)
			}
		})
	}
}
