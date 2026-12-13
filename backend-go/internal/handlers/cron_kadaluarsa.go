package handlers

import (
	"fmt"
	"math"
	"net/http"
	"net/url"
	"sync"
	"time"
)

type dokumenCronRow struct {
	ID                string `json:"id"`
	KodeArsip         string `json:"kode_arsip"`
	Judul             string `json:"judul"`
	TanggalKadaluarsa string `json:"tanggal_kadaluarsa"`
	PemilikID         string `json:"pemilik_id"`
	FilePath          string `json:"file_path"`
	Bucket            string `json:"bucket"`
}

type picProfileRow struct {
	ID          string `json:"id"`
	NamaLengkap string `json:"nama_lengkap"`
}

// CronKadaluarsa runs the daily retention job concurrently:
// 1. Sends H-90, H-30, H-7 expiration warnings (24h idempotent).
// 2. Moves expired `aktif` documents from `arsip-aktif` to `arsip-inaktif` in parallel.
func (s *Server) CronKadaluarsa(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost && r.Method != http.MethodGet {
		WriteError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	ctx := r.Context()
	if !s.isCronSecretValid(r) {
		_, _, code, msg := s.authenticateRole(ctx, r, "superadmin", "pic_inaktif")
		if code != http.StatusOK {
			WriteError(w, code, msg)
			return
		}
	}

	today := time.Now().UTC()
	todayStr := today.Format("2006-01-02")

	var activeDocs []dokumenCronRow
	if err := s.SB.DoREST(
		ctx,
		http.MethodGet,
		"dokumen?select=id,kode_arsip,judul,tanggal_kadaluarsa,pemilik_id,file_path,bucket&status=eq.aktif&tanggal_kadaluarsa=not.is.null",
		nil,
		"",
		&activeDocs,
	); err != nil {
		WriteError(w, http.StatusInternalServerError, "Gagal mengambil dokumen aktif: "+err.Error())
		return
	}

	// Find PIC Arsip Inaktif as the new holder for expired documents.
	var picRows []picProfileRow
	_ = s.SB.DoREST(ctx, http.MethodGet, "profiles?select=id,nama_lengkap&role=eq.pic_inaktif&limit=1", nil, "", &picRows)
	var picInaktifID string
	if len(picRows) > 0 {
		picInaktifID = picRows[0].ID
	}

	var expiredDocs []dokumenCronRow
	var warningDocs []struct {
		doc       dokumenCronRow
		sisaHari  int
		threshold string
	}

	for _, doc := range activeDocs {
		if doc.TanggalKadaluarsa == "" {
			continue
		}
		expDate, err := time.Parse("2006-01-02", doc.TanggalKadaluarsa[:min(10, len(doc.TanggalKadaluarsa))])
		if err != nil {
			continue
		}

		if doc.TanggalKadaluarsa[:min(10, len(doc.TanggalKadaluarsa))] < todayStr {
			expiredDocs = append(expiredDocs, doc)
			continue
		}

		sisaHari := int(math.Ceil(expDate.Sub(today).Hours() / 24))
		var threshold string
		switch {
		case sisaHari <= 90 && sisaHari > 85:
			threshold = "H-90"
		case sisaHari <= 30 && sisaHari > 25:
			threshold = "H-30"
		case sisaHari <= 7 && sisaHari > 0:
			threshold = "H-7"
		}
		if threshold != "" {
			warningDocs = append(warningDocs, struct {
				doc       dokumenCronRow
				sisaHari  int
				threshold string
			}{doc: doc, sisaHari: sisaHari, threshold: threshold})
		}
	}

	// Process expired documents using a bounded worker pool.
	type moveResult struct {
		kodeArsip string
		err       string
	}
	results := make([]moveResult, len(expiredDocs))
	sem := make(chan struct{}, s.WorkerConcurrency)
	var wg sync.WaitGroup

	for i, doc := range expiredDocs {
		wg.Add(1)
		go func(idx int, d dokumenCronRow) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			srcBucket := d.Bucket
			if srcBucket == "" {
				srcBucket = "arsip-aktif"
			}
			if d.FilePath != "" {
				if err := s.SB.MoveStorageObject(ctx, srcBucket, "arsip-inaktif", d.FilePath); err != nil {
					results[idx] = moveResult{kodeArsip: d.KodeArsip, err: err.Error()}
					return
				}
			}

			patch := map[string]any{
				"status":          "inaktif",
				"bucket":          "arsip-inaktif",
				"lokasi_saat_ini": "Gudang Inaktif",
			}
			if picInaktifID != "" {
				patch["pemegang_saat_ini"] = picInaktifID
			}

			if err := s.SB.DoREST(
				ctx,
				http.MethodPatch,
				"dokumen?id=eq."+url.QueryEscape(d.ID)+"&status=eq.aktif",
				patch,
				"return=minimal",
				nil,
			); err != nil {
				results[idx] = moveResult{kodeArsip: d.KodeArsip, err: err.Error()}
				return
			}

			_ = s.SB.DoREST(ctx, http.MethodPost, "log_aktivitas", map[string]any{
				"dokumen_id": d.ID,
				"aksi":       "pindah_inaktif",
				"keterangan": fmt.Sprintf("Dipindahkan otomatis ke Arsip Inaktif oleh cron Go (kedaluwarsa %s)", d.TanggalKadaluarsa),
			}, "return=minimal", nil)

			results[idx] = moveResult{kodeArsip: d.KodeArsip}
		}(i, doc)
	}
	wg.Wait()

	var moved []string
	var failed []map[string]string
	for _, res := range results {
		if res.err != "" {
			failed = append(failed, map[string]string{"kode_arsip": res.kodeArsip, "error": res.err})
		} else {
			moved = append(moved, res.kodeArsip)
		}
	}

	// Send H-90 / H-30 / H-7 warnings (24h idempotent).
	sinceYesterday := time.Now().UTC().Add(-24 * time.Hour).Format(time.RFC3339)
	warningsSent := 0
	for _, wItem := range warningDocs {
		var existing []map[string]any
		q := fmt.Sprintf(
			"notifikasi?select=id&dokumen_id=eq.%s&judul=ilike.*%s*&created_at=gte.%s&limit=1",
			url.QueryEscape(wItem.doc.ID),
			url.QueryEscape(wItem.threshold),
			url.QueryEscape(sinceYesterday),
		)
		if err := s.SB.DoREST(ctx, http.MethodGet, q, nil, "", &existing); err == nil && len(existing) > 0 {
			continue
		}
		if wItem.doc.PemilikID == "" {
			continue
		}
		_ = s.SB.DoREST(ctx, http.MethodPost, "notifikasi", map[string]any{
			"user_id":    wItem.doc.PemilikID,
			"dokumen_id": wItem.doc.ID,
			"judul":      fmt.Sprintf("Peringatan Kedaluwarsa (%s)", wItem.threshold),
			"isi":        fmt.Sprintf("Dokumen %q (%s) akan berakhir masa aktifnya dalam %d hari lagi.", wItem.doc.Judul, wItem.doc.KodeArsip, wItem.sisaHari),
		}, "return=minimal", nil)
		warningsSent++
	}

	WriteJSON(w, http.StatusOK, map[string]any{
		"status":         "ok",
		"tanggal":        todayStr,
		"total_aktif":    len(activeDocs),
		"dipindah_count": len(moved),
		"dipindah":       moved,
		"gagal_count":    len(failed),
		"gagal":          failed,
		"peringatan":     warningsSent,
	})
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
