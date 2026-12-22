//go:build !windows

package main

import (
	"os"
	"os/exec"
	"syscall"
	"time"
)

// configureKillProcessGroup places the child (e.g., PyInstaller yt-dlp + ffmpeg) in its own
// process group so Cancel/Pause terminates the entire tree immediately and closes pipes cleanly.
func configureKillProcessGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		if cmd.Process == nil {
			return os.ErrProcessDone
		}
		err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		if err == syscall.ESRCH {
			return os.ErrProcessDone
		}
		return err
	}
	cmd.WaitDelay = 1500 * time.Millisecond
}
