//go:build !windows

package main

import (
	"context"
	"os/exec"
	"testing"
	"time"
)

func TestConfigureKillProcessGroupKillsChildren(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cmd := exec.CommandContext(ctx, "sh", "-c", "sleep 30 & wait")
	configureKillProcessGroup(cmd)
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	time.Sleep(150 * time.Millisecond)
	start := time.Now()
	cancel()
	_ = cmd.Wait()
	elapsed := time.Since(start)
	if elapsed > 3*time.Second {
		t.Fatalf("process group cancel took too long: %v", elapsed)
	}
}
