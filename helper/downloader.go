package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

type InfoArgs struct {
	URL     string        `json:"url"`
	Cookies []CookieEntry `json:"cookies,omitempty"`
}

type DownloadArgs struct {
	URL           string        `json:"url,omitempty"`
	FileID        string        `json:"file_id,omitempty"`
	Format        string        `json:"format"`
	Quality       string        `json:"quality,omitempty"`
	FolderID      string        `json:"folder_id"`
	Subtitles     bool          `json:"subtitles,omitempty"`
	Thumbnail     bool          `json:"thumbnail,omitempty"`
	Trim          *TrimSpec     `json:"trim,omitempty"`
	PlaylistItems string        `json:"playlist_items,omitempty"`
	IsPlaylist    bool          `json:"is_playlist,omitempty"`
	Cookies       []CookieEntry `json:"cookies,omitempty"`
}

type JobSnapshot struct {
	ID       string  `json:"id"`
	Stage    string  `json:"stage"`
	Percent  float64 `json:"percent"`
	Speed    string  `json:"speed,omitempty"`
	ETA      string  `json:"eta,omitempty"`
	Size     string  `json:"size,omitempty"`
	Filename string  `json:"filename,omitempty"`
	FolderID string  `json:"folder_id,omitempty"`
}

type ActiveJob struct {
	mu     sync.Mutex
	snap   JobSnapshot
	cancel context.CancelFunc
}

func (j *ActiveJob) Snapshot() JobSnapshot {
	j.mu.Lock()
	defer j.mu.Unlock()
	return j.snap
}

type JobManager struct {
	mu        sync.Mutex
	jobs      map[string]*ActiveJob
	lastFiles map[string]string // job_id -> folder_id
}

func NewJobManager() *JobManager {
	return &JobManager{
		jobs:      map[string]*ActiveJob{},
		lastFiles: map[string]string{},
	}
}

func (jm *JobManager) Register(id string, folderID string, cancel context.CancelFunc) *ActiveJob {
	job := &ActiveJob{
		snap:   JobSnapshot{ID: id, Stage: "starting", FolderID: folderID},
		cancel: cancel,
	}
	jm.mu.Lock()
	jm.jobs[id] = job
	jm.lastFiles[id] = folderID
	jm.mu.Unlock()
	return job
}

func (jm *JobManager) Remove(id string) {
	jm.mu.Lock()
	delete(jm.jobs, id)
	jm.mu.Unlock()
}

func (jm *JobManager) Cancel(id string) bool {
	jm.mu.Lock()
	job, ok := jm.jobs[id]
	jm.mu.Unlock()
	if !ok {
		return false
	}
	job.cancel()
	return true
}

func (jm *JobManager) List() []JobSnapshot {
	jm.mu.Lock()
	defer jm.mu.Unlock()
	out := make([]JobSnapshot, 0, len(jm.jobs))
	for _, j := range jm.jobs {
		out = append(out, j.Snapshot())
	}
	return out
}

type ytDLPInfo struct {
	Title       string  `json:"title"`
	Uploader    string  `json:"uploader"`
	Channel     string  `json:"channel"`
	Duration    float64 `json:"duration"`
	Thumbnail   string  `json:"thumbnail"`
	WebpageURL  string  `json:"webpage_url"`
	Extractor   string  `json:"extractor_key"`
	Type        string  `json:"_type"`
	PlaylistCnt int     `json:"playlist_count"`
	Entries     []struct {
		ID         string  `json:"id"`
		Title      string  `json:"title"`
		Duration   float64 `json:"duration"`
		URL        string  `json:"url"`
		Thumbnails []struct {
			URL string `json:"url"`
		} `json:"thumbnails"`
	} `json:"entries"`
}

type MediaInfoResult struct {
	Title         string          `json:"title"`
	Uploader      string          `json:"uploader"`
	Duration      float64         `json:"duration"`
	Thumbnail     string          `json:"thumbnail"`
	Extractor     string          `json:"extractor"`
	IsPlaylist    bool            `json:"is_playlist"`
	PlaylistCount int             `json:"playlist_count,omitempty"`
	Entries       []PlaylistEntry `json:"entries,omitempty"`
}

type PlaylistEntry struct {
	Index     int     `json:"index"`
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	Duration  float64 `json:"duration"`
	Thumbnail string  `json:"thumbnail,omitempty"`
	URL       string  `json:"url,omitempty"`
}

func FetchInfo(ctx context.Context, tm *ToolManager, args InfoArgs) (MediaInfoResult, error) {
	safeURL, err := ValidateURL(args.URL)
	if err != nil {
		return MediaInfoResult{}, err
	}
	ytPath, _ := tm.ResolveExecutable("yt-dlp")
	if ytPath == "" {
		return MediaInfoResult{}, errors.New("yt-dlp is not installed yet")
	}

	ckPath, cleanup, err := WriteTempCookies(args.Cookies)
	if err != nil {
		return MediaInfoResult{}, err
	}
	defer cleanup()

	cmdArgs := []string{
		"--ignore-config",
		"--no-warnings",
		"--skip-download",
		"--flat-playlist",
		"--dump-single-json",
	}
	if denoPath, _ := tm.ResolveExecutable("deno"); denoPath != "" {
		cmdArgs = append(cmdArgs, "--js-runtimes", "deno:"+denoPath)
	}
	if ckPath != "" {
		cmdArgs = append(cmdArgs, "--cookies", ckPath)
	}
	cmdArgs = append(cmdArgs, "--", safeURL)

	runCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()

	cmd := exec.CommandContext(runCtx, ytPath, cmdArgs...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = err.Error()
		}
		return MediaInfoResult{}, errors.New(MaskURLs(firstLine(msg)))
	}

	var parsed ytDLPInfo
	if err := json.Unmarshal(out, &parsed); err != nil {
		return MediaInfoResult{}, fmt.Errorf("could not parse metadata from yt-dlp")
	}

	uploader := parsed.Uploader
	if uploader == "" {
		uploader = parsed.Channel
	}
	res := MediaInfoResult{
		Title:      parsed.Title,
		Uploader:   uploader,
		Duration:   parsed.Duration,
		Thumbnail:  parsed.Thumbnail,
		Extractor:  parsed.Extractor,
		IsPlaylist: parsed.Type == "playlist" || len(parsed.Entries) > 0,
	}
	if res.IsPlaylist {
		res.PlaylistCount = len(parsed.Entries)
		// Cap playlist payload well inside Chrome Native Messaging 1 MB limit.
		limit := len(parsed.Entries)
		if limit > 150 {
			limit = 150
		}
		res.Entries = make([]PlaylistEntry, 0, limit)
		for i := 0; i < limit; i++ {
			e := parsed.Entries[i]
			thumb := ""
			if len(e.Thumbnails) > 0 {
				thumb = e.Thumbnails[len(e.Thumbnails)-1].URL
			}
			title := e.Title
			if title == "" {
				title = fmt.Sprintf("Video %d", i+1)
			}
			res.Entries = append(res.Entries, PlaylistEntry{
				Index:     i + 1,
				ID:        e.ID,
				Title:     title,
				Duration:  e.Duration,
				Thumbnail: thumb,
				URL:       e.URL,
			})
		}
	}
	return res, nil
}

// FetchPreviewStream resolves a direct progressive HTTP(S) media stream URL via yt-dlp
// so standalone extension pages and pasted links can preview natively in <video> without iframe Error 153.
func FetchPreviewStream(ctx context.Context, tm *ToolManager, args InfoArgs) (map[string]any, error) {
	safeURL, err := ValidateURL(args.URL)
	if err != nil {
		return nil, err
	}
	ytPath, _ := tm.ResolveExecutable("yt-dlp")
	if ytPath == "" {
		return nil, errors.New("yt-dlp is not installed yet")
	}

	ckPath, cleanup, err := WriteTempCookies(args.Cookies)
	if err != nil {
		return nil, err
	}
	defer cleanup()

	cmdArgs := []string{
		"--ignore-config",
		"--no-warnings",
		"--no-playlist",
		"-f", "18/b[ext=mp4][acodec!=none][vcodec!=none][protocol^=http]/b[acodec!=none][vcodec!=none][protocol^=http]/b[protocol^=http]",
		"-g",
	}
	if denoPath, _ := tm.ResolveExecutable("deno"); denoPath != "" {
		cmdArgs = append(cmdArgs, "--js-runtimes", "deno:"+denoPath)
	}
	if ckPath != "" {
		cmdArgs = append(cmdArgs, "--cookies", ckPath)
	}
	cmdArgs = append(cmdArgs, "--", safeURL)

	runCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()

	cmd := exec.CommandContext(runCtx, ytPath, cmdArgs...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = err.Error()
		}
		return nil, errors.New(MaskURLs(firstLine(msg)))
	}

	streamURL := ""
	for _, line := range strings.Split(string(out), "\n") {
		cand := strings.TrimSpace(line)
		if strings.HasPrefix(cand, "https://") || strings.HasPrefix(cand, "http://") {
			streamURL = cand
			break
		}
	}
	if streamURL == "" {
		return nil, errors.New("no direct preview stream available for this link")
	}
	return map[string]any{"stream_url": streamURL}, nil
}

func formatFFmpegTimestamp(sec float64) string {
	total := int64(sec * 1000)
	h := total / 3600000
	m := (total % 3600000) / 60000
	s := (total % 60000) / 1000
	ms := total % 1000
	return fmt.Sprintf("%02d:%02d:%02d.%03d", h, m, s, ms)
}

func buildYTDLPArgs(ytArgs DownloadArgs, kind, ext, folderPath, ffDir, denoPath, ckPath, safeURL string) []string {
	cmdArgs := []string{
		"--ignore-config",
		"--no-warnings",
		"--newline",
		"--windows-filenames",
		"--trim-filenames", "120",
		"--progress-template", "download:RCSAVER|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(progress._total_bytes_estimate_str)s|%(progress.status)s",
		"--print", "after_move:RCSAVER_FILE|%(filepath)s",
		"--output", filepath.Join(folderPath, "%(title)s [%(id)s].%(ext)s"),
	}
	if ffDir != "" {
		cmdArgs = append(cmdArgs, "--ffmpeg-location", ffDir)
	}
	if denoPath != "" {
		cmdArgs = append(cmdArgs, "--js-runtimes", "deno:"+denoPath)
	}
	if ckPath != "" {
		cmdArgs = append(cmdArgs, "--cookies", ckPath)
	}

	if ytArgs.IsPlaylist {
		cmdArgs = append(cmdArgs, "--yes-playlist")
		if ytArgs.PlaylistItems != "" {
			cmdArgs = append(cmdArgs, "--playlist-items", ytArgs.PlaylistItems)
		}
	} else {
		cmdArgs = append(cmdArgs, "--no-playlist")
	}

	q := strings.ToLower(strings.TrimSpace(ytArgs.Quality))
	if q == "" {
		q = "best"
	}

	if kind == "audio" {
		cmdArgs = append(cmdArgs, "-x", "--audio-format", ext)
		if aq, ok := allowedAudioQualities[q]; ok {
			cmdArgs = append(cmdArgs, "--audio-quality", aq)
		}
	} else {
		h := allowedVideoQualities[q]
		if h > 0 {
			cmdArgs = append(cmdArgs, "-f", fmt.Sprintf("bv*[height<=%d]+ba/b[height<=%d]/bv*+ba/b", h, h))
		} else {
			cmdArgs = append(cmdArgs, "-f", "bv*+ba/b")
		}
		cmdArgs = append(cmdArgs, "--merge-output-format", ext)
	}

	if ytArgs.Subtitles {
		cmdArgs = append(cmdArgs, "--write-subs", "--write-auto-subs", "--sub-langs", "en.*")
		if kind == "video" && (ext == "mp4" || ext == "mkv" || ext == "webm") {
			cmdArgs = append(cmdArgs, "--embed-subs")
		}
	}
	if ytArgs.Thumbnail && (ext == "mp4" || ext == "mkv" || ext == "mp3" || ext == "m4a") {
		cmdArgs = append(cmdArgs, "--embed-thumbnail")
	}
	if ytArgs.Trim != nil {
		section := fmt.Sprintf("*%s-%s", formatFFmpegTimestamp(ytArgs.Trim.Start), formatFFmpegTimestamp(ytArgs.Trim.End))
		cmdArgs = append(cmdArgs, "--download-sections", section)
		if ytArgs.Trim.Accurate {
			cmdArgs = append(cmdArgs, "--force-keyframes-at-cuts")
		}
	}

	cmdArgs = append(cmdArgs, "--", safeURL)
	return cmdArgs
}

func RunDownload(ctx context.Context, cfg *ConfigStore, tm *ToolManager, fw *FrameWriter, job *ActiveJob, args DownloadArgs) (map[string]any, error) {
	kind, ext, err := ValidateFormat(args.Format)
	if err != nil {
		return nil, err
	}
	if err := ValidateQuality(kind, args.Quality); err != nil {
		return nil, err
	}
	if err := ValidateTrim(args.Trim); err != nil {
		return nil, err
	}
	if err := ValidatePlaylistItems(args.PlaylistItems); err != nil {
		return nil, err
	}

	folder, ok := cfg.ResolveFolder(args.FolderID)
	if !ok {
		return nil, fmt.Errorf("%s: unknown save folder", ErrFolderDenied)
	}
	if err := os.MkdirAll(folder.Path, 0o755); err != nil {
		return nil, err
	}

	// Local file extraction / trim via ffmpeg
	if args.FileID != "" {
		return runLocalFileFFmpeg(ctx, cfg, tm, fw, job, args, kind, ext, folder)
	}

	safeURL, err := ValidateURL(args.URL)
	if err != nil {
		return nil, err
	}
	ytPath, _ := tm.ResolveExecutable("yt-dlp")
	if ytPath == "" {
		return nil, fmt.Errorf("%s: yt-dlp is missing", ErrToolsMissing)
	}
	ffPath, _ := tm.ResolveExecutable("ffmpeg")
	ffDir := ""
	if ffPath != "" {
		ffDir = filepath.Dir(ffPath)
	}
	denoPath, _ := tm.ResolveExecutable("deno")

	ckPath, cleanup, err := WriteTempCookies(args.Cookies)
	if err != nil {
		return nil, err
	}
	defer cleanup()

	cmdArgs := buildYTDLPArgs(args, kind, ext, folder.Path, ffDir, denoPath, ckPath, safeURL)
	cmd := exec.CommandContext(ctx, ytPath, cmdArgs...)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	if err := cmd.Start(); err != nil {
		return nil, err
	}

	lastEmit := time.Time{}
	finalFile := ""
	sc := bufio.NewScanner(stdout)
	sc.Buffer(make([]byte, 64*1024), 512*1024)

	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if strings.HasPrefix(line, "RCSAVER|") {
			parts := strings.Split(line, "|")
			if len(parts) >= 6 {
				pctStr := strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(parts[1]), "%"))
				pct, _ := strconv.ParseFloat(pctStr, 64)
				speed := cleanPlaceholder(parts[2])
				eta := cleanPlaceholder(parts[3])
				size := cleanPlaceholder(parts[4])
				stage := "downloading"
				if parts[5] == "finished" {
					stage = "processing"
					pct = 99
				}
				job.mu.Lock()
				job.snap.Percent = pct
				job.snap.Speed = speed
				job.snap.ETA = eta
				job.snap.Size = size
				job.snap.Stage = stage
				job.mu.Unlock()

				if time.Since(lastEmit) >= 180*time.Millisecond || stage == "processing" {
					lastEmit = time.Now()
					_ = fw.Emit(job.snap.ID, "progress", job.Snapshot())
				}
			}
		} else if strings.HasPrefix(line, "RCSAVER_FILE|") {
			p := strings.TrimPrefix(line, "RCSAVER_FILE|")
			finalFile = filepath.Base(p)
			job.mu.Lock()
			job.snap.Filename = finalFile
			job.mu.Unlock()
		} else if strings.Contains(line, "[Merger]") || strings.Contains(line, "[Fixup") {
			updateStage(fw, job, "merging", 99)
		} else if strings.Contains(line, "[ExtractAudio]") {
			updateStage(fw, job, "extracting", 99)
		} else if strings.Contains(line, "[EmbedThumbnail]") || strings.Contains(line, "[EmbedSubtitle]") {
			updateStage(fw, job, "finishing", 99)
		}
	}

	waitErr := cmd.Wait()
	if ctx.Err() != nil {
		return nil, errors.New("cancelled by user")
	}
	if waitErr != nil {
		msg := firstLine(strings.TrimSpace(stderr.String()))
		if msg == "" {
			msg = waitErr.Error()
		}
		cfg.Log("error", "download failed: "+msg)
		return nil, errors.New(MaskURLs(msg))
	}
	return map[string]any{
		"file":         finalFile,
		"folder_id":    folder.ID,
		"folder_label": folder.Label,
	}, nil
}

func runLocalFileFFmpeg(ctx context.Context, cfg *ConfigStore, tm *ToolManager, fw *FrameWriter, job *ActiveJob, args DownloadArgs, kind, ext string, folder FolderEntry) (map[string]any, error) {
	inPath, ok := cfg.ResolveFile(args.FileID)
	if !ok {
		return nil, fmt.Errorf("%s: unknown local file", ErrFileDenied)
	}
	ffPath, _ := tm.ResolveExecutable("ffmpeg")
	if ffPath == "" {
		return nil, fmt.Errorf("%s: ffmpeg is missing", ErrToolsMissing)
	}

	base := strings.TrimSuffix(filepath.Base(inPath), filepath.Ext(inPath))
	suffix := "_rcsaver"
	if args.Trim != nil {
		suffix = "_clip"
	}
	outName := fmt.Sprintf("%s%s.%s", base, suffix, ext)
	outPath := uniqueOutputPath(filepath.Join(folder.Path, outName))

	updateStage(fw, job, "processing", 10)
	cmdArgs := []string{"-y", "-i", inPath}
	if args.Trim != nil {
		if args.Trim.Accurate {
			cmdArgs = append(cmdArgs, "-ss", formatFFmpegTimestamp(args.Trim.Start), "-to", formatFFmpegTimestamp(args.Trim.End))
		} else {
			cmdArgs = []string{"-y", "-ss", formatFFmpegTimestamp(args.Trim.Start), "-to", formatFFmpegTimestamp(args.Trim.End), "-i", inPath}
		}
	}

	if kind == "audio" {
		cmdArgs = append(cmdArgs, "-vn")
		q := strings.ToLower(strings.TrimSpace(args.Quality))
		switch ext {
		case "mp3":
			cmdArgs = append(cmdArgs, "-c:a", "libmp3lame")
			if q == "320" || q == "192" || q == "128" {
				cmdArgs = append(cmdArgs, "-b:a", q+"k")
			} else {
				cmdArgs = append(cmdArgs, "-q:a", "0")
			}
		case "m4a":
			cmdArgs = append(cmdArgs, "-c:a", "aac")
			if q == "320" || q == "192" || q == "128" {
				cmdArgs = append(cmdArgs, "-b:a", q+"k")
			} else {
				cmdArgs = append(cmdArgs, "-b:a", "256k")
			}
		case "opus":
			cmdArgs = append(cmdArgs, "-c:a", "libopus")
			if q == "320" || q == "192" || q == "128" {
				cmdArgs = append(cmdArgs, "-b:a", q+"k")
			} else {
				cmdArgs = append(cmdArgs, "-b:a", "192k")
			}
		case "wav":
			cmdArgs = append(cmdArgs, "-c:a", "pcm_s16le")
		}
	} else {
		if args.Trim != nil && !args.Trim.Accurate && strings.EqualFold(filepath.Ext(inPath), "."+ext) {
			cmdArgs = append(cmdArgs, "-c", "copy")
		}
	}
	cmdArgs = append(cmdArgs, outPath)

	cmd := exec.CommandContext(ctx, ffPath, cmdArgs...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return nil, errors.New("cancelled by user")
		}
		return nil, errors.New(firstLine(strings.TrimSpace(stderr.String())))
	}
	updateStage(fw, job, "done", 100)
	return map[string]any{
		"file":         filepath.Base(outPath),
		"folder_id":    folder.ID,
		"folder_label": folder.Label,
	}, nil
}

func uniqueOutputPath(p string) string {
	if _, err := os.Stat(p); os.IsNotExist(err) {
		return p
	}
	ext := filepath.Ext(p)
	stem := strings.TrimSuffix(p, ext)
	for i := 1; i < 1000; i++ {
		cand := fmt.Sprintf("%s (%d)%s", stem, i, ext)
		if _, err := os.Stat(cand); os.IsNotExist(err) {
			return cand
		}
	}
	return p
}

func updateStage(fw *FrameWriter, job *ActiveJob, stage string, pct float64) {
	job.mu.Lock()
	job.snap.Stage = stage
	if pct > job.snap.Percent {
		job.snap.Percent = pct
	}
	job.mu.Unlock()
	_ = fw.Emit(job.snap.ID, "progress", job.Snapshot())
}

func cleanPlaceholder(s string) string {
	s = strings.TrimSpace(s)
	if s == "" || s == "NA" || s == "Unknown" || strings.HasPrefix(s, "Unknown ") {
		return ""
	}
	return s
}

func firstLine(s string) string {
	lines := strings.Split(s, "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		t := strings.TrimSpace(lines[i])
		if t != "" {
			if len(t) > 220 {
				return t[:220] + "..."
			}
			return t
		}
	}
	return s
}
