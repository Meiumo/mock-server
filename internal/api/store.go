package api

import "sync"

// store is a generic thread-safe in-memory key-value store.
type store[V any] struct {
	mu   sync.RWMutex
	data map[string]V
}

func (s *store[V]) get(key string) (V, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	v, ok := s.data[key]
	return v, ok
}

func (s *store[V]) set(key string, val V) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.data == nil {
		s.data = make(map[string]V)
	}
	s.data[key] = val
}

func (s *store[V]) delete(key string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, ok := s.data[key]
	if ok {
		delete(s.data, key)
	}
	return ok
}

func (s *store[V]) list() []V {
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := make([]V, 0, len(s.data))
	for _, v := range s.data {
		result = append(result, v)
	}
	return result
}
