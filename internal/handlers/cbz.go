package handlers

import (
	"archive/zip"
	"io"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
)

const maxCBZPageSize = 64 << 20

var cbzTypes = map[string]string{
	".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
	".gif": "image/gif", ".avif": "image/avif", ".bmp": "image/bmp",
}

func cbzType(f *zip.File) string {
	if !f.Mode().IsRegular() || strings.HasPrefix(path.Base(f.Name), ".") || strings.Contains("/"+f.Name, "/__MACOSX/") {
		return ""
	}
	return cbzTypes[strings.ToLower(path.Ext(f.Name))]
}

// GetCBZ lists image entries or streams one by central directory index.
// Entry names are display metadata only and never become filesystem paths.
func (h *Handler) GetCBZ(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-cache")
	query := r.URL.Query()
	name := query.Get("path")
	full, err := h.convertToPhysicalPath(name)
	if err != nil || !strings.EqualFold(path.Ext(name), ".cbz") {
		h.respondError(w, "Invalid CBZ path", 400)
		return
	}
	file, err := h.openAllowedPath(full, os.O_RDONLY, 0)
	if err != nil {
		h.respondError(w, "Cannot open CBZ", 404)
		return
	}
	defer func() { _ = file.Close() }()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		h.respondError(w, "Invalid CBZ file", 400)
		return
	}
	book, err := zip.NewReader(file, info.Size())
	if err != nil {
		h.respondError(w, "Invalid CBZ archive", 422)
		return
	}
	if !query.Has("page") {
		type page struct {
			Index int    `json:"index"`
			Name  string `json:"name"`
		}
		pages := make([]page, 0)
		for i, f := range book.File {
			if cbzType(f) != "" {
				pages = append(pages, page{i, f.Name})
			}
		}
		h.respondSuccess(w, pages)
		return
	}
	i, err := strconv.Atoi(query.Get("page"))
	if err != nil || i < 0 || i >= len(book.File) || cbzType(book.File[i]) == "" {
		h.respondError(w, "Unknown CBZ page", 404)
		return
	}
	entry := book.File[i]
	if entry.UncompressedSize64 > maxCBZPageSize {
		h.respondError(w, "CBZ page exceeds 64 MiB", 413)
		return
	}
	src, err := entry.Open()
	if err != nil {
		h.respondError(w, "Cannot read CBZ page", 422)
		return
	}
	defer func() { _ = src.Close() }()
	w.Header().Set("Content-Type", cbzType(entry))
	w.Header().Set("Content-Security-Policy", "sandbox")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Length", strconv.FormatUint(entry.UncompressedSize64, 10))
	if _, err := io.Copy(w, io.LimitReader(src, maxCBZPageSize+1)); err != nil && r.Context().Err() == nil {
		h.logger.Warn("Cannot stream CBZ page", "page", i, "error", err)
	}
}
