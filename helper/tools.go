package main

import (
	"archive/zip"
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

type ToolStatus struct {
	Name            string `json:"name"`
	Description     string `json:"description"`
	Installed       bool   `json:"installed"`
	Version         string `json:"version"`
	PreviousVersion string `json:"previous_version,omitempty"`
	LatestVersion   string `json:"latest_version,omitempty"`
	UpdateAvailable bool   `json:"update_available"`
	CanRollback     bool   `json:"can_rollback"`
	SystemFallback  bool   `json:"system_fallback,omitempty"`
}

type ToolManager struct {
	cfg    *ConfigStore
	client *http.Client
	mu     sync.Mutex
}

func NewToolManager(cfg *ConfigStore) *ToolManager {
	return &ToolManager{
		cfg: cfg,
		client: &http.Client{
			Timeout: 10 * time.Minute,
		},
	}
}

func exeSuffix() string {
	if runtime.GOOS == "windows" {
		return ".exe"
	}
	return ""
}

func (tm *ToolManager) ToolPath(name string) string {
	return filepath.Join(tm.cfg.toolsDir, name+exeSuffix())
}

func (tm *ToolManager) BackupPath(name string) string {
	return filepath.Join(tm.cfg.bakDir, name+exeSuffix())
}

func (tm *ToolManager) ResolveExecutable(name string) (string, bool) {
	local := tm.ToolPath(name)
	if info, err := os.Stat(local); err == nil && !info.IsDir() {
		return local, false
	}
	if p, err := exec.LookPath(name); err == nil {
		return p, true
	}
	return "", false
}

func (tm *ToolManager) AllCoreReady() bool {
	yt, _ := tm.ResolveExecutable("yt-dlp")
	ff, _ := tm.ResolveExecutable("ffmpeg")
	return yt != "" && ff != ""
}

func (tm *ToolManager) DetectVersion(name string) string {
	p, _ := tm.ResolveExecutable(name)
	if p == "" {
		return ""
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()

	flag := "--version"
	if name == "ffmpeg" {
		flag = "-version"
	}
	out, err := exec.CommandContext(ctx, p, flag).Output()
	if err != nil {
		return ""
	}
	line := strings.TrimSpace(strings.SplitN(string(out), "\n", 2)[0])
	switch name {
	case "ffmpeg":
		parts := strings.Fields(line)
		if len(parts) >= 3 && parts[0] == "ffmpeg" && parts[1] == "version" {
			return parts[2]
		}
	case "deno":
		parts := strings.Fields(line)
		if len(parts) >= 2 && parts[0] == "deno" {
			return parts[1]
		}
	}
	return line
}

func (tm *ToolManager) Status(checkRemote bool) []ToolStatus {
	defs := []struct {
		name string
		desc string
	}{
		{"yt-dlp", "Video downloader"},
		{"ffmpeg", "Merges, converts and trims"},
		{"deno", "JavaScript runtime for YouTube"},
	}

	out := make([]ToolStatus, 0, len(defs))
	for _, d := range defs {
		localPath := tm.ToolPath(d.name)
		localExists := false
		if info, err := os.Stat(localPath); err == nil && !info.IsDir() {
			localExists = true
		}
		resolved, isSys := tm.ResolveExecutable(d.name)
		ver := ""
		if resolved != "" {
			ver = tm.DetectVersion(d.name)
		}
		meta := tm.cfg.GetToolMeta(d.name)
		if ver == "" && meta.Version != "" && localExists {
			ver = meta.Version
		}
		_, bakErr := os.Stat(tm.BackupPath(d.name))
		st := ToolStatus{
			Name:            d.name,
			Description:     d.desc,
			Installed:       localExists,
			Version:         ver,
			PreviousVersion: meta.PreviousVersion,
			CanRollback:     bakErr == nil && meta.PreviousVersion != "",
			SystemFallback:  !localExists && isSys,
		}
		if checkRemote && d.name == "yt-dlp" {
			if latest, err := tm.fetchLatestYTDLPVersion(); err == nil && latest != "" {
				st.LatestVersion = latest
				if ver != "" && normalizeVersion(latest) != normalizeVersion(ver) {
					st.UpdateAvailable = true
				}
			}
		}
		out = append(out, st)
	}
	if checkRemote {
		_ = tm.cfg.TouchUpdateCheck()
	}
	return out
}

func normalizeVersion(v string) string {
	return strings.TrimPrefix(strings.TrimSpace(v), "v")
}

type ghRelease struct {
	TagName string `json:"tag_name"`
	Assets  []struct {
		Name               string `json:"name"`
		BrowserDownloadURL string `json:"browser_download_url"`
	} `json:"assets"`
}

func (tm *ToolManager) fetchJSON(ctx context.Context, url string, dst any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "RC-Saver-Helper/"+HelperVersion)
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := tm.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %d from release server", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(dst)
}

func (tm *ToolManager) fetchLatestYTDLPVersion() (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var rel ghRelease
	if err := tm.fetchJSON(ctx, "https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest", &rel); err != nil {
		return "", err
	}
	return rel.TagName, nil
}

func (tm *ToolManager) fetchChecksumText(ctx context.Context, url string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "RC-Saver-Helper/"+HelperVersion)
	resp, err := tm.client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("checksum download HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return "", err
	}
	return string(data), nil
}

func parseChecksumForAsset(text, assetName string) (string, error) {
	sc := bufio.NewScanner(strings.NewReader(text))
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) == 1 && len(fields[0]) == 64 {
			return strings.ToLower(fields[0]), nil
		}
		if len(fields) >= 2 {
			hash := strings.ToLower(fields[0])
			name := strings.TrimPrefix(fields[len(fields)-1], "*")
			if name == assetName || filepath.Base(name) == assetName {
				if len(hash) == 64 {
					return hash, nil
				}
			}
		}
	}
	return "", fmt.Errorf("SHA-256 checksum not found for %s", assetName)
}

func sha256File(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func (tm *ToolManager) downloadFileWithRetry(ctx context.Context, url, dst string, onProgress func(pct int)) error {
	var lastErr error
	for attempt := 1; attempt <= 3; attempt++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		lastErr = tm.downloadOnce(ctx, url, dst, onProgress)
		if lastErr == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Duration(attempt) * time.Second):
		}
	}
	return lastErr
}

func (tm *ToolManager) downloadOnce(ctx context.Context, url, dst string, onProgress func(pct int)) error {
	part := dst + ".part"
	var offset int64
	if info, err := os.Stat(part); err == nil {
		offset = info.Size()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "RC-Saver-Helper/"+HelperVersion)
	if offset > 0 {
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-", offset))
	}
	resp, err := tm.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	flags := os.O_CREATE | os.O_WRONLY
	if resp.StatusCode == http.StatusPartialContent && offset > 0 {
		flags |= os.O_APPEND
	} else if resp.StatusCode == http.StatusOK {
		flags |= os.O_TRUNC
		offset = 0
	} else {
		return fmt.Errorf("download returned HTTP %d", resp.StatusCode)
	}

	f, err := os.OpenFile(part, flags, 0o600)
	if err != nil {
		return err
	}
	total := resp.ContentLength + offset
	written := offset
	buf := make([]byte, 64*1024)
	lastPct := -1
	for {
		n, rerr := resp.Body.Read(buf)
		if n > 0 {
			if _, werr := f.Write(buf[:n]); werr != nil {
				_ = f.Close()
				return werr
			}
			written += int64(n)
			if onProgress != nil && total > 0 {
				pct := int(written * 100 / total)
				if pct > 100 {
					pct = 100
				}
				if pct != lastPct {
					lastPct = pct
					onProgress(pct)
				}
			}
		}
		if rerr != nil {
			if errors.Is(rerr, io.EOF) {
				break
			}
			_ = f.Close()
			return rerr
		}
	}
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(part, dst)
}

func (tm *ToolManager) installAtomically(name, stagedBin, expectedVer, checksum string) (ToolMeta, error) {
	dest := tm.ToolPath(name)
	bak := tm.BackupPath(name)
	prevVer := tm.DetectVersion(name)
	if prevVer == "" {
		prevVer = tm.cfg.GetToolMeta(name).Version
	}

	if err := os.Chmod(stagedBin, 0o755); err != nil && runtime.GOOS != "windows" {
		return ToolMeta{}, err
	}

	hadPrev := false
	if _, err := os.Stat(dest); err == nil {
		hadPrev = true
		_ = os.Remove(bak)
		if err := os.Rename(dest, bak); err != nil {
			return ToolMeta{}, err
		}
	}

	if err := os.Rename(stagedBin, dest); err != nil {
		if hadPrev {
			_ = os.Rename(bak, dest)
		}
		return ToolMeta{}, err
	}

	// Self-test the newly installed binary; roll back automatically if it fails.
	verifiedVer := tm.DetectVersion(name)
	if verifiedVer == "" {
		_ = os.Remove(dest)
		if hadPrev {
			_ = os.Rename(bak, dest)
		}
		return ToolMeta{}, fmt.Errorf("%s failed self-test; previous version restored", name)
	}
	meta := ToolMeta{
		Version:         verifiedVer,
		PreviousVersion: prevVer,
		SHA256:          checksum,
		InstalledAt:     time.Now().UTC().Format(time.RFC3339),
	}
	_ = tm.cfg.SetToolMeta(name, meta)
	return meta, nil
}

func (tm *ToolManager) RollbackTool(name string) (ToolMeta, error) {
	if err := ValidateToolName(name); err != nil {
		return ToolMeta{}, err
	}
	tm.mu.Lock()
	defer tm.mu.Unlock()

	dest := tm.ToolPath(name)
	bak := tm.BackupPath(name)
	if _, err := os.Stat(bak); err != nil {
		return ToolMeta{}, fmt.Errorf("no backup available for %s", name)
	}
	meta := tm.cfg.GetToolMeta(name)
	curVer := tm.DetectVersion(name)
	tmpSwap := dest + ".rollback-tmp"
	_ = os.Remove(tmpSwap)
	if err := os.Rename(dest, tmpSwap); err != nil && !os.IsNotExist(err) {
		return ToolMeta{}, err
	}
	if err := os.Rename(bak, dest); err != nil {
		_ = os.Rename(tmpSwap, dest)
		return ToolMeta{}, err
	}
	_ = os.Rename(tmpSwap, bak)
	newVer := tm.DetectVersion(name)
	if newVer == "" {
		return ToolMeta{}, fmt.Errorf("rolled back %s failed self-test", name)
	}
	updated := ToolMeta{
		Version:         newVer,
		PreviousVersion: curVer,
		SHA256:          meta.SHA256,
		InstalledAt:     time.Now().UTC().Format(time.RFC3339),
	}
	_ = tm.cfg.SetToolMeta(name, updated)
	return updated, nil
}

func (tm *ToolManager) emitToolProgress(fw *FrameWriter, reqID, tool, state string, pct int, msg string) {
	if fw == nil {
		return
	}
	_ = fw.Emit(reqID, "tool_progress", map[string]any{
		"tool":    tool,
		"state":   state,
		"percent": pct,
		"message": msg,
	})
}

func (tm *ToolManager) SetupAll(ctx context.Context, fw *FrameWriter, reqID string, force bool) ([]ToolStatus, error) {
	order := []string{"yt-dlp", "ffmpeg", "deno"}
	for _, tool := range order {
		if !force {
			if info, err := os.Stat(tm.ToolPath(tool)); err == nil && !info.IsDir() {
				tm.emitToolProgress(fw, reqID, tool, "done", 100, "Already installed")
				continue
			}
		}
		if _, err := tm.InstallOne(ctx, fw, reqID, tool); err != nil {
			tm.emitToolProgress(fw, reqID, tool, "failed", 0, err.Error())
			return nil, err
		}
	}
	return tm.Status(false), nil
}

func (tm *ToolManager) InstallOne(ctx context.Context, fw *FrameWriter, reqID, tool string) (ToolMeta, error) {
	if err := ValidateToolName(tool); err != nil {
		return ToolMeta{}, err
	}
	tm.mu.Lock()
	defer tm.mu.Unlock()

	tm.emitToolProgress(fw, reqID, tool, "downloading", 0, "Resolving latest release")
	switch tool {
	case "yt-dlp":
		return tm.installYTDLP(ctx, fw, reqID)
	case "deno":
		return tm.installDeno(ctx, fw, reqID)
	case "ffmpeg":
		return tm.installFFmpeg(ctx, fw, reqID)
	default:
		return ToolMeta{}, fmt.Errorf("unknown tool: %s", tool)
	}
}

func findAsset(rel ghRelease, names ...string) (name string, dlURL string) {
	for _, want := range names {
		for _, a := range rel.Assets {
			if a.Name == want {
				return a.Name, a.BrowserDownloadURL
			}
		}
	}
	return "", ""
}

func (tm *ToolManager) installYTDLP(ctx context.Context, fw *FrameWriter, reqID string) (ToolMeta, error) {
	var rel ghRelease
	if err := tm.fetchJSON(ctx, "https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest", &rel); err != nil {
		return ToolMeta{}, fmt.Errorf("yt-dlp release lookup failed: %w", err)
	}
	var want []string
	if runtime.GOOS == "windows" {
		want = []string{"yt-dlp.exe"}
	} else if runtime.GOARCH == "arm64" {
		want = []string{"yt-dlp_linux_aarch64", "yt-dlp"}
	} else {
		want = []string{"yt-dlp_linux", "yt-dlp"}
	}
	assetName, assetURL := findAsset(rel, want...)
	sumName, sumURL := findAsset(rel, "SHA2-256SUMS")
	if assetURL == "" || sumURL == "" {
		return ToolMeta{}, fmt.Errorf("yt-dlp release asset or checksum file not found")
	}

	tmpDir, err := os.MkdirTemp(tm.cfg.baseDir, "dl-ytdlp-*")
	if err != nil {
		return ToolMeta{}, err
	}
	defer os.RemoveAll(tmpDir)

	stage := filepath.Join(tmpDir, "yt-dlp"+exeSuffix())
	err = tm.downloadFileWithRetry(ctx, assetURL, stage, func(pct int) {
		tm.emitToolProgress(fw, reqID, "yt-dlp", "downloading", pct, fmt.Sprintf("Downloading %d%%", pct))
	})
	if err != nil {
		return ToolMeta{}, fmt.Errorf("yt-dlp download failed: %w", err)
	}

	tm.emitToolProgress(fw, reqID, "yt-dlp", "verifying", 100, "Verifying SHA-256 checksum")
	sumText, err := tm.fetchChecksumText(ctx, sumURL)
	if err != nil {
		return ToolMeta{}, fmt.Errorf("yt-dlp checksum (%s) fetch failed: %w", sumName, err)
	}
	expectedHash, err := parseChecksumForAsset(sumText, assetName)
	if err != nil {
		return ToolMeta{}, err
	}
	actualHash, err := sha256File(stage)
	if err != nil || actualHash != expectedHash {
		_ = os.Remove(stage)
		return ToolMeta{}, errors.New("yt-dlp checksum verification failed; file deleted")
	}

	meta, err := tm.installAtomically("yt-dlp", stage, rel.TagName, actualHash)
	if err != nil {
		return ToolMeta{}, err
	}
	tm.emitToolProgress(fw, reqID, "yt-dlp", "done", 100, "Done")
	return meta, nil
}

func (tm *ToolManager) installDeno(ctx context.Context, fw *FrameWriter, reqID string) (ToolMeta, error) {
	var rel ghRelease
	if err := tm.fetchJSON(ctx, "https://api.github.com/repos/denoland/deno/releases/latest", &rel); err != nil {
		return ToolMeta{}, fmt.Errorf("Deno release lookup failed: %w", err)
	}
	var asset string
	switch runtime.GOOS + "/" + runtime.GOARCH {
	case "windows/amd64":
		asset = "deno-x86_64-pc-windows-msvc.zip"
	case "windows/arm64":
		asset = "deno-aarch64-pc-windows-msvc.zip"
	case "linux/arm64":
		asset = "deno-aarch64-unknown-linux-gnu.zip"
	default:
		asset = "deno-x86_64-unknown-linux-gnu.zip"
	}
	assetName, assetURL := findAsset(rel, asset)
	_, sumURL := findAsset(rel, asset+".sha256sum")
	if assetURL == "" || sumURL == "" {
		return ToolMeta{}, fmt.Errorf("Deno release asset or checksum not found for %s/%s", runtime.GOOS, runtime.GOARCH)
	}

	tmpDir, err := os.MkdirTemp(tm.cfg.baseDir, "dl-deno-*")
	if err != nil {
		return ToolMeta{}, err
	}
	defer os.RemoveAll(tmpDir)

	zipPath := filepath.Join(tmpDir, assetName)
	err = tm.downloadFileWithRetry(ctx, assetURL, zipPath, func(pct int) {
		tm.emitToolProgress(fw, reqID, "deno", "downloading", pct, fmt.Sprintf("Downloading %d%%", pct))
	})
	if err != nil {
		return ToolMeta{}, fmt.Errorf("Deno download failed: %w", err)
	}

	tm.emitToolProgress(fw, reqID, "deno", "verifying", 100, "Verifying SHA-256 checksum")
	sumText, err := tm.fetchChecksumText(ctx, sumURL)
	if err != nil {
		return ToolMeta{}, fmt.Errorf("Deno checksum fetch failed: %w", err)
	}
	expectedHash, err := parseChecksumForAsset(sumText, assetName)
	if err != nil {
		return ToolMeta{}, err
	}
	actualHash, err := sha256File(zipPath)
	if err != nil || actualHash != expectedHash {
		_ = os.Remove(zipPath)
		return ToolMeta{}, errors.New("Deno checksum verification failed; file deleted")
	}

	extractDir := filepath.Join(tmpDir, "unpacked")
	if err := unzipSafe(zipPath, extractDir); err != nil {
		return ToolMeta{}, fmt.Errorf("Deno extract failed: %w", err)
	}
	binPath, err := findFileByName(extractDir, "deno"+exeSuffix())
	if err != nil {
		return ToolMeta{}, err
	}
	meta, err := tm.installAtomically("deno", binPath, rel.TagName, actualHash)
	if err != nil {
		return ToolMeta{}, err
	}
	tm.emitToolProgress(fw, reqID, "deno", "done", 100, "Done")
	return meta, nil
}

func (tm *ToolManager) installFFmpeg(ctx context.Context, fw *FrameWriter, reqID string) (ToolMeta, error) {
	var rel ghRelease
	if err := tm.fetchJSON(ctx, "https://api.github.com/repos/BtbN/FFmpeg-Builds/releases/latest", &rel); err != nil {
		return ToolMeta{}, fmt.Errorf("ffmpeg release lookup failed: %w", err)
	}
	var want []string
	switch runtime.GOOS + "/" + runtime.GOARCH {
	case "windows/amd64":
		want = []string{"ffmpeg-master-latest-win64-gpl.zip"}
	case "windows/arm64":
		want = []string{"ffmpeg-master-latest-winarm64-gpl.zip", "ffmpeg-master-latest-win64-gpl.zip"}
	case "linux/arm64":
		want = []string{"ffmpeg-master-latest-linuxarm64-gpl.tar.xz"}
	default:
		want = []string{"ffmpeg-master-latest-linux64-gpl.tar.xz"}
	}
	assetName, assetURL := findAsset(rel, want...)
	_, sumURL := findAsset(rel, "checksums.sha256")
	if assetURL == "" || sumURL == "" {
		return ToolMeta{}, fmt.Errorf("ffmpeg release asset or checksum file not found for %s/%s", runtime.GOOS, runtime.GOARCH)
	}

	tmpDir, err := os.MkdirTemp(tm.cfg.baseDir, "dl-ffmpeg-*")
	if err != nil {
		return ToolMeta{}, err
	}
	defer os.RemoveAll(tmpDir)

	archPath := filepath.Join(tmpDir, assetName)
	err = tm.downloadFileWithRetry(ctx, assetURL, archPath, func(pct int) {
		tm.emitToolProgress(fw, reqID, "ffmpeg", "downloading", pct, fmt.Sprintf("Downloading %d%%", pct))
	})
	if err != nil {
		return ToolMeta{}, fmt.Errorf("ffmpeg download failed: %w", err)
	}

	tm.emitToolProgress(fw, reqID, "ffmpeg", "verifying", 100, "Verifying SHA-256 checksum")
	sumText, err := tm.fetchChecksumText(ctx, sumURL)
	if err != nil {
		return ToolMeta{}, fmt.Errorf("ffmpeg checksum fetch failed: %w", err)
	}
	expectedHash, err := parseChecksumForAsset(sumText, assetName)
	if err != nil {
		return ToolMeta{}, err
	}
	actualHash, err := sha256File(archPath)
	if err != nil || actualHash != expectedHash {
		_ = os.Remove(archPath)
		return ToolMeta{}, errors.New("ffmpeg checksum verification failed; file deleted")
	}

	extractDir := filepath.Join(tmpDir, "unpacked")
	if strings.HasSuffix(assetName, ".zip") {
		if err := unzipSafe(archPath, extractDir); err != nil {
			return ToolMeta{}, fmt.Errorf("ffmpeg extract failed: %w", err)
		}
	} else {
		if err := untarXzSafe(ctx, archPath, extractDir); err != nil {
			return ToolMeta{}, fmt.Errorf("ffmpeg extract failed: %w", err)
		}
	}
	binPath, err := findFileByName(extractDir, "ffmpeg"+exeSuffix())
	if err != nil {
		return ToolMeta{}, err
	}
	// Also copy ffprobe if shipped alongside ffmpeg (helpful for yt-dlp metadata/trimming).
	if probePath, perr := findFileByName(extractDir, "ffprobe"+exeSuffix()); perr == nil {
		dstProbe := tm.ToolPath("ffprobe")
		_ = os.Remove(dstProbe)
		_ = os.Rename(probePath, dstProbe)
		_ = os.Chmod(dstProbe, 0o755)
	}
	meta, err := tm.installAtomically("ffmpeg", binPath, rel.TagName, actualHash)
	if err != nil {
		return ToolMeta{}, err
	}
	tm.emitToolProgress(fw, reqID, "ffmpeg", "done", 100, "Done")
	return meta, nil
}

func unzipSafe(zipPath, destDir string) error {
	if err := os.MkdirAll(destDir, 0o700); err != nil {
		return err
	}
	absDest, err := filepath.Abs(destDir)
	if err != nil {
		return err
	}
	r, err := zip.OpenReader(zipPath)
	if err != nil {
		return err
	}
	defer r.Close()

	sep := string(filepath.Separator)
	for _, f := range r.File {
		target := filepath.Join(absDest, filepath.Clean(f.Name))
		if target != absDest && !strings.HasPrefix(target, absDest+sep) {
			return fmt.Errorf("unsafe zip entry blocked: %s", f.Name)
		}
		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		in, err := f.Open()
		if err != nil {
			return err
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, f.Mode())
		if err != nil {
			_ = in.Close()
			return err
		}
		_, err = io.Copy(out, io.LimitReader(in, 512<<20))
		_ = in.Close()
		_ = out.Close()
		if err != nil {
			return err
		}
	}
	return nil
}

func untarXzSafe(ctx context.Context, archivePath, destDir string) error {
	if err := os.MkdirAll(destDir, 0o700); err != nil {
		return err
	}
	// First verify archive entries contain no absolute paths or '..' traversal.
	listOut, err := exec.CommandContext(ctx, "tar", "-tJf", archivePath).Output()
	if err != nil {
		return fmt.Errorf("could not inspect tar archive (ensure tar and xz are installed): %w", err)
	}
	sc := bufio.NewScanner(strings.NewReader(string(listOut)))
	for sc.Scan() {
		entry := sc.Text()
		if strings.HasPrefix(entry, "/") || strings.Contains(entry, "..") {
			return fmt.Errorf("unsafe tar entry blocked: %s", entry)
		}
	}
	return exec.CommandContext(ctx, "tar", "--no-same-owner", "-xJf", archivePath, "-C", destDir).Run()
}

func findFileByName(root, want string) (string, error) {
	var found string
	_ = filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if strings.EqualFold(d.Name(), want) {
			found = p
			return io.EOF
		}
		return nil
	})
	if found == "" {
		return "", fmt.Errorf("expected binary %s not found in archive", want)
	}
	return found, nil
}
