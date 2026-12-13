package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
)

type batchDeleteRequest struct {
	IDs    []string `json:"ids"`
	Alasan string   `json:"alasan"`
}

type docDeleteRow struct {
	ID        string `json:"id"`
	KodeArsip string `json:"kode_arsip"`
	Judul     string `json:"judul"`
	FilePath  string `json:"file_path"`
	Bucket    string `json:"bucket"`
}

// HapusMassal deletes multiple documents and their Storage objects in parallel.
// Only `superadmin` is allowed to invoke this endpoint.
func (s *Server) HapusMassal(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		WriteError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	ctx := r.Context()
	actorID, _, code, msg := s.authenticateRole(ctx, r, "superadmin")
	if code != http.StatusOK {
		WriteError(w, code, msg)
		return
	}

	var req batchDeleteRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		WriteError(w, http.StatusBadRequest, "Payload JSON tidak valid.")
		return
	}
	if len(req.IDs) == 0 {
		WriteError(w, http.StatusBadRequest, "Daftar ID dokumen tidak boleh kosong.")
		return
	}
	alasan := strings.TrimSpace(req.Alasan)
	if len(alasan) < 5 {
		WriteError(w, http.StatusBadRequest, "Alasan penghapusan massal wajib diisi (minimal 5 karakter).")
		return
	}

	// Fetch target documents.
	escapedIDs := make([]string, 0, len(req.IDs))
	for _, id := range req.IDs {
		if strings.TrimSpace(id) != "" {
			escapedIDs = append(escapedIDs, url.QueryEscape(strings.TrimSpace(id)))
		}
	}
	var docs []docDeleteRow
	query := fmt.Sprintf("dokumen?select=id,kode_arsip,judul,file_path,bucket&id=in.(%s)", strings.Join(escapedIDs, ","))
	if err := s.SB.DoREST(ctx, http.MethodGet, query, nil, "", &docs); err != nil {
		WriteError(w, http.StatusInternalServerError, "Gagal mengambil data dokumen: "+err.Error())
		return
	}

	if len(docs) == 0 {
		WriteError(w, http.StatusNotFound, "Tidak ada dokumen yang ditemukan untuk ID yang diberikan.")
		return
	}

	// Delete Storage objects in parallel.
	sem := make(chan struct{}, s.WorkerConcurrency)
	var wg sync.WaitGroup
	var mu sync.Mutex
	var storageErrors []string

	for _, d := range docs {
		if d.FilePath == "" {
			continue
		}
		wg.Add(1)
		go func(doc docDeleteRow) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			bucket := doc.Bucket
			if bucket == "" {
				bucket = "arsip-aktif"
			}
			if err := s.SB.DeleteStorageObject(ctx, bucket, doc.FilePath); err != nil {
				mu.Lock()
				storageErrors = append(storageErrors, fmt.Sprintf("%s: %v", doc.KodeArsip, err))
				mu.Unlock()
			}
		}(d)
	}
	wg.Wait()

	// Log audit before deleting rows (or record without FK if needed).
	_ = s.SB.DoREST(ctx, http.MethodPost, "log_aktivitas", map[string]any{
		"user_id":    actorID,
		"aksi":       "hapus_permanen",
		"keterangan": fmt.Sprintf("Hapus massal %d dokumen via Go worker. Alasan: %s", len(docs), alasan),
	}, "return=minimal", nil)

	// Delete document rows in one PostgREST call.
	delQuery := fmt.Sprintf("dokumen?id=in.(%s)", strings.Join(escapedIDs, ","))
	if err := s.SB.DoREST(ctx, http.MethodDelete, delQuery, nil, "return=minimal", nil); err != nil {
		WriteError(w, http.StatusInternalServerError, "Gagal menghapus baris dokumen di database: "+err.Error())
		return
	}

	WriteJSON(w, http.StatusOK, map[string]any{
		"status":         "ok",
		"deleted_count":  len(docs),
		"storage_errors": storageErrors,
	})
}

