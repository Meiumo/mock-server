// Package chaos holds runtime-configurable failure injection state.
// All fields are safe for concurrent access.
// The /admin endpoints mutate this state; handlers read it.
package chaos

import (
	"math/rand/v2"
	"sync"
	"sync/atomic"
	"time"
)

// State is the global chaos configuration, mutable at runtime via /admin.
type State struct {
	mu sync.RWMutex

	// FlakyRate: probability [0,1] that /api/v1/flaky returns 500.
	flakyRate atomic.Uint32 // stored as uint32(rate * 1e6)

	// SlowMinMs / SlowMaxMs: range for /api/v1/slow delay.
	slowMinMs atomic.Int64
	slowMaxMs atomic.Int64

	// RedisDown: when true, handlers skip Redis as if it were unreachable.
	redisDown atomic.Bool

	// KafkaDown: when true, /api/v1/events returns 503.
	kafkaDown atomic.Bool

	// LatencyMultiplier: multiplies all artificial latencies globally.
	// 1.0 = normal, 2.0 = double, 0.0 = no artificial latency.
	latencyMul atomic.Uint32 // stored as uint32(mul * 1e4)

	// CircuitBreaker: simulates open/half-open/closed on /api/v1/orders.
	cbMu    sync.RWMutex
	cbState string // "closed" | "open" | "half-open"
	cbUntil time.Time
}

func New() *State {
	s := &State{}
	s.SetFlakyRate(0.3)
	s.SetSlowRange(500, 3000)
	s.SetLatencyMultiplier(1.0)
	s.cbState = "closed"
	return s
}

// ---- flaky -----------------------------------------------------------------

func (s *State) SetFlakyRate(r float64) {
	if r < 0 {
		r = 0
	}
	if r > 1 {
		r = 1
	}
	s.flakyRate.Store(uint32(r * 1e6))
}

func (s *State) FlakyRate() float64 {
	return float64(s.flakyRate.Load()) / 1e6
}

func (s *State) IsFlakyHit() bool {
	return rand.Float64() < s.FlakyRate()
}

// ---- slow ------------------------------------------------------------------

func (s *State) SetSlowRange(minMs, maxMs int64) {
	s.slowMinMs.Store(minMs)
	s.slowMaxMs.Store(maxMs)
}

func (s *State) SlowDelay() time.Duration {
	lo := s.slowMinMs.Load()
	hi := s.slowMaxMs.Load()
	if hi <= lo {
		return time.Duration(lo) * time.Millisecond
	}
	ms := lo + rand.Int64N(hi-lo)
	return time.Duration(ms) * time.Millisecond
}

// ---- latency multiplier ----------------------------------------------------

func (s *State) SetLatencyMultiplier(m float64) {
	if m < 0 {
		m = 0
	}
	s.latencyMul.Store(uint32(m * 1e4))
}

func (s *State) LatencyMultiplier() float64 {
	return float64(s.latencyMul.Load()) / 1e4
}

// Scale applies the global multiplier to a duration.
func (s *State) Scale(d time.Duration) time.Duration {
	m := s.LatencyMultiplier()
	return time.Duration(float64(d) * m)
}

// ---- dependency flags ------------------------------------------------------

func (s *State) SetRedisDown(v bool) { s.redisDown.Store(v) }
func (s *State) RedisDown() bool     { return s.redisDown.Load() }

func (s *State) SetKafkaDown(v bool) { s.kafkaDown.Store(v) }
func (s *State) KafkaDown() bool     { return s.kafkaDown.Load() }

// ---- circuit breaker -------------------------------------------------------

// CBState returns current circuit breaker state for /api/v1/orders.
func (s *State) CBState() string {
	s.cbMu.Lock()
	defer s.cbMu.Unlock()
	if s.cbState == "open" && time.Now().After(s.cbUntil) {
		s.cbState = "half-open"
	}
	return s.cbState
}

func (s *State) SetCBState(state string, openDuration time.Duration) {
	s.cbMu.Lock()
	defer s.cbMu.Unlock()
	s.cbState = state
	if state == "open" {
		s.cbUntil = time.Now().Add(openDuration)
	}
}

// Snapshot returns a JSON-friendly map of the current chaos config.
func (s *State) Snapshot() map[string]any {
	return map[string]any{
		"flaky_rate":          s.FlakyRate(),
		"slow_min_ms":         s.slowMinMs.Load(),
		"slow_max_ms":         s.slowMaxMs.Load(),
		"latency_multiplier":  s.LatencyMultiplier(),
		"redis_down":          s.RedisDown(),
		"kafka_down":          s.KafkaDown(),
		"circuit_breaker":     s.CBState(),
	}
}
