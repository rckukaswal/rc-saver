//go:build !windows

package main

import (
	"context"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var (
	reDBusString = regexp.MustCompile(`string "([^"]*)"`)
	reDBusInt64  = regexp.MustCompile(`(?:int64|uint64)\s+(-?\d+)`)
)

// QueryPlayerTime reads read-only playback position from a running MPRIS media player over session D-Bus.
// No network ports, no shell execution, and no control commands are sent.
func QueryPlayerTime(ctx context.Context, matchFile string) map[string]any {
	dbusPath, err := exec.LookPath("dbus-send")
	if err != nil {
		return map[string]any{"supported": false, "found": false, "message": "dbus-send not available"}
	}

	namesOut, err := runDBus(ctx, dbusPath, "--session", "--print-reply",
		"--dest=org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus.ListNames")
	if err != nil {
		return map[string]any{"supported": true, "found": false, "message": "Could not reach session D-Bus"}
	}

	var players []string
	for _, m := range reDBusString.FindAllStringSubmatch(namesOut, -1) {
		if strings.HasPrefix(m[1], "org.mpris.MediaPlayer2.") {
			players = append(players, m[1])
		}
	}
	if len(players) == 0 {
		return map[string]any{"supported": true, "found": false, "message": "No active media player found"}
	}

	matchStem := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(filepath.Base(matchFile)), filepath.Ext(matchFile)))
	bestName := ""
	bestScore := -1
	for _, p := range players {
		lp := strings.ToLower(p)
		score := 1
		switch {
		case strings.Contains(lp, "vlc"), strings.Contains(lp, "mpv"), strings.Contains(lp, "celluloid"),
			strings.Contains(lp, "totem"), strings.Contains(lp, "smplayer"), strings.Contains(lp, "haruna"):
			score = 10
		case strings.Contains(lp, "rhythmbox"), strings.Contains(lp, "clementine"), strings.Contains(lp, "audacious"):
			score = 6
		case strings.Contains(lp, "firefox"), strings.Contains(lp, "chromium"), strings.Contains(lp, "chrome"), strings.Contains(lp, "brave"):
			score = 2
		}
		if matchStem != "" && len(matchStem) >= 3 {
			if metaOut, merr := runDBus(ctx, dbusPath, "--session", "--print-reply",
				"--dest="+p, "/org/mpris/MediaPlayer2",
				"org.freedesktop.DBus.Properties.Get",
				"string:org.mpris.MediaPlayer2.Player", "string:Metadata"); merr == nil {
				if strings.Contains(strings.ToLower(metaOut), matchStem) {
					score += 50
				}
			}
		}
		if score > bestScore {
			bestScore = score
			bestName = p
		}
	}
	if bestName == "" {
		return map[string]any{"supported": true, "found": false, "message": "No active media player found"}
	}

	posOut, err := runDBus(ctx, dbusPath, "--session", "--print-reply",
		"--dest="+bestName, "/org/mpris/MediaPlayer2",
		"org.freedesktop.DBus.Properties.Get",
		"string:org.mpris.MediaPlayer2.Player", "string:Position")
	if err != nil {
		return map[string]any{"supported": true, "found": false, "message": "Player did not report playback position"}
	}
	posUS, ok := parseDBusInt64(posOut)
	if !ok || posUS < 0 {
		return map[string]any{"supported": true, "found": false, "message": "Invalid position reported by player"}
	}

	durSec := 0.0
	if metaOut, merr := runDBus(ctx, dbusPath, "--session", "--print-reply",
		"--dest="+bestName, "/org/mpris/MediaPlayer2",
		"org.freedesktop.DBus.Properties.Get",
		"string:org.mpris.MediaPlayer2.Player", "string:Metadata"); merr == nil {
		if lUS, lok := parseDBusMetadataLength(metaOut); lok && lUS > 0 {
			durSec = float64(lUS) / 1e6
		}
	}

	label := strings.TrimPrefix(bestName, "org.mpris.MediaPlayer2.")
	if idx := strings.Index(label, ".instance"); idx > 0 {
		label = label[:idx]
	}
	return map[string]any{
		"supported": true,
		"found":     true,
		"player":    label,
		"position":  float64(posUS) / 1e6,
		"duration":  durSec,
	}
}

func runDBus(parent context.Context, dbusPath string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(parent, 1500*time.Millisecond)
	defer cancel()
	out, err := exec.CommandContext(ctx, dbusPath, args...).Output()
	return string(out), err
}

func parseDBusInt64(s string) (int64, bool) {
	m := reDBusInt64.FindStringSubmatch(s)
	if len(m) != 2 {
		return 0, false
	}
	v, err := strconv.ParseInt(m[1], 10, 64)
	if err != nil {
		return 0, false
	}
	return v, true
}

func parseDBusMetadataLength(s string) (int64, bool) {
	idx := strings.Index(s, `"mpris:length"`)
	if idx < 0 {
		return 0, false
	}
	return parseDBusInt64(s[idx:])
}
