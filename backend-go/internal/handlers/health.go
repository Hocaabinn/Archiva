package handlers

import (
	"net/http"
	"runtime"
	"time"
)

var startedAt = time.Now()

// Health returns service readiness and runtime diagnostics.
func (s *Server) Health(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		WriteError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{
		"status":             "ok",
		"service":            "archiva-backend-go",
		"go_version":         runtime.Version(),
		"worker_concurrency": s.WorkerConcurrency,
		"uptime_seconds":     int(time.Since(startedAt).Seconds()),
	})
}

