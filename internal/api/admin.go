package api

import (
	"context"
	"encoding/json"
	"net/http"
	"time"
)

// Admin routes let you mutate chaos state at runtime without restarts.
// Mount under /admin - close this off in any real environment.

func (h *handlers) registerAdmin(mux *http.ServeMux) {
	mux.HandleFunc("GET /admin/chaos", h.adminChaosGet)
	mux.HandleFunc("POST /admin/chaos", h.adminChaosSet)
	mux.HandleFunc("POST /admin/chaos/reset", h.adminChaosReset)
	mux.HandleFunc("GET /admin/status", h.adminStatus)
}

func (h *handlers) adminChaosGet(w http.ResponseWriter, r *http.Request) {
	jsonOK(w, h.Chaos.Snapshot())
}

func (h *handlers) adminChaosSet(w http.ResponseWriter, r *http.Request) {
	var body struct {
		FlakyRate         *float64 `json:"flaky_rate"`
		SlowMinMs         *int64   `json:"slow_min_ms"`
		SlowMaxMs         *int64   `json:"slow_max_ms"`
		LatencyMultiplier *float64 `json:"latency_multiplier"`
		RedisDown         *bool    `json:"redis_down"`
		KafkaDown         *bool    `json:"kafka_down"`
		// "open", "half-open", "closed"
		CircuitBreaker *string `json:"circuit_breaker"`
		// seconds to keep CB open before transitioning to half-open
		CBOpenSeconds *int `json:"cb_open_seconds"`
	}

	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		jsonError(w, "invalid body", http.StatusBadRequest)
		return
	}

	snap := h.Chaos.Snapshot()

	if body.FlakyRate != nil {
		h.Chaos.SetFlakyRate(*body.FlakyRate)
	}
	if body.SlowMinMs != nil || body.SlowMaxMs != nil {
		lo := snap["slow_min_ms"].(int64)
		hi := snap["slow_max_ms"].(int64)
		if body.SlowMinMs != nil {
			lo = *body.SlowMinMs
		}
		if body.SlowMaxMs != nil {
			hi = *body.SlowMaxMs
		}
		h.Chaos.SetSlowRange(lo, hi)
	}
	if body.LatencyMultiplier != nil {
		h.Chaos.SetLatencyMultiplier(*body.LatencyMultiplier)
	}
	if body.RedisDown != nil {
		h.Chaos.SetRedisDown(*body.RedisDown)
	}
	if body.KafkaDown != nil {
		h.Chaos.SetKafkaDown(*body.KafkaDown)
	}
	if body.CircuitBreaker != nil {
		dur := 30 * time.Second
		if body.CBOpenSeconds != nil {
			dur = time.Duration(*body.CBOpenSeconds) * time.Second
		}
		h.Chaos.SetCBState(*body.CircuitBreaker, dur)
	}

	jsonOK(w, h.Chaos.Snapshot())
}

// adminStatus returns a single JSON snapshot of all system components:
// server liveness, Redis reachability, Kafka reachability, and chaos state.
func (h *handlers) adminStatus(w http.ResponseWriter, r *http.Request) {
	type componentStatus struct {
		OK      bool   `json:"ok"`
		Message string `json:"message"`
	}

	status := map[string]any{
		"server": componentStatus{OK: true, Message: "up"},
	}

	// Redis
	if h.Chaos.RedisDown() {
		status["redis"] = componentStatus{OK: false, Message: "chaos: forced down"}
	} else if h.Redis != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 300*time.Millisecond)
		defer cancel()
		if err := h.Redis.Ping(ctx); err != nil {
			status["redis"] = componentStatus{OK: false, Message: err.Error()}
		} else {
			status["redis"] = componentStatus{OK: true, Message: "reachable"}
		}
	} else {
		status["redis"] = componentStatus{OK: false, Message: "not configured"}
	}

	// Kafka
	if h.Chaos.KafkaDown() {
		status["kafka"] = componentStatus{OK: false, Message: "chaos: forced down"}
	} else if h.Kafka != nil {
		kctx, kcancel := context.WithTimeout(r.Context(), 300*time.Millisecond)
		defer kcancel()
		if err := h.Kafka.Ping(kctx); err != nil {
			status["kafka"] = componentStatus{OK: false, Message: err.Error()}
		} else {
			status["kafka"] = componentStatus{OK: true, Message: "reachable"}
		}
	} else {
		status["kafka"] = componentStatus{OK: false, Message: "not configured"}
	}

	status["chaos"] = h.Chaos.Snapshot()

	jsonOK(w, status)
}

func (h *handlers) adminChaosReset(w http.ResponseWriter, r *http.Request) {
	h.Chaos.SetFlakyRate(0.3)
	h.Chaos.SetSlowRange(500, 3000)
	h.Chaos.SetLatencyMultiplier(1.0)
	h.Chaos.SetRedisDown(false)
	h.Chaos.SetKafkaDown(false)
	h.Chaos.SetCBState("closed", 0)
	jsonOK(w, h.Chaos.Snapshot())
}
