package pages

import (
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
