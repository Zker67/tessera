package server

import (
	"fmt"
	"testing"
	"time"
)

// 登录限速表定期清理过期条目，不随来源数量一直增长；限速本身不受影响。
func TestLoginLimiterSweepsExpired(t *testing.T) {
	now := time.Date(2027, 1, 15, 2, 0, 0, 0, time.UTC)
	l := newLoginLimiter()
	l.now = func() time.Time { return now }

	for i := range 100 {
		if err := l.hit(fmt.Sprintf("198.51.100.%d", i)); err != nil {
			t.Fatal(err)
		}
	}
	if len(l.attempts) != 100 {
		t.Fatalf("窗口内应保留 100 条，实际 %d", len(l.attempts))
	}

	// 窗口内被限速的来源，过期前仍然被拦
	for range 10 {
		_ = l.hit("203.0.113.9")
	}
	if l.hit("203.0.113.9") == nil {
		t.Fatal("第 11 次应被限速")
	}

	// 过了一个窗口，下一次请求时清掉所有过期条目，只剩这次的来源
	now = now.Add(10*time.Minute + time.Second)
	if err := l.hit("192.0.2.1"); err != nil {
		t.Fatal(err)
	}
	if len(l.attempts) != 1 {
		t.Fatalf("过期条目应被清理，实际还剩 %d 条", len(l.attempts))
	}
	// 过期后被限速的来源重新计数
	if err := l.hit("203.0.113.9"); err != nil {
		t.Fatalf("窗口过后应重新计数: %v", err)
	}
}
