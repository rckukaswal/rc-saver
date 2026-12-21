//go:build linux

package main

import (
	"os"
	"path/filepath"
)

func performUninstall(cfg *ConfigStore, keepSettings bool) error {
	home, err := os.UserHomeDir()
	if err == nil {
		manifests := []string{
			filepath.Join(home, ".config", "google-chrome", "NativeMessagingHosts", HostName+".json"),
			filepath.Join(home, ".config", "chromium", "NativeMessagingHosts", HostName+".json"),
			filepath.Join(home, ".config", "BraveSoftware", "Brave-Browser", "NativeMessagingHosts", HostName+".json"),
			filepath.Join(home, ".config", "microsoft-edge", "NativeMessagingHosts", HostName+".json"),
			filepath.Join(home, ".mozilla", "native-messaging-hosts", HostName+".json"),
			filepath.Join(home, "snap", "firefox", "common", ".mozilla", "native-messaging-hosts", HostName+".json"),
			filepath.Join(home, ".var", "app", "org.mozilla.firefox", ".mozilla", "native-messaging-hosts", HostName+".json"),
		}
		for _, m := range manifests {
			_ = os.Remove(m)
		}
	}
	_ = os.RemoveAll(cfg.toolsDir)
	_ = os.RemoveAll(cfg.bakDir)
	_ = os.RemoveAll(filepath.Join(cfg.baseDir, "helper"))
	_ = os.Remove(filepath.Join(cfg.baseDir, "rc-saver-helper"))
	if !keepSettings {
		_ = os.RemoveAll(cfg.baseDir)
	}
	return nil
}
