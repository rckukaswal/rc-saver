//go:build windows

package main

import (
	"errors"
	"os/exec"
	"strings"
)

const psPickFolder = `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Choose save folder for RC Saver'; $d.ShowNewFolderButton = $true; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }`

const psPickFile = `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'Choose a video file'; $d.Filter = 'Video files (*.mp4;*.mkv;*.webm;*.mov;*.avi;*.m4v)|*.mp4;*.mkv;*.webm;*.mov;*.avi;*.m4v|All files (*.*)|*.*'; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.FileName }`

func pickFolderNative(title string) (string, error) {
	_ = title // hardcoded static script avoids script injection
	out, err := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-STA", "-WindowStyle", "Hidden", "-Command", psPickFolder).Output()
	if err != nil {
		return "", errors.New("folder selection failed")
	}
	p := strings.TrimSpace(string(out))
	if p == "" {
		return "", errors.New("folder selection cancelled")
	}
	return p, nil
}

func pickFileNative(title string) (string, error) {
	_ = title
	out, err := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-STA", "-WindowStyle", "Hidden", "-Command", psPickFile).Output()
	if err != nil {
		return "", errors.New("file selection failed")
	}
	p := strings.TrimSpace(string(out))
	if p == "" {
		return "", errors.New("file selection cancelled")
	}
	return p, nil
}

func openFolderNative(path string) error {
	return exec.Command("explorer.exe", path).Start()
}

func showFileNative(fullPath string) error {
	return exec.Command("explorer.exe", "/select,"+fullPath).Start()
}

func openFileNative(fullPath string) error {
	return exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", fullPath).Start()
}
