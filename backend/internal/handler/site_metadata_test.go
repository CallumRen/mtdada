package handler

import (
	"strings"
	"testing"
)

func TestBuildSitemap(t *testing.T) {
	body, err := buildSitemap("https://mtdada.example", []string{"/", "/welcome"})
	if err != nil {
		t.Fatal(err)
	}
	text := string(body)
	if !strings.HasPrefix(text, "<?xml version=\"1.0\" encoding=\"UTF-8\"?>") {
		t.Fatalf("sitemap missing XML header: %q", text)
	}
	for _, want := range []string{"https://mtdada.example/", "https://mtdada.example/welcome", "sitemaps.org/schemas/sitemap/0.9"} {
		if !strings.Contains(text, want) {
			t.Fatalf("sitemap missing %q: %s", want, text)
		}
	}
}

func TestBuildRobots(t *testing.T) {
	text := buildRobots("https://mtdada.example")
	for _, want := range []string{"Allow: /", "Disallow: /api/", "Disallow: /admin", "Sitemap: https://mtdada.example/sitemap.xml"} {
		if !strings.Contains(text, want) {
			t.Fatalf("robots missing %q: %s", want, text)
		}
	}
}
