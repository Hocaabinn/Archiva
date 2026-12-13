package handlers

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"

	"archiva-backend/internal/supabase"
)

// Server holds shared dependencies for all HTTP handlers.
type Server struct {
	SB                *supabase.Client
	CronSecret        string
	WorkerConcurrency int
}

// WriteJSON writes a JSON payload with the given HTTP status code.
func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// WriteError writes a standardized JSON error response.
func WriteError(w http.ResponseWriter, status int, msg string) {
	WriteJSON(w, status, map[string]string{"error": msg})
}

func (s *Server) isCronSecretValid(r *http.Request) bool {
	if s.CronSecret == "" {
		return false
	}
	auth := strings.TrimSpace(r.Header.Get("Authorization"))
	expected := "Bearer " + s.CronSecret
	return subtle.ConstantTimeCompare([]byte(auth), []byte(expected)) == 1
}

type profileRoleRow struct {
	ID   string `json:"id"`
	Role string `json:"role"`
}

// authenticateRole verifies the Bearer JWT and checks if the user's role is in allowedRoles.
func (s *Server) authenticateRole(ctx context.Context, r *http.Request, allowedRoles ...string) (string, string, int, string) {
	auth := strings.TrimSpace(r.Header.Get("Authorization"))
	if !strings.HasPrefix(auth, "Bearer ") {
		return "", "", http.StatusUnauthorized, "Akses Ditolak: Token otorisasi tidak ditemukan."
	}
	token := strings.TrimSpace(strings.TrimPrefix(auth, "Bearer "))
	if token == "" {
		return "", "", http.StatusUnauthorized, "Akses Ditolak: Token kosong."
	}

	user, err := s.SB.VerifyUserJWT(ctx, token)
	if err != nil || user == nil {
		return "", "", http.StatusUnauthorized, "Akses Ditolak: Sesi tidak valid atau kedaluwarsa."
	}

	var rows []profileRoleRow
	query := "profiles?select=id,role&id=eq." + url.QueryEscape(user.ID) + "&limit=1"
	if err := s.SB.DoREST(ctx, http.MethodGet, query, nil, "", &rows); err != nil || len(rows) == 0 {
		return "", "", http.StatusForbidden, "Profil pengguna tidak ditemukan."
	}

	role := rows[0].Role
	for _, allowed := range allowedRoles {
		if role == allowed {
			return user.ID, role, http.StatusOK, ""
		}
	}
	return "", "", http.StatusForbidden, "Akses Ditolak: Peran Anda tidak memiliki izin untuk aksi ini."
}

