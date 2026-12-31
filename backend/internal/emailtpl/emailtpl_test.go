package emailtpl

import (
	"strings"
	"testing"
)

func TestRenderCodeEscapesAndKeepsCopyableCode(t *testing.T) {
	rendered, err := RenderCode(CodeEmail{Brand: "<b>马蹄哒哒</b>", Heading: "注册", Intro: "你正在注册", Code: "042517", Recipient: "a@example.com"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(rendered.Subject, "042517 是你的") {
		t.Fatalf("subject = %q", rendered.Subject)
	}
	if strings.Contains(rendered.HTML, "<b>马蹄哒哒</b>") || !strings.Contains(rendered.HTML, "&lt;b&gt;") {
		t.Fatal("brand must be HTML-escaped")
	}
	if !strings.Contains(rendered.HTML, "user-select:all") || !strings.Contains(rendered.Text, "\n验证码：042517\n") {
		t.Fatal("code must be selectable in HTML and on its own line in text")
	}
}
