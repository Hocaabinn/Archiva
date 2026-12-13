package handlers

import (
	"encoding/csv"
	"net/http"
	"strconv"
	"strings"
	"sync"
)

type laporanDocRow struct {
	ID             string `json:"id"`
	KodeArsip      string `json:"kode_arsip"`
	NomorPPL       string `json:"nomor_ppl"`
	Judul          string `json:"judul"`
	Status         string `json:"status"`
	JumlahHalaman  int    `json:"jumlah_halaman"`
	TanggalDokumen string `json:"tanggal_dokumen"`
	LokasiSaatIni  string `json:"lokasi_saat_ini"`
	CreatedAt      string `json:"created_at"`
}

type laporanBoksRow struct {
	ID        string `json:"id"`
	NomorBoks string `json:"nomor_boks"`
	Status    string `json:"status"`
}

// LaporanRingkasan aggregates document & box statistics concurrently in Go.
func (s *Server) LaporanRingkasan(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		WriteError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	ctx := r.Context()
	_, role, code, msg := s.authenticateRole(ctx, r, "superadmin", "pic_aktif", "atasan_aktif", "pic_inaktif", "atasan_inaktif", "staff")
	if code != http.StatusOK {
		WriteError(w, code, msg)
		return
	}

	var (
		docs     []laporanDocRow
		boks     []laporanBoksRow
		docsErr  error
		boksErr  error
		wg       sync.WaitGroup
	)

	wg.Add(2)
	go func() {
		defer wg.Done()
		q := "dokumen?select=id,kode_arsip,nomor_ppl,judul,status,jumlah_halaman,tanggal_dokumen,lokasi_saat_ini,created_at"
		if role == "staff" {
			q += "&status=in.(aktif,inaktif)"
		}
		docsErr = s.SB.DoREST(ctx, http.MethodGet, q, nil, "", &docs)
	}()
	go func() {
		defer wg.Done()
		boksErr = s.SB.DoREST(ctx, http.MethodGet, "boks?select=id,nomor_boks,status", nil, "", &boks)
	}()
	wg.Wait()

	if docsErr != nil {
		WriteError(w, http.StatusInternalServerError, "Gagal memuat data dokumen: "+docsErr.Error())
		return
	}
	if boksErr != nil {
		WriteError(w, http.StatusInternalServerError, "Gagal memuat data boks: "+boksErr.Error())
		return
	}

	statusCounts := map[string]int{
		"menunggu_persetujuan": 0,
		"aktif":                0,
		"ditolak":              0,
		"inaktif":              0,
		"dibatalkan":           0,
	}
	totalLembar := 0
	for _, d := range docs {
		statusCounts[d.Status]++
		totalLembar += d.JumlahHalaman
	}

	boksPenuh := 0
	for _, b := range boks {
		if strings.EqualFold(b.Status, "Penuh") {
			boksPenuh++
		}
	}

	WriteJSON(w, http.StatusOK, map[string]any{
		"status":         "ok",
		"role":           role,
		"total_dokumen":  len(docs),
		"total_lembar":   totalLembar,
		"per_status":     statusCounts,
		"total_boks":     len(boks),
		"boks_penuh":     boksPenuh,
		"boks_tersedia":  len(boks) - boksPenuh,
	})
}

// LaporanExportCSV streams a UTF-8 BOM CSV file of documents ready for Microsoft Excel.
func (s *Server) LaporanExportCSV(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		WriteError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	ctx := r.Context()
	_, role, code, msg := s.authenticateRole(ctx, r, "superadmin", "pic_aktif", "atasan_aktif", "pic_inaktif", "atasan_inaktif", "staff")
	if code != http.StatusOK {
		WriteError(w, code, msg)
		return
	}

	q := "dokumen?select=id,kode_arsip,nomor_ppl,judul,status,jumlah_halaman,tanggal_dokumen,lokasi_saat_ini,created_at&order=created_at.desc"
	statusFilter := strings.TrimSpace(r.URL.Query().Get("status"))
	if role == "staff" {
		q += "&status=in.(aktif,inaktif)"
	} else if statusFilter != "" && statusFilter != "semua" {
		q += "&status=eq." + statusFilter
	}

	var docs []laporanDocRow
	if err := s.SB.DoREST(ctx, http.MethodGet, q, nil, "", &docs); err != nil {
		WriteError(w, http.StatusInternalServerError, "Gagal mengekspor data dokumen: "+err.Error())
		return
	}

	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="rekap-arsip-archiva.csv"`)
	w.WriteHeader(http.StatusOK)

	// Write UTF-8 BOM so Excel opens Indonesian characters cleanly.
	_, _ = w.Write([]byte{0xEF, 0xBB, 0xBF})

	cw := csv.NewWriter(w)
	_ = cw.Write([]string{
		"No",
		"Kode Arsip SIG",
		"Nomor Payment / PPL",
		"Judul Dokumen",
		"Status",
		"Jumlah Lembar",
		"Tanggal Dokumen",
		"Lokasi Saat Ini",
		"Waktu Upload",
	})

	for i, d := range docs {
		_ = cw.Write([]string{
			strconv.Itoa(i + 1),
			d.KodeArsip,
			d.NomorPPL,
			d.Judul,
			d.Status,
			strconv.Itoa(d.JumlahHalaman),
			d.TanggalDokumen,
			d.LokasiSaatIni,
			d.CreatedAt,
		})
	}
	cw.Flush()
}

