//go:build linux

package main

import (
	"errors"
	"os/exec"
	"strings"
)

func pickFolderNative(title string) (string, error) {
	if p, err := exec.LookPath("zenity"); err == nil {
		out, err := exec.Command(p, "--file-selection", "--directory", "--title="+title).Output()
		if err != nil {
			return "", errors.New("folder selection cancelled")
		}
		return strings.TrimSpace(string(out)), nil
	}
	if p, err := exec.LookPath("kdialog"); err == nil {
		out, err := exec.Command(p, "--getexistingdirectory", ".", "--title", title).Output()
		if err != nil {
			return "", errors.New("folder selection cancelled")
		}
		return strings.TrimSpace(string(out)), nil
	}
	return "", errors.New("no native folder picker found (install zenity or kdialog)")
}

func pickFileNative(title string) (string, error) {
	if p, err := exec.LookPath("zenity"); err == nil {
		out, err := exec.Command(p,
			"--file-selection",
			"--title="+title,
			"--file-filter=Video files | *.mp4 *.mkv *.webm *.mov *.avi *.m4v *.flv",
			"--file-filter=All files | *",
		).Output()
		if err != nil {
			return "", errors.New("file selection cancelled")
		}
		return strings.TrimSpace(string(out)), nil
	}
	if p, err := exec.LookPath("kdialog"); err == nil {
		out, err := exec.Command(p, "--getopenfilename", ".", "*.mp4 *.mkv *.webm *.mov *.avi *.m4v |Video files", "--title", title).Output()
		if err != nil {
			return "", errors.New("file selection cancelled")
		}
		return strings.TrimSpace(string(out)), nil
	}
	return "", errors.New("no native file picker found (install zenity or kdialog)")
}

func openFolderNative(path string) error {
	return exec.Command("xdg-open", path).Start()
}
