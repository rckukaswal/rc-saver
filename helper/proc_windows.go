//go:build windows

package main

import (
	"os"
	"os/exec"
	"strconv"
	"time"
)

// configureKillProcessGroup terminates the full Windows process tree (yt-dlp + ffmpeg) on Cancel/Pause.
func configureKillProcessGroup(cmd *exec.Cmd) {
	cmd.Cancel = func() error {
		if cmd.Process == nil {
			return os.ErrProcessDone
		}
		_ = exec.Command("taskkill", "/F", "/T", "/PID", strconv.Itoa(cmd.Process.Pid)).Run()
		return cmd.Process.Kill()
	}
	cmd.WaitDelay = 1500 * time.Millisecond
}
