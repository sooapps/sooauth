package pages

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAssetURLHasContentHash(t *testing.T) {
	u := assetURL("app.js")
	if !strings.HasPrefix(u, "/auth/static/app.js?v=") || len(u) != len("/auth/static/app.js?v=")+12 {
		t.Fatalf("assetURL = %q", u)
	}
	if assetURL("missing.js") != "/auth/static/missing.js" {
		t.Fatal("missing asset should fall back to plain path")
	}
}

func TestStaticHandlerCacheControl(t *testing.T) {
	h := StaticHandler()
	for path, want := range map[string]string{
		"/app.js?v=abc": "public, max-age=31536000, immutable",
		"/app.js":       "public, max-age=3600",
	} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
		if got := rec.Header().Get("Cache-Control"); got != want {
			t.Fatalf("%s: Cache-Control = %q, want %q", path, got, want)
		}
	}
}
