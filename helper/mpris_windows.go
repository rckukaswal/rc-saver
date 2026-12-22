//go:build windows

package main

import "context"

// QueryPlayerTime is Linux MPRIS-only (zero-port session D-Bus). Windows returns supported=false cleanly.
func QueryPlayerTime(_ context.Context, _ string) map[string]any {
	return map[string]any{
		"supported": false,
		"found":     false,
		"message":   "OS player time sync is currently supported on Linux (MPRIS) only",
	}
}
