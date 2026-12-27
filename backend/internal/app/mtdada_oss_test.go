package app

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMtdadaAliyunStorageProbe(t *testing.T) {
	t.Setenv("MTDADA_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	key := "mtdada/.mtdada-tests/platform/probe"
	var object []byte
	var methods []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/"+key || !strings.HasPrefix(r.Header.Get("Authorization"), "OSS ") {
			t.Errorf("unexpected object request %s %s", r.Method, r.URL.Path)
			http.Error(w, "bad request", 400)
			return
		}
		methods = append(methods, r.Method)
		switch r.Method {
		case http.MethodPut:
			body, err := io.ReadAll(r.Body)
			if err != nil || !bytes.Equal(body, []byte("mtdada-storage-test")) {
				t.Errorf("unexpected test payload, %v", err)
			}
			object = body
			w.Header().Set("ETag", "\"test\"")
		case http.MethodGet:
			if len(object) < 4 || r.Header.Get("Range") != "bytes=0-3" {
				http.Error(w, "invalid range", 416)
				return
			}
			w.Header().Set("Content-Range", "bytes 0-3/19")
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write(object[:4])
		case http.MethodDelete:
			object = nil
			w.WriteHeader(http.StatusNoContent)
		default:
			http.Error(w, "bad method", 405)
		}
	}))
	defer server.Close()
	err := verifyOSSConnection(ossSettingValue{Provider: aliyunOSSProvider, Endpoint: server.URL,
		AccessKeyID: "example", AccessKeySecret: "example", Bucket: "mtdada-test", PathPrefix: defaultOSSPathPrefix}, key)
	if err != nil {
		t.Fatal(err)
	}
	if object != nil || strings.Join(methods, ",") != "PUT,GET,DELETE" {
		t.Fatalf("unexpected probe %v", methods)
	}
}
