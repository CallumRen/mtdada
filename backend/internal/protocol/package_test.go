package protocol

import (
	"archive/zip"
	"bytes"
	"testing"
)

func TestParsePluginPackageRejectsBareManifest(t *testing.T) {
	if _, err := ParsePluginPackage([]byte(`{"apiVersion":"mtdada.plugin/v1"}`)); err == nil {
		t.Fatal("bare JSON manifest was accepted as a plugin package")
	}
}

const webPackageManifest = `{
        "apiVersion":"mtdada.plugin/v1",
        "id":"ui-extension",
        "name":"UI Extension",
        "version":"1.0.0",
        "entry":"web/entry.js",
        "surfaces":["fullscreen"],
        "runtime":{"web":"sandbox"},
        "contributes":{"commands":[{"id":"ui-extension/open","label":"Open UI"}]}
    }`

func TestParsePluginPackageValidatesWebEntry(t *testing.T) {
	manifest := []byte(webPackageManifest)
	pkg, err := ParsePluginPackage(zipPluginPackage(t, map[string][]byte{"manifest.json": manifest, "web/entry.js": []byte("self.postMessage({type:'ready'})")}))
	if err != nil {
		t.Fatal(err)
	}
	if pkg.Manifest.Entry != "web/entry.js" || len(pkg.Files["web/entry.js"]) == 0 {
		t.Fatalf("package = %#v", pkg)
	}

	missingEntry := zipPluginPackage(t, map[string][]byte{"manifest.json": manifest})
	if _, err := ParsePluginPackage(missingEntry); err == nil {
		t.Fatal("missing web entry was accepted")
	}

	forbidden := zipPluginPackage(t, map[string][]byte{"manifest.json": manifest, "web/entry.js": []byte("ready"), "server/entry.js": []byte("unsafe")})
	if _, err := ParsePluginPackage(forbidden); err == nil {
		t.Fatal("forbidden package path was accepted")
	}
}

func TestInspectPluginPackageValidatesStructureWithoutContents(t *testing.T) {
	manifest := []byte(webPackageManifest)
	info, err := InspectPluginPackage(zipPluginPackage(t, map[string][]byte{"manifest.json": manifest, "web/entry.js": []byte("binary")}))
	if err != nil {
		t.Fatal(err)
	}
	if info.Manifest.Metadata.ID != "ui-extension" || len(info.ManifestRaw) == 0 {
		t.Fatalf("info = %#v", info)
	}
	if _, err := InspectPluginPackage(zipPluginPackage(t, map[string][]byte{"manifest.json": manifest})); err == nil {
		t.Fatal("web package without entry was accepted by inspection")
	}
	if _, err := InspectPluginPackage(zipPluginPackage(t, map[string][]byte{"manifest.json": manifest, "web/entry.js": []byte("x"), "server/evil": []byte("x")})); err == nil {
		t.Fatal("forbidden package path was accepted by inspection")
	}
}

// ParsePluginPackageFiles 只解压选中的条目；未选中的条目以 nil 登记，便于存在性判断。
func TestParsePluginPackageFilesLoadsOnlySelectedEntries(t *testing.T) {
	manifest := []byte(webPackageManifest)
	data := zipPluginPackage(t, map[string][]byte{
		"manifest.json":                 manifest,
		"web/entry.js":  []byte("entry"),
		"web/extra.js": []byte("extra"),
	})
	pkg, err := ParsePluginPackageFiles(data, func(name string) bool { return name == "web/entry.js" })
	if err != nil {
		t.Fatal(err)
	}
	if string(pkg.Files["web/entry.js"]) != "entry" {
		t.Fatalf("selected entry content = %q", pkg.Files["web/entry.js"])
	}
	if content, listed := pkg.Files["web/extra.js"]; !listed || content != nil {
		t.Fatalf("unselected entry must be listed with nil content, got listed=%v content=%q", listed, content)
	}
	if len(pkg.ManifestRaw) == 0 {
		t.Fatal("manifest must always be loaded")
	}
}

func zipPluginPackage(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	for name, data := range files {
		file, err := writer.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := file.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}
