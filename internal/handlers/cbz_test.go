package handlers

import (
	"archive/zip"
	"bytes"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestCBZ(t *testing.T) {
	h := newContentTestHandler(t)
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	for _, name := range []string{"ComicInfo.xml", "__MACOSX/cover.jpg", "chapter/2.PNG", "evil.svg", ".hidden.jpg"} {
		w, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.Write([]byte("page")); err != nil {
			t.Fatal(err)
		}
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	writeTestFile(t, filepath.Join(h.config.StorageDir, "book.CBZ"), buf.String())
	writeTestFile(t, filepath.Join(h.config.StorageDir, "bad.cbz"), "broken")
	for query, status := range map[string]int{"book.CBZ": 200, "book.CBZ&page=2": 200, "book.CBZ&page=3": 404, "book.CBZ&page=-1": 404, "book.CBZ&page=99": 404, "bad.cbz": 422, "book.zip": 400} {
		res := httptest.NewRecorder()
		h.GetCBZ(res, httptest.NewRequest("GET", "/api/files/cbz?path=/"+query, nil))
		if res.Code != status {
			t.Errorf("%s: %d", query, res.Code)
		}
		if query == "book.CBZ" && !strings.Contains(res.Body.String(), `"data":[{"index":2,"name":"chapter/2.PNG"}]`) {
			t.Error(res.Body.String())
		}
		if query == "book.CBZ&page=2" && (res.Body.String() != "page" || res.Header().Get("Content-Type") != "image/png" || res.Header().Get("Content-Security-Policy") != "sandbox") {
			t.Error(res)
		}
	}
}
