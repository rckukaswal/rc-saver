package main

import (
	"crypto/subtle"
	"errors"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var (
	idPattern     = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,32}$`)
	urlLogPattern = regexp.MustCompile(`https?://[^\s"'<>]+`)
	itemRangeRe   = regexp.MustCompile(`^[0-9]+(-[0-9]+)?(,[0-9]+(-[0-9]+)?)*$`)
)

// AllowedCommands is the strict command whitelist. Anything outside this map is rejected.
var AllowedCommands = map[string]bool{
	"ping":           true,
	"info":           true,
	"preview_stream": true,
	"download":       true,
	"cancel":        true,
	"list_jobs":     true,
	"choose_folder": true,
	"choose_file":   true,
	"list_folders":  true,
	"open_folder":    true,
	"show_file":      true,
	"open_file":      true,
	"rename_file":    true,
	"delete_file":    true,
	"convert_file":   true,
	"check_files":    true,
	"player_time":    true,
	"tools_status":   true,
	"setup_tools":   true,
	"repair_tools":  true,
	"update_ytdlp":  true,
	"update_tools":  true,
	"rollback_tool": true,
	"get_settings":  true,
	"set_settings":  true,
	"uninstall":     true,
}

var allowedFormats = map[string]string{
	"mp4":  "video",
	"mkv":  "video",
	"webm": "video",
	"mov":  "video",
	"avi":  "video",
	"wmv":  "video",
	"flv":  "video",
	"3gp":  "video",
	"mp3":  "audio",
	"m4a":  "audio",
	"aac":  "audio",
	"ogg":  "audio",
	"opus": "audio",
	"wma":  "audio",
	"wav":  "audio",
	"flac": "audio",
	"aiff": "audio",
}

var allowedVideoQualities = map[string]int{
	"best":     0,
	"original": 0,
	"4320p":    4320,
	"2160p":    2160,
	"1440p":    1440,
	"1080p":    1080,
	"720p":     720,
	"480p":     480,
	"360p":     360,
}

var allowedAudioQualities = map[string]string{
	"best":     "0",
	"original": "0",
	"lossless": "0",
	"320":      "320K",
	"256":      "256K",
	"192":      "192K",
	"128":      "128K",
	"96":       "96K",
	"64":       "64K",
}

type TrimSpec struct {
	Start    float64 `json:"start"`
	End      float64 `json:"end"`
	Accurate bool    `json:"accurate,omitempty"`
}

type CookieEntry struct {
	Domain         string `json:"domain"`
	IncludeSub     bool   `json:"include_sub"`
	Path           string `json:"path"`
	Secure         bool   `json:"secure"`
	ExpirationDate int64  `json:"expiration"`
	Name           string `json:"name"`
	Value          string `json:"value"`
}

// ValidateOrigin enforces that only the exact fixed RC Saver Chrome or Firefox extension can launch the helper.
//   - Chrome/Edge/Brave pass argv[1] = "chrome-extension://<AllowedExtensionID>/"
//   - Firefox passes argv[1] = "<path>/com.rcsaver.helper.json", argv[2] = "<AllowedFirefoxExtensionID>"
func ValidateOrigin(args []string) error {
	if len(args) < 2 {
		return errors.New("missing browser extension origin")
	}
	if subtle.ConstantTimeCompare([]byte(args[1]), []byte(AllowedOrigin)) == 1 {
		return nil
	}
	if len(args) >= 3 {
		manifestBase := strings.ToLower(filepath.Base(strings.ReplaceAll(args[1], `\`, "/")))
		if manifestBase == strings.ToLower(HostName+".json") &&
			subtle.ConstantTimeCompare([]byte(args[2]), []byte(AllowedFirefoxExtensionID)) == 1 {
			return nil
		}
	}
	return fmt.Errorf("unauthorized extension origin")
}

func IsAllowedCommand(cmd string) bool {
	return AllowedCommands[cmd]
}

func ValidateID(id string) error {
	if !idPattern.MatchString(id) {
		return errors.New("invalid identifier format")
	}
	return nil
}

func ValidateURL(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", errors.New("URL is required")
	}
	if strings.HasPrefix(s, "-") {
		return "", errors.New("URL must not start with '-'")
	}
	if strings.ContainsAny(s, "\r\n\x00") || len(s) > 4096 {
		return "", errors.New("URL contains invalid characters or exceeds maximum length")
	}
	u, err := url.Parse(s)
	if err != nil {
		return "", errors.New("URL could not be parsed")
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", errors.New("only http and https URLs are allowed")
	}
	if u.Host == "" {
		return "", errors.New("URL must include a valid host")
	}
	return u.String(), nil
}

func ValidateFormat(format string) (kind string, ext string, err error) {
	ext = strings.ToLower(strings.TrimSpace(format))
	kind, ok := allowedFormats[ext]
	if !ok {
		return "", "", fmt.Errorf("unsupported format: %s", format)
	}
	return kind, ext, nil
}

func ValidateQuality(kind, quality string) error {
	q := strings.ToLower(strings.TrimSpace(quality))
	if q == "" {
		return nil // treated as "best"
	}
	if kind == "video" {
		if _, ok := allowedVideoQualities[q]; !ok {
			return fmt.Errorf("unsupported video quality: %s", quality)
		}
		return nil
	}
	if kind == "audio" {
		if _, ok := allowedAudioQualities[q]; !ok {
			return fmt.Errorf("unsupported audio quality: %s", quality)
		}
		return nil
	}
	return errors.New("invalid media kind")
}

func ValidateTrim(t *TrimSpec) error {
	if t == nil {
		return nil
	}
	if math.IsNaN(t.Start) || math.IsInf(t.Start, 0) || math.IsNaN(t.End) || math.IsInf(t.End, 0) {
		return errors.New("trim times must be finite numbers")
	}
	if t.Start < 0 {
		return errors.New("trim start time must be >= 0")
	}
	if t.End <= t.Start {
		return errors.New("trim end time must be greater than start time")
	}
	return nil
}

func ValidatePlaylistItems(items string) error {
	if items == "" {
		return nil
	}
	if len(items) > 128 || !itemRangeRe.MatchString(items) {
		return errors.New("invalid playlist items range")
	}
	return nil
}

func ValidateToolName(name string) error {
	switch name {
	case "yt-dlp", "ffmpeg", "deno":
		return nil
	default:
		return fmt.Errorf("unknown tool: %s", name)
	}
}

func hasControlChars(s string) bool {
	return strings.ContainsAny(s, "\r\n\t\x00")
}

// WriteTempCookies writes a restricted (0600) Netscape cookie file and returns a cleanup callback.
func WriteTempCookies(cookies []CookieEntry) (string, func(), error) {
	noop := func() {}
	if len(cookies) == 0 {
		return "", noop, nil
	}
	if len(cookies) > 2000 {
		return "", noop, errors.New("too many cookies provided")
	}

	var b strings.Builder
	b.WriteString("# Netscape HTTP Cookie File\n")
	for _, ck := range cookies {
		if hasControlChars(ck.Domain) || hasControlChars(ck.Path) || hasControlChars(ck.Name) || hasControlChars(ck.Value) {
			return "", noop, errors.New("cookie contains invalid control characters")
		}
		if ck.Domain == "" || ck.Name == "" {
			continue
		}
		domain := ck.Domain
		sub := "FALSE"
		if ck.IncludeSub || strings.HasPrefix(domain, ".") {
			sub = "TRUE"
			if !strings.HasPrefix(domain, ".") {
				domain = "." + domain
			}
		}
		sec := "FALSE"
		if ck.Secure {
			sec = "TRUE"
		}
		path := ck.Path
		if path == "" {
			path = "/"
		}
		exp := ck.ExpirationDate
		if exp < 0 {
			exp = 0
		}
		b.WriteString(fmt.Sprintf("%s\t%s\t%s\t%s\t%d\t%s\t%s\n",
			domain, sub, path, sec, exp, ck.Name, ck.Value))
	}

	tmp, err := os.CreateTemp("", "rcsaver-ck-*.txt")
	if err != nil {
		return "", noop, err
	}
	name := tmp.Name()
	if err := os.Chmod(name, 0o600); err != nil {
		_ = tmp.Close()
		_ = os.Remove(name)
		return "", noop, err
	}
	if _, err := tmp.WriteString(b.String()); err != nil {
		_ = tmp.Close()
		_ = os.Remove(name)
		return "", noop, err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(name)
		return "", noop, err
	}
	return name, func() { _ = os.Remove(name) }, nil
}

func MaskURLs(s string) string {
	return urlLogPattern.ReplaceAllString(s, "[redacted-url]")
}

// ResolveSafeChild validates that name is a single filename strictly inside folderPath (no traversal or symlink escape).
func ResolveSafeChild(folderPath, fileName string, requireExists bool) (string, error) {
	name := strings.TrimSpace(fileName)
	if name == "" || name == "." || name == ".." {
		return "", errors.New("invalid filename")
	}
	if strings.ContainsAny(name, "/\\\x00\r\n") || len(name) > 240 {
		return "", errors.New("filename contains forbidden path characters")
	}
	if filepath.Base(name) != name {
		return "", errors.New("filename must not include directories")
	}
	absFolder, err := filepath.Abs(folderPath)
	if err != nil {
		return "", err
	}
	if realFolder, err := filepath.EvalSymlinks(absFolder); err == nil {
		absFolder = realFolder
	}
	candidate := filepath.Join(absFolder, name)
	sep := string(filepath.Separator)
	if !strings.HasPrefix(candidate, absFolder+sep) {
		return "", errors.New("filename escapes allowed folder")
	}
	if requireExists {
		info, err := os.Lstat(candidate)
		if err != nil {
			return "", errors.New("file not found")
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return "", errors.New("symlinks are not allowed")
		}
		if info.IsDir() {
			return "", errors.New("path is a directory")
		}
	}
	return candidate, nil
}
