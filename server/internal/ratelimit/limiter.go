package ratelimit

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

type Limiter struct {
	rdb *redis.Client
}

func New(rdb *redis.Client) *Limiter {
	return &Limiter{rdb: rdb}
}

func (l *Limiter) Allow(ctx context.Context, scope, id string, limit int, window time.Duration) (bool, error) {
	if l.rdb == nil {
		return true, nil
	}
	// Emails and usernames are case-insensitive, so "User@x.com" and
	// "user@x.com" must share one counter.
	key := fmt.Sprintf("rl:%s:%s", scope, strings.ToLower(strings.TrimSpace(id)))
	count, err := l.rdb.Incr(ctx, key).Result()
	if err != nil {
		return false, err
	}
	if count == 1 {
		_ = l.rdb.Expire(ctx, key, window).Err()
	}
	return count <= int64(limit), nil
}
