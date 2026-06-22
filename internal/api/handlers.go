package api

import (
	"context"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/romangolovachev/mock-server/internal/infra/redis"
)

type handlers struct {
	Deps
	// in-memory stores (thread-safe, good enough for a mock)
	users  store[User]
	orders store[Order]
	// throttled endpoint concurrent counter
	throttleCount atomic.Int64
}

// ---- probes ----------------------------------------------------------------

func (h *handlers) health(w http.ResponseWriter, r *http.Request) {
	jsonOK(w, map[string]string{"status": "ok"})
}

func (h *handlers) ready(w http.ResponseWriter, r *http.Request) {
	issues := map[string]string{}

	if h.Chaos.RedisDown() {
		issues["redis"] = "chaos: forced down"
	} else if h.Redis != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 200*time.Millisecond)
		defer cancel()
		if err := h.Redis.Ping(ctx); err != nil {
			issues["redis"] = err.Error()
		}
	}

	if h.Chaos.KafkaDown() {
		issues["kafka"] = "chaos: forced down"
	} else if h.Kafka == nil {
		issues["kafka"] = "not configured"
	}

	if len(issues) > 0 {
		w.WriteHeader(http.StatusServiceUnavailable)
		jsonOK(w, map[string]any{"status": "degraded", "issues": issues})
		return
	}
	jsonOK(w, map[string]string{"status": "ready"})
}

// ---- users -----------------------------------------------------------------

type User struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Email     string    `json:"email"`
	CreatedAt time.Time `json:"created_at"`
}

func (h *handlers) listUsers(w http.ResponseWriter, r *http.Request) {
	delay := h.Chaos.Scale(time.Duration(rand.IntN(80)+20) * time.Millisecond)
	sleepCtx(r, delay)
	jsonOK(w, h.users.list())
}

func (h *handlers) createUser(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name  string `json:"name"`
		Email string `json:"email"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		jsonError(w, "invalid body", http.StatusBadRequest)
		return
	}
	if body.Name == "" || body.Email == "" {
		jsonError(w, "name and email are required", http.StatusUnprocessableEntity)
		return
	}
	u := User{
		ID:        newID(),
		Name:      body.Name,
		Email:     body.Email,
		CreatedAt: time.Now(),
	}
	h.users.set(u.ID, u)
	w.WriteHeader(http.StatusCreated)
	jsonOK(w, u)
}

func (h *handlers) getUser(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	u, ok := h.users.get(id)
	if !ok {
		jsonError(w, "user not found", http.StatusNotFound)
		return
	}
	jsonOK(w, u)
}

func (h *handlers) deleteUser(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !h.users.delete(id) {
		jsonError(w, "user not found", http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- orders (circuit breaker + Redis cache) --------------------------------

type Order struct {
	ID        string    `json:"id"`
	UserID    string    `json:"user_id"`
	Item      string    `json:"item"`
	Amount    float64   `json:"amount"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"created_at"`
}

const orderCacheTTL = 5 * time.Minute

func (h *handlers) listOrders(w http.ResponseWriter, r *http.Request) {
	// Circuit breaker check
	cbState := h.Chaos.CBState()
	h.Metrics.SetCBState(cbState)
	switch cbState {
	case "open":
		w.Header().Set("X-Circuit-Breaker", "open")
		jsonError(w, "circuit breaker open, upstream unavailable", http.StatusServiceUnavailable)
		return
	case "half-open":
		w.Header().Set("X-Circuit-Breaker", "half-open")
		// let exactly some requests through; others get 503
		if rand.Float64() < 0.5 {
			jsonError(w, "circuit breaker half-open, probe request rejected", http.StatusServiceUnavailable)
			return
		}
	}

	useRedis := h.Redis != nil && !h.Chaos.RedisDown()
	if useRedis {
		var cached []Order
		err := h.Redis.Get(r.Context(), "orders:list", &cached)
		if err == nil {
			h.Metrics.ObserveRedis("get", "ok")
			w.Header().Set("X-Cache", "HIT")
			jsonOK(w, cached)
			return
		}
		if redis.IsNil(err) {
			h.Metrics.ObserveRedis("get", "miss")
		} else {
			h.Metrics.ObserveRedis("get", "error")
			h.Logger.Warn("redis get failed", "err", err)
		}
	}

	delay := h.Chaos.Scale(time.Duration(rand.IntN(60)+40) * time.Millisecond)
	sleepCtx(r, delay)

	list := h.orders.list()

	if useRedis {
		if err := h.Redis.Set(r.Context(), "orders:list", list, orderCacheTTL); err != nil {
			h.Metrics.ObserveRedis("set", "error")
		} else {
			h.Metrics.ObserveRedis("set", "ok")
		}
	}

	w.Header().Set("X-Cache", "MISS")
	jsonOK(w, list)
}

func (h *handlers) createOrder(w http.ResponseWriter, r *http.Request) {
	var body struct {
		UserID string  `json:"user_id"`
		Item   string  `json:"item"`
		Amount float64 `json:"amount"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		jsonError(w, "invalid body", http.StatusBadRequest)
		return
	}
	if body.UserID == "" || body.Item == "" {
		jsonError(w, "user_id and item are required", http.StatusUnprocessableEntity)
		return
	}

	o := Order{
		ID:        newID(),
		UserID:    body.UserID,
		Item:      body.Item,
		Amount:    body.Amount,
		Status:    "pending",
		CreatedAt: time.Now(),
	}
	h.orders.set(o.ID, o)

	if h.Redis != nil && !h.Chaos.RedisDown() {
		if err := h.Redis.Del(r.Context(), "orders:list"); err != nil {
			h.Metrics.ObserveRedis("del", "error")
		} else {
			h.Metrics.ObserveRedis("del", "ok")
		}
	}

	if h.Kafka != nil && !h.Chaos.KafkaDown() {
		err := h.Kafka.Publish(r.Context(), "orders", o.ID, map[string]any{
			"event":    "order.created",
			"order_id": o.ID,
			"user_id":  o.UserID,
		})
		if err != nil {
			h.Metrics.ObserveKafka("orders", "error")
		} else {
			h.Metrics.ObserveKafka("orders", "ok")
		}
	}

	w.WriteHeader(http.StatusCreated)
	jsonOK(w, o)
}

func (h *handlers) getOrder(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")

	useRedis := h.Redis != nil && !h.Chaos.RedisDown()
	if useRedis {
		var o Order
		err := h.Redis.Get(r.Context(), "order:"+id, &o)
		if err == nil {
			h.Metrics.ObserveRedis("get", "ok")
			w.Header().Set("X-Cache", "HIT")
			jsonOK(w, o)
			return
		}
		if redis.IsNil(err) {
			h.Metrics.ObserveRedis("get", "miss")
		} else {
			h.Metrics.ObserveRedis("get", "error")
			h.Logger.Warn("redis get failed", "err", err)
		}
	}

	o, ok := h.orders.get(id)
	if !ok {
		jsonError(w, "order not found", http.StatusNotFound)
		return
	}

	if useRedis {
		if err := h.Redis.Set(r.Context(), "order:"+id, o, orderCacheTTL); err != nil {
			h.Metrics.ObserveRedis("set", "error")
		} else {
			h.Metrics.ObserveRedis("set", "ok")
		}
	}

	w.Header().Set("X-Cache", "MISS")
	jsonOK(w, o)
}

// ---- events ----------------------------------------------------------------

func (h *handlers) publishEvent(w http.ResponseWriter, r *http.Request) {
	if h.Kafka == nil || h.Chaos.KafkaDown() {
		jsonError(w, "kafka not available", http.StatusServiceUnavailable)
		return
	}

	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		jsonError(w, "invalid body", http.StatusBadRequest)
		return
	}

	topic, _ := body["topic"].(string)
	if topic == "" {
		topic = "events"
	}

	if err := h.Kafka.Publish(r.Context(), topic, newID(), body); err != nil {
		h.Logger.Error("kafka publish failed", "err", err)
		h.Metrics.ObserveKafka(topic, "error")
		// broker unreachable = upstream unavailable, not our fault
		jsonError(w, "kafka unavailable: "+err.Error(), http.StatusServiceUnavailable)
		return
	}
	h.Metrics.ObserveKafka(topic, "ok")

	jsonOK(w, map[string]string{"status": "published", "topic": topic})
}

// ---- chaos endpoints -------------------------------------------------------

func (h *handlers) slow(w http.ResponseWriter, r *http.Request) {
	delay := h.Chaos.SlowDelay()
	select {
	case <-time.After(delay):
		jsonOK(w, map[string]any{
			"message":  "slow response",
			"delay_ms": delay.Milliseconds(),
		})
	case <-r.Context().Done():
	}
}

func (h *handlers) flaky(w http.ResponseWriter, r *http.Request) {
	if h.Chaos.IsFlakyHit() {
		h.Metrics.IncFlakyHit()
		jsonError(w, "random failure (flaky endpoint)", http.StatusInternalServerError)
		return
	}
	jsonOK(w, map[string]string{"status": "ok", "message": "you were lucky"})
}

// throttled allows max 5 concurrent requests; returns 429 beyond that.
func (h *handlers) throttled(w http.ResponseWriter, r *http.Request) {
	count := h.throttleCount.Add(1)
	defer h.throttleCount.Add(-1)

	if count > 5 {
		h.Metrics.IncThrottleReject()
		w.Header().Set("Retry-After", "1")
		jsonError(w, "too many requests", http.StatusTooManyRequests)
		return
	}

	sleepCtx(r, 100*time.Millisecond)
	jsonOK(w, map[string]any{
		"message":     "ok",
		"concurrency": count,
	})
}

// ---- helpers ---------------------------------------------------------------

func jsonOK(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v) //nolint:errcheck
}

func jsonError(w http.ResponseWriter, msg string, code int) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(map[string]string{"error": msg}) //nolint:errcheck
}

func newID() string {
	return fmt.Sprintf("%016x", rand.Uint64())
}

// sleepCtx sleeps for d but aborts early if the request context is cancelled.
func sleepCtx(r *http.Request, d time.Duration) {
	select {
	case <-time.After(d):
	case <-r.Context().Done():
	}
}
