package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestValidateOrigin(t *testing.T) {
	if err := ValidateOrigin([]string{"rc-saver-helper"}); err == nil {
		t.Fatal("expected error for missing origin")
	}
	if err := ValidateOrigin([]string{"rc-saver-helper", "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/"}); err == nil {
		t.Fatal("expected error for wrong extension ID")
	}
	if err := ValidateOrigin([]string{"rc-saver-helper", "chrome-extension://" + AllowedExtensionID}); err == nil {
		t.Fatal("expected error when trailing slash is missing")
	}
	if err := ValidateOrigin([]string{"rc-saver-helper", "https://evil.example/"}); err == nil {
		t.Fatal("expected error for non-extension origin")
	}
	if err := ValidateOrigin([]string{"rc-saver-helper", AllowedOrigin}); err != nil {
		t.Fatalf("expected valid origin to pass, got: %v", err)
	}
	// Windows Chrome may append --parent-window=... as argv[2]
	if err := ValidateOrigin([]string{"rc-saver-helper", AllowedOrigin, "--parent-window=1234"}); err != nil {
		t.Fatalf("expected valid origin with parent-window arg to pass, got: %v", err)
	}
	// Firefox passes [manifestPath, extensionID]
	if err := ValidateOrigin([]string{"rc-saver-helper", "/home/user/.mozilla/native-messaging-hosts/com.rcsaver.helper.json", AllowedFirefoxExtensionID}); err != nil {
		t.Fatalf("expected valid Firefox origin (Linux) to pass, got: %v", err)
	}
	if err := ValidateOrigin([]string{"rc-saver-helper.exe", `C:\Users\me\AppData\Local\RC-Saver\helper\firefox\com.rcsaver.helper.json`, AllowedFirefoxExtensionID}); err != nil {
		t.Fatalf("expected valid Firefox origin (Windows) to pass, got: %v", err)
	}
	if err := ValidateOrigin([]string{"rc-saver-helper", "/home/user/.mozilla/native-messaging-hosts/com.rcsaver.helper.json", "evil@other.addon"}); err == nil {
		t.Fatal("expected foreign Firefox addon ID rejected")
	}
	if err := ValidateOrigin([]string{"rc-saver-helper", "/tmp/other-manifest.json", AllowedFirefoxExtensionID}); err == nil {
		t.Fatal("expected unexpected manifest filename rejected for Firefox")
	}
	if err := ValidateOrigin([]string{"rc-saver-helper", "/home/user/.mozilla/native-messaging-hosts/com.rcsaver.helper.json"}); err == nil {
		t.Fatal("expected Firefox call missing extension ID rejected")
	}
}

func TestCommandWhitelist(t *testing.T) {
	if IsAllowedCommand("exec") || IsAllowedCommand("shell") || IsAllowedCommand("rm") || IsAllowedCommand("") {
		t.Fatal("unexpected dangerous command allowed")
	}
	for _, cmd := range []string{"ping", "info", "preview_stream", "download", "cancel", "list_jobs", "choose_folder", "choose_file", "open_folder", "show_file", "open_file", "rename_file", "delete_file", "convert_file", "check_files", "player_time", "tools_status", "setup_tools", "repair_tools", "update_ytdlp", "update_tools", "rollback_tool", "get_settings", "set_settings", "uninstall"} {
		if !IsAllowedCommand(cmd) {
			t.Fatalf("expected command %q to be allowed", cmd)
		}
	}
}

func TestValidateURL(t *testing.T) {
	bad := []string{
		"",
		"--exec=calc",
		"-f best",
		"file:///etc/passwd",
		"javascript:alert(1)",
		"ftp://example.com/video.mp4",
		"https://example.com/v\n--exec=calc",
		"https://",
	}
	for _, u := range bad {
		if _, err := ValidateURL(u); err == nil {
			t.Fatalf("expected bad URL %q to be rejected", u)
		}
	}
	good := []string{
		"https://www.youtube.com/watch?v=dQw4w9WgXcQ",
		"http://example.com/clip.mp4?token=abc",
	}
	for _, u := range good {
		if _, err := ValidateURL(u); err != nil {
			t.Fatalf("expected valid URL %q to pass, got: %v", u, err)
		}
	}
}

func TestValidateFormatQualityTrimID(t *testing.T) {
	kind, ext, err := ValidateFormat("MP4")
	if err != nil || kind != "video" || ext != "mp4" {
		t.Fatalf("unexpected mp4 validation: %v %v %v", kind, ext, err)
	}
	if _, _, err := ValidateFormat("exe"); err == nil {
		t.Fatal("expected exe format rejected")
	}
	if err := ValidateQuality("video", "1080p"); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if err := ValidateQuality("video", "320"); err == nil {
		t.Fatal("audio bitrate should be rejected for video")
	}
	if err := ValidateQuality("audio", "320"); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if err := ValidateTrim(&TrimSpec{Start: 10, End: 5}); err == nil {
		t.Fatal("expected end < start rejected")
	}
	if err := ValidateTrim(&TrimSpec{Start: 10, End: 10}); err == nil {
		t.Fatal("expected end == start rejected")
	}
	if err := ValidateTrim(&TrimSpec{Start: -1, End: 5}); err == nil {
		t.Fatal("expected negative start rejected")
	}
	if err := ValidateTrim(&TrimSpec{Start: math.NaN(), End: 5}); err == nil {
		t.Fatal("expected NaN start rejected")
	}
	if err := ValidateTrim(&TrimSpec{Start: 0, End: 12.5}); err != nil {
		t.Fatalf("expected valid trim to pass: %v", err)
	}
	for _, badID := range []string{"", "../etc", "a/b", `a\b`, "a b", strings.Repeat("x", 40)} {
		if err := ValidateID(badID); err == nil {
			t.Fatalf("expected bad ID %q rejected", badID)
		}
	}
}

func TestFrameOversizeAndRoundTrip(t *testing.T) {
	var buf bytes.Buffer
	fw := NewFrameWriter(&buf)
	if err := fw.ReplyOK("1", map[string]string{"hello": "world"}); err != nil {
		t.Fatalf("write frame failed: %v", err)
	}
	raw, err := ReadFrame(&buf)
	if err != nil {
		t.Fatalf("read frame failed: %v", err)
	}
	var resp Response
	if err := json.Unmarshal(raw, &resp); err != nil || !resp.OK || resp.ID != "1" {
		t.Fatalf("unexpected response: %s (%v)", string(raw), err)
	}

	var big bytes.Buffer
	var lenBuf [4]byte
	binary.LittleEndian.PutUint32(lenBuf[:], MaxIncomingBytes+1)
	big.Write(lenBuf[:])
	if _, err := ReadFrame(&big); !errors.Is(err, ErrFrameTooLarge) {
		t.Fatalf("expected ErrFrameTooLarge, got: %v", err)
	}
}

func TestServerRejectsUnknownCommandAndTraversal(t *testing.T) {
	dir := t.TempDir()
	cfg, err := NewConfigStoreAt(dir)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	srv := NewServer(cfg, NewToolManager(cfg), NewJobManager(), NewFrameWriter(&out))

	srv.Dispatch(context.Background(), Request{ID: "t1", Cmd: "shell_exec"})
	raw, _ := ReadFrame(&out)
	var resp Response
	_ = json.Unmarshal(raw, &resp)
	if resp.OK || resp.Error == nil || resp.Error.Code != ErrUnknownCommand {
		t.Fatalf("expected UNKNOWN_COMMAND, got %s", string(raw))
	}

	out.Reset()
	srv.Dispatch(context.Background(), Request{
		ID:   "t2",
		Cmd:  "download",
		Args: json.RawMessage(`{"url":"https://example.com/v.mp4","format":"mp4","quality":"1080p","folder_id":"../../tmp"}`),
	})
	raw, _ = ReadFrame(&out)
	resp = Response{}
	_ = json.Unmarshal(raw, &resp)
	if resp.OK || resp.Error == nil || resp.Error.Code != ErrFolderDenied {
		t.Fatalf("expected FOLDER_DENIED, got %s", string(raw))
	}

	out.Reset()
	srv.Dispatch(context.Background(), Request{
		ID:   "t3",
		Cmd:  "download",
		Args: json.RawMessage(`{"url":"--exec=calc","format":"mp4","quality":"1080p","folder_id":"downloads"}`),
	})
	raw, _ = ReadFrame(&out)
	resp = Response{}
	_ = json.Unmarshal(raw, &resp)
	if resp.OK || resp.Error == nil || resp.Error.Code != ErrBadArgs {
		t.Fatalf("expected BAD_ARGS for --exec URL, got %s", string(raw))
	}
}

func TestCookiesAndURLMasking(t *testing.T) {
	_, _, err := WriteTempCookies([]CookieEntry{{Domain: "example.com\nEVIL", Name: "a", Value: "b"}})
	if err == nil {
		t.Fatal("expected CRLF cookie injection rejected")
	}
	path, cleanup, err := WriteTempCookies([]CookieEntry{{Domain: ".example.com", Path: "/", Secure: true, Name: "sid", Value: "123"}})
	if err != nil {
		t.Fatalf("expected valid cookies to write: %v", err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("cookie file missing: %v", err)
	}
	cleanup()
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("cookie file was not cleaned up: %v", err)
	}
	masked := MaskURLs("failed for https://example.com/secret?token=abc ok")
	if strings.Contains(masked, "secret") || !strings.Contains(masked, "[redacted-url]") {
		t.Fatalf("URL not properly masked: %s", masked)
	}
}

func TestChecksumParser(t *testing.T) {
	sample := "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  yt-dlp_linux\n"
	h, err := parseChecksumForAsset(sample, "yt-dlp_linux")
	if err != nil || !strings.HasPrefix(h, "012345") {
		t.Fatalf("unexpected checksum parse result: %q %v", h, err)
	}
	if _, err := parseChecksumForAsset(sample, "missing"); err == nil {
		t.Fatal("expected error for missing asset")
	}
	// Verify path traversal check on ConfigStore
	cfg, err := NewConfigStoreAt(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := cfg.ResolveFile(filepath.Join("..", "etc", "passwd")); ok {
		t.Fatal("expected traversal file_id denied")
	}
}

func TestBuildYTDLPArgsSafety(t *testing.T) {
	args := buildYTDLPArgs(DownloadArgs{
		URL:       "https://example.com/watch?v=1",
		Format:    "mp4",
		Quality:   "1080p",
		FolderID:  "downloads",
		Subtitles: true,
		Thumbnail: true,
		Trim:      &TrimSpec{Start: 5, End: 15, Accurate: true},
	}, "video", "mp4", "/tmp/out", "/tmp/bin", "/tmp/bin/deno", "", "https://example.com/watch?v=1")

	joined := strings.Join(args, " ")
	if !strings.Contains(joined, "--ignore-config") {
		t.Fatal("missing --ignore-config")
	}
	if !strings.Contains(joined, "--no-quiet") || !strings.Contains(joined, "--progress") {
		t.Fatal("missing --no-quiet or --progress (required so --print does not mute progress)")
	}
	if !strings.Contains(joined, "[clip 00m05s-00m15s]") {
		t.Fatalf("expected smart clip filename tag, got: %s", joined)
	}
	if strings.Contains(joined, "--exec") {
		t.Fatal("--exec must never be present")
	}
	if args[len(args)-2] != "--" {
		t.Fatalf("expected '--' separator immediately before URL, got: %v", args[len(args)-2:])
	}
}

func TestFFmpegAndYTDLPProgressParsers(t *testing.T) {
	secs, ok := parseFFmpegSeconds("frame=  420 fps= 60 q=-1.0 size=    4096KiB time=00:01:23.45 bitrate= 402.1kbits/s speed=4.20x")
	if !ok || secs < 83.4 || secs > 83.5 {
		t.Fatalf("unexpected ffmpeg time parse: ok=%v secs=%v", ok, secs)
	}
	if _, ok := parseFFmpegSeconds("no timestamp here"); ok {
		t.Fatal("expected false for non-progress line")
	}
	if m := reYTPct.FindStringSubmatch("[download]  47.8% of ~  25.32MiB at    3.45MiB/s ETA 00:04"); len(m) != 2 || m[1] != "47.8" {
		t.Fatalf("unexpected yt-dlp percent match: %v", m)
	}
	if hb := humanBytes(15 * 1000 * 1000); hb != "15.0 MB" {
		t.Fatalf("unexpected humanBytes: %q", hb)
	}
	if hs := humanSpeedMbps(2.4 * 1000 * 1000); hs != "19.2 Mbps" {
		t.Fatalf("unexpected humanSpeedMbps: %q", hs)
	}
}

func TestExpandedFormatsAndResolveSafeChild(t *testing.T) {
	for _, f := range []string{"mp4", "webm", "mkv", "mov", "avi", "wmv", "flv", "3gp"} {
		if kind, _, err := ValidateFormat(f); err != nil || kind != "video" {
			t.Fatalf("expected video format %q allowed: %s %v", f, kind, err)
		}
	}
	for _, f := range []string{"mp3", "m4a", "aac", "ogg", "opus", "wma", "wav", "flac", "aiff"} {
		if kind, _, err := ValidateFormat(f); err != nil || kind != "audio" {
			t.Fatalf("expected audio format %q allowed: %s %v", f, kind, err)
		}
	}
	for _, q := range []string{"best", "lossless", "320", "256", "192", "128", "96", "64"} {
		if err := ValidateQuality("audio", q); err != nil {
			t.Fatalf("expected audio quality %q allowed: %v", q, err)
		}
	}

	dir := t.TempDir()
	validFile := filepath.Join(dir, "sample.mp4")
	if err := os.WriteFile(validFile, []byte("ok"), 0600); err != nil {
		t.Fatal(err)
	}
	outside := filepath.Join(t.TempDir(), "secret.txt")
	if err := os.WriteFile(outside, []byte("no"), 0600); err != nil {
		t.Fatal(err)
	}
	linkPath := filepath.Join(dir, "escape.mp4")
	_ = os.Symlink(outside, linkPath)
	subDir := filepath.Join(dir, "sub")
	if err := os.Mkdir(subDir, 0700); err != nil {
		t.Fatal(err)
	}

	if got, err := ResolveSafeChild(dir, "sample.mp4", true); err != nil || filepath.Base(got) != "sample.mp4" {
		t.Fatalf("expected valid child to pass: %q %v", got, err)
	}
	if _, err := ResolveSafeChild(dir, "new_name.mp4", false); err != nil {
		t.Fatalf("expected new target filename to pass: %v", err)
	}
	badNames := []string{"", ".", "..", "../secret.txt", "sub/sample.mp4", `sub\sample.mp4`, "bad\x00name.mp4", "bad\nname.mp4", "missing.mp4", "escape.mp4", "sub"}
	for _, name := range badNames {
		if _, err := ResolveSafeChild(dir, name, true); err == nil {
			t.Fatalf("expected ResolveSafeChild to reject %q", name)
		}
	}
}
