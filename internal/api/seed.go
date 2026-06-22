package api

import (
	"fmt"
	"time"
)

// Seed pre-populates stores with realistic-looking fake data so there is
// something to query on a fresh start without calling POST endpoints first.
func (h *handlers) seed() {
	names := []string{"Alice Johnson", "Bob Smith", "Carol White", "David Lee", "Eve Martinez"}
	domains := []string{"example.com", "corp.io", "acme.org"}

	userIDs := make([]string, len(names))
	for i, name := range names {
		id := fmt.Sprintf("user-%04d", i+1)
		userIDs[i] = id
		h.users.set(id, User{
			ID:        id,
			Name:      name,
			Email:     fmt.Sprintf("%s@%s", name[:3], domains[i%len(domains)]),
			CreatedAt: time.Now().Add(-time.Duration(i+1) * 24 * time.Hour),
		})
	}

	items := []string{"Widget A", "Gadget B", "Doohickey C", "Thingamajig D", "Whatsit E"}
	statuses := []string{"pending", "processing", "shipped", "delivered", "cancelled"}
	for i := 0; i < 10; i++ {
		id := fmt.Sprintf("order-%04d", i+1)
		h.orders.set(id, Order{
			ID:        id,
			UserID:    userIDs[i%len(userIDs)],
			Item:      items[i%len(items)],
			Amount:    float64((i+1)*13) + 0.99,
			Status:    statuses[i%len(statuses)],
			CreatedAt: time.Now().Add(-time.Duration(i) * 3 * time.Hour),
		})
	}
}
