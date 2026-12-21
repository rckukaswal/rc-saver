//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
)

func performUninstall(cfg *ConfigStore, keepSettings bool) error {
	// Remove Chrome Native Messaging host & Apps/Uninstall registry keys for current user.
	regKeys := []string{
		`HKCU\Software\Google\Chrome\NativeMessagingHosts\` + HostName,
		`HKCU\Software\Microsoft\Edge\NativeMessagingHosts\` + HostName,
		`HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\` + HostName,
		`HKCU\Software\Mozilla\NativeMessagingHosts\` + HostName,
		`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\RC-Saver-Helper`,
	}
	for _, k := range regKeys {
		_ = exec.Command("reg.exe", "delete", k, "/f").Run()
	}

	_ = os.RemoveAll(cfg.toolsDir)
	_ = os.RemoveAll(cfg.bakDir)

	target := filepath.Join(cfg.baseDir, "helper")
	if !keepSettings {
		target = cfg.baseDir
	}
	// Schedule delayed folder removal after this process exits (running .exe cannot unlink itself on Windows).
	script := `ping -n 2 127.0.0.1 >nul & rmdir /s /q "` + target + `"`
	_ = exec.Command("cmd.exe", "/c", script).Start()
	return nil
}
