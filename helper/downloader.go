package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	reFFTime   = regexp.MustCompile(`time=(\d+):(\d+):(\d+(?:\.\d+)?)`)
	reFFSpeed  = regexp.MustCompile(`speed=\s*([^\s]+)`)
	reFFSize   = regexp.MustCompile(`(?:size|Lsize)=\s*([^\s]+)`)
	reYTPct    = regexp.MustCompile(`\[download\]\s+(\d+(?:\.\d+)?)%`)
	reYTSpeed  = regexp.MustCompile(`at\s+([^\s]+/s)`)
	reYTETA    = regexp.MustCompile(`ETA\s+(\d+:\d+(?::\d+)?)`)
	reYTSize   = regexp.MustCompile(`of\s+~?([^\s]+)`)
)

// scanLinesCR splits on both '\n' and '\r' so ffmpeg carriage-return progress updates arrive immediately.
func scanLinesCR(data []byte, atEOF bool) (advance int, token []byte, err error) {
	if atEOF && len(data) == 0 {
		return 0, nil, nil
	}
	for i := 0; i < len(data); i++ {
		if data[i] == '\n' || data[i] == '\r' {
			return i + 1, data[:i], nil
		}
	}
	if atEOF {
		return len(data), data, nil
	}
	return 0, nil, nil
}

func parseFFmpegSeconds(line string) (float64, bool) {
	m := reFFTime.FindStringSubmatch(line)
	if len(m) != 4 {
		return 0, false
	}
	h, _ := strconv.ParseFloat(m[1], 64)
	min, _ := strconv.ParseFloat(m[2], 64)
	s, _ := strconv.ParseFloat(m[3], 64)
	return h*3600 + min*60 + s, true
}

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
	Duration      float64       `json:"duration,omitempty"`
	PlaylistItems string        `json:"playlist_items,omitempty"`
	IsPlaylist    bool          `json:"is_playlist,omitempty"`
	Fragments      int           `json:"fragments,omitempty"`
	ForceOverwrite bool          `json:"force_overwrite,omitempty"`
	Cookies        []CookieEntry `json:"cookies,omitempty"`
}

type JobSnapshot struct {
	ID          string  `json:"id"`
	Stage       string  `json:"stage"`
	Phase       string  `json:"phase,omitempty"` // "download" | "convert"
	Percent     float64 `json:"percent"`
	DLPercent   float64 `json:"dl_percent,omitempty"`
	CVPercent   float64 `json:"cv_percent,omitempty"`
	Speed       string  `json:"speed,omitempty"`
	SpeedBPS    float64 `json:"speed_bps,omitempty"`
	ETA         string  `json:"eta,omitempty"`
	Size        string  `json:"size,omitempty"`
	Downloaded  string  `json:"downloaded,omitempty"`
	StreamIndex int     `json:"stream_index,omitempty"`
	Filename    string  `json:"filename,omitempty"`
	FolderID    string  `json:"folder_id,omitempty"`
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
	Formats     []ytDLPFormat `json:"formats"`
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

type ytDLPFormat struct {
	Height         int     `json:"height"`
	Width          int     `json:"width"`
	VCodec         string  `json:"vcodec"`
	ACodec         string  `json:"acodec"`
	ABR            float64 `json:"abr"`
	TBR            float64 `json:"tbr"`
	Filesize       int64   `json:"filesize"`
	FilesizeApprox float64 `json:"filesize_approx"`
}

type QualityOption struct {
	Key       string `json:"key"`
	Label     string `json:"label"`
	Height    int    `json:"height"`
	Mode      string `json:"mode"` // "direct" | "merge" | "convert"
	SizeBytes int64  `json:"size_bytes,omitempty"`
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
	BestQuality   string          `json:"best_quality,omitempty"`
	BestMode      string          `json:"best_mode,omitempty"`
	MaxHeight     int             `json:"max_height,omitempty"`
	Qualities     []QualityOption `json:"qualities,omitempty"`
	MaxAudioKbps  int             `json:"max_audio_kbps,omitempty"`
	MaxAudioSize  int64           `json:"max_audio_size,omitempty"`
}

func resLabelFromHeight(h int) string {
	switch {
	case h >= 4000:
		return "8K"
	case h >= 2000:
		return "4K"
	case h >= 1300:
		return "2K"
	case h >= 950:
		return "FHD"
	case h >= 650:
		return "HD"
	case h >= 440:
		return "480p"
	case h >= 300:
		return "360p"
	case h > 0:
		return fmt.Sprintf("%dp", h)
	default:
		return ""
	}
}

func aspectRatioLabel(w, h int) string {
	if w <= 0 || h <= 0 {
		return ""
	}
	r := float64(w) / float64(h)
	switch {
	case r >= 2.15:
		return "21:9"
	case r >= 1.65 && r <= 1.9:
		return "16:9"
	case r >= 1.25 && r <= 1.45:
		return "4:3"
	case r >= 0.92 && r <= 1.08:
		return "1:1"
	case r >= 0.68 && r <= 0.82:
		return "3:4"
	case r >= 0.5 && r <= 0.64:
		return "9:16"
	default:
		g := gcdInt(w, h)
		if g > 0 && w/g <= 32 && h/g <= 32 {
			return fmt.Sprintf("%d:%d", w/g, h/g)
		}
		return fmt.Sprintf("%.2f:1", r)
	}
}

func gcdInt(a, b int) int {
	for b != 0 {
		a, b = b, a%b
	}
	return a
}

func fmtApproxSize(f ytDLPFormat) int64 {
	if f.Filesize > 0 {
		return f.Filesize
	}
	if f.FilesizeApprox > 0 {
		return int64(f.FilesizeApprox)
	}
	return 0
}

func buildQualityOptions(formats []ytDLPFormat) (opts []QualityOption, maxH int, bestLabel string, bestMode string) {
	hasDirect := map[int]bool{}
	hasMerge := map[int]bool{}
	bestDirectSz := map[int]int64{}
	bestMergeSz := map[int]int64{}
	var maxAudioSz int64
	rungs := []struct {
		key   string
		label string
		h     int
	}{
		{"4320p", "8K", 4320},
		{"2160p", "4K", 2160},
		{"1440p", "2K (1440p)", 1440},
		{"1080p", "FHD (1080p)", 1080},
		{"720p", "HD (720p)", 720},
		{"480p", "480p", 480},
		{"360p", "360p", 360},
	}
	for _, f := range formats {
		vc := strings.ToLower(strings.TrimSpace(f.VCodec))
		ac := strings.ToLower(strings.TrimSpace(f.ACodec))
		fsz := fmtApproxSize(f)
		if (vc == "" || vc == "none") && ac != "" && ac != "none" {
			if fsz > maxAudioSz {
				maxAudioSz = fsz
			}
			continue
		}
		if vc == "" || vc == "none" {
			continue
		}
		// Use short side so portrait reels (1080x1920) map cleanly to 1080p.
		eff := f.Height
		if f.Width > 0 && f.Height > 0 && f.Width < f.Height {
			eff = f.Width
		}
		if eff <= 0 {
			continue
		}
		if eff > maxH {
			maxH = eff
		}
		isDirect := ac != "" && ac != "none"
		for _, r := range rungs {
			if eff >= r.h-20 && eff <= r.h+20 {
				if isDirect {
					hasDirect[r.h] = true
					if fsz > bestDirectSz[r.h] {
						bestDirectSz[r.h] = fsz
					}
				} else {
					hasMerge[r.h] = true
					if fsz > bestMergeSz[r.h] {
						bestMergeSz[r.h] = fsz
					}
				}
			}
		}
	}
	if maxH <= 0 {
		return nil, 0, "", ""
	}
	for _, r := range rungs {
		if r.h > maxH+20 {
			continue
		}
		mode := "convert"
		var sz int64
		if hasDirect[r.h] {
			mode = "direct"
			sz = bestDirectSz[r.h]
		} else if hasMerge[r.h] {
			mode = "merge"
			if bestMergeSz[r.h] > 0 {
				sz = bestMergeSz[r.h] + maxAudioSz
			}
		}
		opts = append(opts, QualityOption{
			Key:       r.key,
			Label:     r.label,
			Height:    r.h,
			Mode:      mode,
			SizeBytes: sz,
		})
	}
	bestLabel = resLabelFromHeight(maxH)
	for _, o := range opts {
		if o.Mode == "direct" || o.Mode == "merge" {
			bestLabel = resLabelFromHeight(o.Height)
			bestMode = o.Mode
			break
		}
	}
	if bestMode == "" {
		bestMode = "merge"
	}
	return opts, maxH, bestLabel, bestMode
}

func buildAudioMeta(formats []ytDLPFormat) (maxAbr int, maxSz int64) {
	var audioOnlyAbr float64
	var audioOnlySz int64
	var muxedAbr float64
	for _, f := range formats {
		vc := strings.ToLower(strings.TrimSpace(f.VCodec))
		ac := strings.ToLower(strings.TrimSpace(f.ACodec))
		hasAudio := ac != "" && ac != "none"
		if !hasAudio {
			continue
		}
		isAudioOnly := vc == "" || vc == "none"
		fsz := fmtApproxSize(f)
		abr := f.ABR
		if abr <= 0 && isAudioOnly {
			abr = f.TBR
		}
		if isAudioOnly {
			if abr > audioOnlyAbr {
				audioOnlyAbr = abr
				if fsz > 0 {
					audioOnlySz = fsz
				}
			} else if fsz > audioOnlySz && abr >= audioOnlyAbr-1 {
				audioOnlySz = fsz
			}
		} else if abr > muxedAbr {
			muxedAbr = abr
		}
	}
	if audioOnlyAbr > 0 {
		maxAbr = int(audioOnlyAbr + 0.5)
		maxSz = audioOnlySz
	} else if muxedAbr > 0 {
		maxAbr = int(muxedAbr + 0.5)
	}
	return maxAbr, maxSz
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
		"--dump-single-json",
	}
	if strings.Contains(safeURL, "list=RD") && strings.Contains(safeURL, "v=") {
		cmdArgs = append(cmdArgs, "--no-playlist")
	} else {
		cmdArgs = append(cmdArgs, "--flat-playlist")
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

	// Parallel single-video format probe when watching a video inside a playlist (watch?v=...&list=PL...).
	var sWG sync.WaitGroup
	var sParsed ytDLPInfo
	var sOK bool
	isMixRD := strings.Contains(safeURL, "list=RD") && strings.Contains(safeURL, "v=")
	if !isMixRD && strings.Contains(safeURL, "list=") && strings.Contains(safeURL, "v=") {
		if u, uerr := url.Parse(safeURL); uerr == nil {
			if vid := u.Query().Get("v"); vid != "" && len(vid) <= 32 {
				singleURL := "https://www.youtube.com/watch?v=" + vid
				if strings.Contains(strings.ToLower(u.Host), "music.youtube.com") {
					singleURL = "https://music.youtube.com/watch?v=" + vid
				}
				sArgs := []string{"--ignore-config", "--no-warnings", "--skip-download", "--no-playlist", "--dump-single-json"}
				if denoPath, _ := tm.ResolveExecutable("deno"); denoPath != "" {
					sArgs = append(sArgs, "--js-runtimes", "deno:"+denoPath)
				}
				if ckPath != "" {
					sArgs = append(sArgs, "--cookies", ckPath)
				}
				sArgs = append(sArgs, "--", singleURL)
				sWG.Add(1)
				go func() {
					defer sWG.Done()
					sCtx, sCancel := context.WithTimeout(ctx, 25*time.Second)
					defer sCancel()
					sCmd := exec.CommandContext(sCtx, ytPath, sArgs...)
					if sOut, sErr := sCmd.Output(); sErr == nil {
						if json.Unmarshal(sOut, &sParsed) == nil && len(sParsed.Formats) > 0 {
							sOK = true
						}
					}
				}()
			}
		}
	}

	cmd := exec.CommandContext(runCtx, ytPath, cmdArgs...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		sWG.Wait()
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
	if len(parsed.Formats) > 0 {
		opts, maxH, bestLabel, bestMode := buildQualityOptions(parsed.Formats)
		res.Qualities = opts
		res.MaxHeight = maxH
		res.BestQuality = bestLabel
		res.BestMode = bestMode
		abr, asz := buildAudioMeta(parsed.Formats)
		res.MaxAudioKbps = abr
		res.MaxAudioSize = asz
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
		sWG.Wait()
		if len(res.Qualities) == 0 && sOK && len(sParsed.Formats) > 0 {
			opts, maxH, bestLabel, bestMode := buildQualityOptions(sParsed.Formats)
			res.Qualities = opts
			res.MaxHeight = maxH
			res.BestQuality = bestLabel
			res.BestMode = bestMode
			abr, asz := buildAudioMeta(sParsed.Formats)
			res.MaxAudioKbps = abr
			res.MaxAudioSize = asz
			if res.Duration <= 0 && sParsed.Duration > 0 {
				res.Duration = sParsed.Duration
			}
		}
	} else {
		sWG.Wait()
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

	type previewResult struct {
		streamURL string
		formatID  string
		ext       string
		protocol  string
	}
	runPreview := func(useAndroidVR bool) (previewResult, error) {
		cmdArgs := []string{
			"--ignore-config",
			"--no-warnings",
			"--no-playlist",
			// Strictly progressive browser-playable video+audio streams (avoid HLS .m3u8 / DASH manifests that trigger MEDIA_ERR_SRC_NOT_SUPPORTED).
			"-f", "18/b[ext=mp4][vcodec^=avc1][acodec!=none][protocol=https]/b[ext=mp4][vcodec^=avc1][acodec!=none][protocol=http]/b[ext=mp4][acodec!=none][vcodec!=none][protocol=https]/b[ext=mp4][acodec!=none][vcodec!=none][protocol=http]/b[ext=webm][vcodec^=vp][acodec!=none][protocol=https]/b[acodec!=none][vcodec!=none][protocol=https]",
			"--print", "%(format_id)s|%(ext)s|%(protocol)s|%(url)s",
		}
		if useAndroidVR {
			cmdArgs = append(cmdArgs, "--extractor-args", "youtube:player_client=android_vr")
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
		configureKillProcessGroup(cmd)
		var stderr bytes.Buffer
		cmd.Stderr = &stderr
		out, err := cmd.Output()
		if err != nil {
			msg := strings.TrimSpace(stderr.String())
			if msg == "" {
				msg = err.Error()
			}
			return previewResult{}, errors.New(MaskURLs(firstLine(msg)))
		}
		for _, line := range strings.Split(string(out), "\n") {
			cand := strings.TrimSpace(line)
			if cand == "" {
				continue
			}
			parts := strings.SplitN(cand, "|", 4)
			if len(parts) == 4 && (strings.HasPrefix(parts[3], "https://") || strings.HasPrefix(parts[3], "http://")) {
				u := parts[3]
				lu := strings.ToLower(u)
				lp := strings.ToLower(parts[2])
				if strings.Contains(lp, "m3u8") || strings.Contains(lp, "dash") || strings.Contains(lu, ".m3u8") {
					continue
				}
				return previewResult{
					streamURL: u,
					formatID:  parts[0],
					ext:       parts[1],
					protocol:  parts[2],
				}, nil
			}
			if strings.HasPrefix(cand, "https://") || strings.HasPrefix(cand, "http://") {
				lc := strings.ToLower(cand)
				if strings.Contains(lc, ".m3u8") {
					continue
				}
				return previewResult{streamURL: cand}, nil
			}
		}
		return previewResult{}, errors.New("no direct browser-playable preview stream available for this link")
	}

	isYT := strings.Contains(strings.ToLower(safeURL), "youtube.com") || strings.Contains(strings.ToLower(safeURL), "youtu.be")
	var pr previewResult
	if isYT {
		pr, err = runPreview(true)
		if err != nil || pr.streamURL == "" {
			pr, err = runPreview(false)
		}
	} else {
		pr, err = runPreview(false)
	}
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"stream_url": pr.streamURL,
		"format_id":  pr.formatID,
		"ext":        pr.ext,
		"protocol":   pr.protocol,
	}, nil
}

func formatFFmpegTimestamp(sec float64) string {
	total := int64(sec * 1000)
	h := total / 3600000
	m := (total % 3600000) / 60000
	s := (total % 60000) / 1000
	ms := total % 1000
	return fmt.Sprintf("%02d:%02d:%02d.%03d", h, m, s, ms)
}

func humanBytes(b float64) string {
	if b <= 0 {
		return ""
	}
	units := []string{"B", "KB", "MB", "GB"}
	i := 0
	for b >= 1000 && i < len(units)-1 {
		b /= 1000
		i++
	}
	if i == 0 {
		return fmt.Sprintf("%.0f %s", b, units[i])
	}
	return fmt.Sprintf("%.1f %s", b, units[i])
}

func humanSpeedMbps(bytesPerSec float64) string {
	if bytesPerSec <= 0 {
		return ""
	}
	mbps := (bytesPerSec * 8) / 1e6
	if mbps < 1 {
		return fmt.Sprintf("%.0f Kbps", (bytesPerSec*8)/1e3)
	}
	return fmt.Sprintf("%.1f Mbps", mbps)
}

func buildYTDLPArgs(ytArgs DownloadArgs, kind, ext, folderPath, ffDir, denoPath, ckPath, safeURL string) []string {
	frags := ytArgs.Fragments
	if frags < 1 {
		frags = 4
	}
	if frags > 8 {
		frags = 8
	}
	qTag := ""
	qNorm := strings.ToLower(strings.TrimSpace(ytArgs.Quality))
	if ytArgs.Trim != nil {
		qTag = fmt.Sprintf(" [clip %s-%s]", compactClipTime(ytArgs.Trim.Start), compactClipTime(ytArgs.Trim.End))
	} else if kind == "audio" && qNorm != "" && qNorm != "best" && qNorm != "original" && qNorm != "lossless" {
		qTag = fmt.Sprintf(" (%sk)", qNorm)
	} else if kind == "video" && qNorm != "" && qNorm != "best" && qNorm != "original" {
		switch qNorm {
		case "4320p":
			qTag = " (8K)"
		case "2160p":
			qTag = " (4K)"
		case "1440p":
			qTag = " (2K)"
		case "1080p":
			qTag = " (FHD)"
		case "720p":
			qTag = " (HD)"
		default:
			qTag = fmt.Sprintf(" (%s)", qNorm)
		}
	}
	cmdArgs := []string{
		"--ignore-config",
		"--no-color",
		"--no-warnings",
		"--no-quiet",
		"--progress",
		"--newline",
		"--continue",
		"--http-chunk-size", "10M",
		"--concurrent-fragments", strconv.Itoa(frags),
		"--windows-filenames",
		"--progress-template", "download:RCSAVER|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(progress.status)s",
		"--progress-template", "postprocess:RCSAVER_PP|%(progress.status)s|%(progress.postprocessor)s",
		"--postprocessor-args", "ffmpeg:-stats -loglevel warning",
		"--print", "after_move:RCSAVER_FILE|%(filepath)s",
		"--output", filepath.Join(folderPath, "%(title).180B"+qTag+".%(ext)s"),
	}
	if ytArgs.ForceOverwrite {
		cmdArgs = append(cmdArgs, "--force-overwrites", "--no-continue")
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
	configureKillProcessGroup(cmd)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	stderrPipe, err := cmd.StderrPipe()
	if err != nil {
		return nil, err
	}

	if err := cmd.Start(); err != nil {
		return nil, err
	}

	// Tell UI immediately that yt-dlp started resolving formats.
	stageInit := "preparing"
	if args.Trim != nil {
		stageInit = "trimming"
	}
	updateStage(fw, job, stageInit, 2)

	var (
		emitMu   sync.Mutex
		lastEmit time.Time
		errMu    sync.Mutex
		errLines []string
	)
	emitThrottled := func(force bool) {
		emitMu.Lock()
		defer emitMu.Unlock()
		if force || time.Since(lastEmit) >= 160*time.Millisecond {
			lastEmit = time.Now()
			_ = fw.Emit(job.snap.ID, "progress", job.Snapshot())
		}
	}

	clipDur := 0.0
	if args.Trim != nil && args.Trim.End > args.Trim.Start {
		clipDur = args.Trim.End - args.Trim.Start
	}
	targetDur := clipDur
	if targetDur <= 0 && args.Duration > 0 {
		targetDur = args.Duration
	}

	finalFile := ""
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		scErr := bufio.NewScanner(stderrPipe)
		scErr.Split(scanLinesCR)
		scErr.Buffer(make([]byte, 32*1024), 256*1024)
		for scErr.Scan() {
			line := strings.TrimSpace(scErr.Text())
			if line == "" {
				continue
			}
			// Parse live ffmpeg progress during direct trim OR post-processing convert/merge.
			if secs, ok := parseFFmpegSeconds(line); ok {
				pct := 0.0
				etaStr := ""
				speedStr := ""
				sizeStr := ""
				if m := reFFSpeed.FindStringSubmatch(line); len(m) == 2 && m[1] != "N/A" {
					speedStr = m[1]
				}
				if m := reFFSize.FindStringSubmatch(line); len(m) == 2 && m[1] != "N/A" {
					sizeStr = m[1]
				}
				if targetDur > 0 {
					pct = (secs / targetDur) * 100
					if pct > 99 {
						pct = 99
					}
					etaStr = fmtMMSSFloat(secs, targetDur)
				}
				job.mu.Lock()
				if clipDur > 0 && job.snap.Phase != "convert" {
					job.snap.Percent = pct
					job.snap.DLPercent = pct
					job.snap.Stage = "trimming"
					job.snap.Phase = "download"
				} else if job.snap.Phase == "convert" || job.snap.Stage == "merging" || job.snap.Stage == "extracting" || job.snap.Stage == "converting" {
					job.snap.Phase = "convert"
					job.snap.DLPercent = 100
					job.snap.Percent = pct
					job.snap.CVPercent = pct
					if job.snap.Stage == "processing" || job.snap.Stage == "downloading" {
						job.snap.Stage = "converting"
					}
				} else {
					job.snap.Stage = "processing"
				}
				job.snap.Speed = speedStr
				job.snap.ETA = etaStr
				job.snap.Size = sizeStr
				job.mu.Unlock()
				emitThrottled(false)
				continue
			}
			// Keep recent non-progress lines for error reporting.
			if !strings.HasPrefix(line, "frame=") && !strings.HasPrefix(line, "size=") {
				errMu.Lock()
				errLines = append(errLines, line)
				if len(errLines) > 20 {
					errLines = errLines[len(errLines)-20:]
				}
				errMu.Unlock()
			}
		}
	}()

	sc := bufio.NewScanner(stdout)
	sc.Split(scanLinesCR)
	sc.Buffer(make([]byte, 64*1024), 512*1024)
	streamIdx := 0

	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "RCSAVER|") {
			parts := strings.Split(line, "|")
			if len(parts) >= 7 {
				dlBytes, _ := strconv.ParseFloat(cleanPlaceholder(parts[1]), 64)
				totBytes, _ := strconv.ParseFloat(cleanPlaceholder(parts[2]), 64)
				estBytes, _ := strconv.ParseFloat(cleanPlaceholder(parts[3]), 64)
				spdBytes, _ := strconv.ParseFloat(cleanPlaceholder(parts[4]), 64)
				etaSec, _ := strconv.ParseFloat(cleanPlaceholder(parts[5]), 64)
				statusStr := strings.TrimSpace(parts[6])

				total := totBytes
				if total <= 0 {
					total = estBytes
				}
				pct := 0.0
				if total > 0 && dlBytes >= 0 {
					pct = (dlBytes / total) * 100
					if pct > 100 {
						pct = 100
					}
				}
				speed := humanSpeedMbps(spdBytes)
				eta := ""
				if etaSec > 0 {
					eta = fmt.Sprintf("%02d:%02d", int(etaSec)/60, int(etaSec)%60)
				}
				size := ""
				if total > 0 {
					size = humanBytes(total)
				}
				stage := "downloading"
				if statusStr == "finished" {
					stage = "processing"
					pct = 100
				}
				job.mu.Lock()
				if statusStr == "finished" || pct >= job.snap.DLPercent || job.snap.StreamIndex != streamIdx {
					job.snap.DLPercent = pct
				}
				if statusStr == "finished" {
					job.snap.DLPercent = 100
					job.snap.Percent = 0
					job.snap.CVPercent = 0
					job.snap.SpeedBPS = 0
					job.snap.Phase = "convert"
				} else {
					job.snap.Phase = "download"
					job.snap.Percent = pct
					job.snap.SpeedBPS = spdBytes
				}
				job.snap.Downloaded = humanBytes(dlBytes)
				job.snap.Speed = speed
				job.snap.ETA = eta
				job.snap.Size = size
				job.snap.Stage = stage
				if streamIdx > 0 {
					job.snap.StreamIndex = streamIdx
				}
				job.mu.Unlock()
				emitThrottled(stage == "processing")
			}
		} else if m := reYTPct.FindStringSubmatch(line); len(m) == 2 {
			pct, _ := strconv.ParseFloat(m[1], 64)
			speed := ""
			eta := ""
			size := ""
			if ms := reYTSpeed.FindStringSubmatch(line); len(ms) == 2 {
				speed = ms[1]
			}
			if me := reYTETA.FindStringSubmatch(line); len(me) == 2 {
				eta = me[1]
			}
			if mz := reYTSize.FindStringSubmatch(line); len(mz) == 2 {
				size = mz[1]
			}
			job.mu.Lock()
			job.snap.Percent = pct
			job.snap.DLPercent = pct
			job.snap.Phase = "download"
			job.snap.Speed = speed
			job.snap.ETA = eta
			job.snap.Size = size
			job.snap.Stage = "downloading"
			if streamIdx > 0 {
				job.snap.StreamIndex = streamIdx
			}
			job.mu.Unlock()
			emitThrottled(false)
		} else if strings.HasPrefix(line, "RCSAVER_PP|") {
			parts := strings.Split(line, "|")
			ppStatus := ""
			ppName := ""
			if len(parts) >= 2 {
				ppStatus = strings.ToLower(strings.TrimSpace(parts[1]))
			}
			if len(parts) >= 3 {
				ppName = strings.ToLower(strings.TrimSpace(parts[2]))
			}
			stage := "converting"
			if strings.Contains(ppName, "merger") || strings.Contains(ppName, "fixup") {
				stage = "merging"
			} else if strings.Contains(ppName, "extractaudio") {
				stage = "extracting"
			} else if strings.Contains(ppName, "embed") {
				stage = "finishing"
			}
			job.mu.Lock()
			job.snap.Phase = "convert"
			job.snap.DLPercent = 100
			job.snap.SpeedBPS = 0
			job.snap.Stage = stage
			if ppStatus == "finished" {
				job.snap.CVPercent = 100
				job.snap.Percent = 100
			}
			job.mu.Unlock()
			emitThrottled(true)
		} else if strings.HasPrefix(line, "RCSAVER_FILE|") {
			p := strings.TrimPrefix(line, "RCSAVER_FILE|")
			finalFile = filepath.Base(p)
			job.mu.Lock()
			job.snap.Filename = finalFile
			job.mu.Unlock()
		} else if strings.Contains(line, "[Merger]") || strings.Contains(line, "[Fixup") {
			updateStagePhase(fw, job, "merging", "convert", 0)
		} else if strings.Contains(line, "[ExtractAudio]") {
			updateStagePhase(fw, job, "extracting", "convert", 0)
		} else if strings.Contains(line, "[EmbedThumbnail]") || strings.Contains(line, "[EmbedSubtitle]") {
			updateStagePhase(fw, job, "finishing", "convert", 90)
		} else if strings.Contains(line, "[download] Destination:") {
			streamIdx++
			job.mu.Lock()
			job.snap.StreamIndex = streamIdx
			job.snap.Phase = "download"
			job.snap.Percent = 0
			job.snap.Speed = ""
			job.snap.SpeedBPS = 0
			job.snap.ETA = ""
			job.mu.Unlock()
			if args.Trim != nil {
				updateStagePhase(fw, job, "trimming", "download", 1)
			} else {
				updateStagePhase(fw, job, "downloading", "download", 1)
			}
		}
	}

	wg.Wait()
	waitErr := cmd.Wait()
	if ctx.Err() != nil {
		return nil, errors.New("cancelled by user")
	}
	if waitErr != nil {
		errMu.Lock()
		msg := firstLine(strings.TrimSpace(strings.Join(errLines, "\n")))
		errMu.Unlock()
		if msg == "" {
			msg = waitErr.Error()
		}
		cfg.Log("error", "download failed: "+msg)
		return nil, errors.New(MaskURLs(msg))
	}
	var sizeBytes int64
	var resolution string
	var aspectRatio string
	var durationSec float64
	var thumbData string
	var meta probedDetails
	if finalFile != "" {
		fullPath := filepath.Join(folder.Path, finalFile)
		if info, serr := os.Stat(fullPath); serr == nil {
			sizeBytes = info.Size()
		}
		ffPath, _ := tm.ResolveExecutable("ffmpeg")
		fpPath := siblingFFprobe(ffPath)
		durationSec = probeMediaDuration(ctx, fpPath, fullPath)
		if kind == "video" {
			actualW, actualH := probeVideoDims(ctx, fpPath, fullPath)
			actualEff := actualH
			if actualW > 0 && actualH > 0 && actualW < actualH {
				actualEff = actualW
			}
			// If user chose a specific smaller resolution that wasn't available natively, resize with FFmpeg.
			qKey := strings.ToLower(strings.TrimSpace(args.Quality))
			targetH := allowedVideoQualities[qKey]
			if ffPath != "" && targetH > 0 && actualEff > targetH+40 {
				updateStagePhase(fw, job, "converting", "convert", 10)
				tmpOut := fullPath + ".rcresize." + ext
				scaleExpr := fmt.Sprintf("scale=-2:%d", targetH)
				if actualW > 0 && actualH > 0 && actualW < actualH {
					scaleExpr = fmt.Sprintf("scale=%d:-2", targetH)
				}
				ffArgs := []string{"-y", "-i", fullPath, "-vf", scaleExpr, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "copy", tmpOut}
				if ext == "webm" {
					ffArgs = []string{"-y", "-i", fullPath, "-vf", scaleExpr, "-c:v", "libvpx-vp9", "-crf", "32", "-b:v", "0", "-c:a", "copy", tmpOut}
				}
				rCmd := exec.CommandContext(ctx, ffPath, ffArgs...)
				if rErr := rCmd.Run(); rErr == nil {
					if err := os.Rename(tmpOut, fullPath); err == nil {
						if info, serr := os.Stat(fullPath); serr == nil {
							sizeBytes = info.Size()
						}
						if nw, nh := probeVideoDims(ctx, fpPath, fullPath); nw > 0 && nh > 0 {
							actualW, actualH = nw, nh
						}
						actualEff = targetH
					} else {
						_ = os.Remove(tmpOut)
					}
				} else {
					_ = os.Remove(tmpOut)
				}
			}
			resolution = resLabelFromHeight(actualEff)
			aspectRatio = aspectRatioLabel(actualW, actualH)
			thumbData = extractMiniThumb(ctx, ffPath, fullPath, durationSec)
		}
		meta = probeMediaDetails(ctx, fpPath, fullPath)
	}
	return map[string]any{
		"file":           finalFile,
		"folder_id":      folder.ID,
		"folder_label":   folder.Label,
		"size_bytes":     sizeBytes,
		"resolution":     resolution,
		"aspect_ratio":   aspectRatio,
		"duration_sec":   durationSec,
		"thumbnail_data": thumbData,
		"video_codec":    meta.VideoCodec,
		"video_bitrate":  meta.VideoBitrate,
		"audio_codec":    meta.AudioCodec,
		"audio_bitrate":  meta.AudioBitrate,
		"fps":            meta.FPS,
	}, nil
}

type probedDetails struct {
	VideoCodec   string
	VideoBitrate string
	AudioCodec   string
	AudioBitrate string
	FPS          string
}

func formatBitrateStr(bps int64) string {
	if bps <= 0 {
		return ""
	}
	if bps >= 1_000_000 {
		return fmt.Sprintf("%.1f Mbps", float64(bps)/1_000_000.0)
	}
	return fmt.Sprintf("%d kbps", (bps+500)/1000)
}

func probeMediaDetails(ctx context.Context, fpPath, filePath string) probedDetails {
	var out probedDetails
	if fpPath == "" || filePath == "" {
		return out
	}
	pCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	cmd := exec.CommandContext(pCtx, fpPath, "-v", "error", "-print_format", "json", "-show_streams", "-show_format", filePath)
	raw, err := cmd.Output()
	if err != nil {
		return out
	}
	var parsed struct {
		Streams []struct {
			CodecType    string `json:"codec_type"`
			CodecName    string `json:"codec_name"`
			BitRate      string `json:"bit_rate"`
			AvgFrameRate string `json:"avg_frame_rate"`
		} `json:"streams"`
		Format struct {
			BitRate string `json:"bit_rate"`
		} `json:"format"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return out
	}
	for _, s := range parsed.Streams {
		br, _ := strconv.ParseInt(strings.TrimSpace(s.BitRate), 10, 64)
		if s.CodecType == "video" && out.VideoCodec == "" {
			out.VideoCodec = strings.ToUpper(strings.TrimSpace(s.CodecName))
			if br > 0 {
				out.VideoBitrate = formatBitrateStr(br)
			}
			if parts := strings.Split(s.AvgFrameRate, "/"); len(parts) == 2 {
				num, _ := strconv.ParseFloat(parts[0], 64)
				den, _ := strconv.ParseFloat(parts[1], 64)
				if den > 0 && num > 0 {
					f := num / den
					if f >= 1 && f <= 240 {
						out.FPS = fmt.Sprintf("%.0f fps", f)
					}
				}
			}
		} else if s.CodecType == "audio" && out.AudioCodec == "" {
			out.AudioCodec = strings.ToUpper(strings.TrimSpace(s.CodecName))
			if br > 0 {
				out.AudioBitrate = formatBitrateStr(br)
			}
		}
	}
	if out.VideoBitrate == "" && out.AudioBitrate == "" && parsed.Format.BitRate != "" {
		if fbr, err := strconv.ParseInt(strings.TrimSpace(parsed.Format.BitRate), 10, 64); err == nil && fbr > 0 {
			if out.VideoCodec != "" {
				out.VideoBitrate = formatBitrateStr(fbr)
			} else {
				out.AudioBitrate = formatBitrateStr(fbr)
			}
		}
	}
	return out
}

func probeMediaDuration(ctx context.Context, fpPath, filePath string) float64 {
	if fpPath == "" || filePath == "" {
		return 0
	}
	pCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	cmd := exec.CommandContext(pCtx, fpPath, "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath)
	out, err := cmd.Output()
	if err != nil {
		return 0
	}
	v, err := strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
	if err != nil || v <= 0 {
		return 0
	}
	return v
}

func extractMiniThumb(ctx context.Context, ffPath, filePath string, dur float64) string {
	if ffPath == "" || filePath == "" {
		return ""
	}
	seek := "1"
	if dur > 0 && dur < 1.5 {
		seek = "0"
	}
	pCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(pCtx, ffPath, "-v", "error", "-ss", seek, "-i", filePath, "-frames:v", "1", "-vf", "scale=160:-2", "-q:v", "9", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1")
	out, err := cmd.Output()
	if err != nil || len(out) == 0 || len(out) > 24*1024 {
		return ""
	}
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(out)
}

func siblingFFprobe(ffPath string) string {
	if ffPath == "" {
		return ""
	}
	dir := filepath.Dir(ffPath)
	name := "ffprobe"
	if strings.HasSuffix(strings.ToLower(ffPath), ".exe") {
		name = "ffprobe.exe"
	}
	cand := filepath.Join(dir, name)
	if st, err := os.Stat(cand); err == nil && !st.IsDir() {
		return cand
	}
	if p, err := exec.LookPath(name); err == nil {
		return p
	}
	return ""
}

func probeVideoDims(ctx context.Context, fpPath, filePath string) (int, int) {
	if fpPath == "" || filePath == "" {
		return 0, 0
	}
	pCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	cmd := exec.CommandContext(pCtx, fpPath, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", filePath)
	out, err := cmd.Output()
	if err != nil {
		return 0, 0
	}
	parts := strings.Split(strings.TrimSpace(string(out)), "x")
	if len(parts) != 2 {
		return 0, 0
	}
	w, _ := strconv.Atoi(strings.TrimSpace(parts[0]))
	h, _ := strconv.Atoi(strings.TrimSpace(parts[1]))
	return w, h
}

func fmtMMSSFloat(cur, total float64) string {
	return fmt.Sprintf("%02d:%02d/%02d:%02d", int(cur)/60, int(cur)%60, int(total)/60, int(total)%60)
}

func compactClipTime(sec float64) string {
	s := int(sec + 0.5)
	if s < 0 {
		s = 0
	}
	return fmt.Sprintf("%02dm%02ds", s/60, s%60)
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
	configureKillProcessGroup(cmd)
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
	updateStagePhase(fw, job, stage, "", pct)
}

func updateStagePhase(fw *FrameWriter, job *ActiveJob, stage, phase string, pct float64) {
	job.mu.Lock()
	job.snap.Stage = stage
	if phase != "" {
		job.snap.Phase = phase
		if phase == "convert" {
			job.snap.DLPercent = 100
			job.snap.CVPercent = pct
			job.snap.SpeedBPS = 0
		}
	}
	if phase == "convert" || pct > job.snap.Percent {
		job.snap.Percent = pct
	}
	job.mu.Unlock()
	_ = fw.Emit(job.snap.ID, "progress", job.Snapshot())
}

func runMergeClips(ctx context.Context, ffPath string, folder FolderEntry, inPath, base, ext, mode, quality string, clips []TrimSpec, fw *FrameWriter, job *ActiveJob) (map[string]any, error) {
	tmpDir, err := os.MkdirTemp("", "rc-saver-merge-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmpDir)

	q := strings.ToLower(strings.TrimSpace(quality))
	isAudioOnly := mode == "a" || allowedFormats[ext] == "audio"
	listLines := make([]string, 0, len(clips))
	for i, c := range clips {
		partPath := filepath.Join(tmpDir, fmt.Sprintf("part_%03d.%s", i, ext))
		cArgs := []string{
			"-y",
			"-ss", formatFFmpegTimestamp(c.Start),
			"-to", formatFFmpegTimestamp(c.End),
			"-i", inPath,
		}
		if isAudioOnly {
			cArgs = append(cArgs, "-vn")
			if q == "320" || q == "256" || q == "192" || q == "128" || q == "96" || q == "64" {
				cArgs = append(cArgs, "-b:a", q+"k")
			}
		} else {
			if mode == "v" {
				cArgs = append(cArgs, "-an")
			}
			switch q {
			case "1080p":
				cArgs = append(cArgs, "-vf", "scale=-2:1080")
			case "720p":
				cArgs = append(cArgs, "-vf", "scale=-2:720")
			case "480p":
				cArgs = append(cArgs, "-vf", "scale=-2:480")
			case "360p":
				cArgs = append(cArgs, "-vf", "scale=-2:360")
			}
		}
		cArgs = append(cArgs, partPath)
		pct := float64(i) / float64(len(clips)+1) * 90.0
		if pct < 5 {
			pct = 5
		}
		updateStagePhase(fw, job, "merging", "convert", pct)
		cmd := exec.CommandContext(ctx, ffPath, cArgs...)
		configureKillProcessGroup(cmd)
		if out, err := cmd.CombinedOutput(); err != nil {
			if ctx.Err() != nil {
				return nil, fmt.Errorf("%s: cancelled", ErrCancelled)
			}
			return nil, errors.New(MaskURLs(firstLine(string(out))))
		}
		escaped := strings.ReplaceAll(partPath, "'", "'\\''")
		listLines = append(listLines, fmt.Sprintf("file '%s'", escaped))
	}

	listPath := filepath.Join(tmpDir, "concat.txt")
	if err := os.WriteFile(listPath, []byte(strings.Join(listLines, "\n")+"\n"), 0600); err != nil {
		return nil, err
	}
	outPath := uniqueOutputPath(filepath.Join(folder.Path, fmt.Sprintf("%s_merged_%dclips.%s", base, len(clips), ext)))
	updateStagePhase(fw, job, "merging", "convert", 92)
	mCmd := exec.CommandContext(ctx, ffPath, "-y", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", outPath)
	configureKillProcessGroup(mCmd)
	if out, err := mCmd.CombinedOutput(); err != nil {
		if ctx.Err() != nil {
			return nil, fmt.Errorf("%s: cancelled", ErrCancelled)
		}
		return nil, errors.New(MaskURLs(firstLine(string(out))))
	}
	st, err := os.Stat(outPath)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"file":         filepath.Base(outPath),
		"folder_id":    folder.ID,
		"folder_label": folder.Label,
		"size_bytes":   st.Size(),
	}, nil
}

// ConvertFileArgs describes an offline trim/convert operation on an already-saved file inside a registered folder.
type ConvertFileArgs struct {
	FolderID  string         `json:"folder_id"`
	File      string         `json:"file,omitempty"`
	FileID    string         `json:"file_id,omitempty"`
	Mode      string         `json:"mode"` // "va" (video+audio) | "a" (audio only) | "v" (video no audio)
	Format    string         `json:"format"`
	Quality   string         `json:"quality,omitempty"`
	Trim      *TrimSpec      `json:"trim,omitempty"`
	Clips     []TrimSpec     `json:"clips,omitempty"`
	Merge     bool           `json:"merge,omitempty"`
	EditParts []EditPartSpec `json:"edit_parts,omitempty"`
}

func RunConvertFile(ctx context.Context, cfg *ConfigStore, tm *ToolManager, fw *FrameWriter, job *ActiveJob, args ConvertFileArgs) (map[string]any, error) {
	folder, ok := cfg.ResolveFolder(args.FolderID)
	if !ok {
		return nil, fmt.Errorf("%s: unknown save folder", ErrFolderDenied)
	}
	var inPath string
	var err error
	if strings.TrimSpace(args.FileID) != "" {
		fPath, fok := cfg.ResolveFile(args.FileID)
		if !fok {
			return nil, fmt.Errorf("%s: unknown or missing local file", ErrFileDenied)
		}
		inPath = fPath
	} else {
		inPath, err = ResolveSafeChild(folder.Path, args.File, true)
		if err != nil {
			return nil, fmt.Errorf("%s: %s", ErrFileDenied, err.Error())
		}
	}
	kind, ext, err := ValidateFormat(args.Format)
	if err != nil {
		return nil, err
	}
	if err := ValidateTrim(args.Trim); err != nil {
		return nil, err
	}
	ffPath, _ := tm.ResolveExecutable("ffmpeg")
	if ffPath == "" {
		return nil, fmt.Errorf("%s: ffmpeg is missing", ErrToolsMissing)
	}

	mode := strings.ToLower(strings.TrimSpace(args.Mode))
	if mode == "" {
		if kind == "audio" {
			mode = "a"
		} else {
			mode = "va"
		}
	}
	base := strings.TrimSuffix(filepath.Base(inPath), filepath.Ext(inPath))
	if len(args.EditParts) > 0 {
		return runEditFullVideo(ctx, cfg, tm, ffPath, folder, inPath, base, ext, mode, args.Quality, args.EditParts, fw, job)
	}
	if args.Merge && len(args.Clips) >= 2 {
		if len(args.Clips) > 50 {
			return nil, fmt.Errorf("%s: too many clips to merge (max 50)", ErrBadArgs)
		}
		for i := range args.Clips {
			if err := ValidateTrim(&args.Clips[i]); err != nil {
				return nil, err
			}
		}
		return runMergeClips(ctx, ffPath, folder, inPath, base, ext, mode, args.Quality, args.Clips, fw, job)
	}
	tag := "_converted"
	if args.Trim != nil {
		tag = fmt.Sprintf("_clip_%s-%s", compactClipTime(args.Trim.Start), compactClipTime(args.Trim.End))
	} else if q := strings.ToLower(strings.TrimSpace(args.Quality)); q != "" && q != "original" && q != "lossless" && q != "best" {
		tag = "_" + q
	}
	outPath := uniqueOutputPath(filepath.Join(folder.Path, fmt.Sprintf("%s%s.%s", base, tag, ext)))

	cmdArgs := []string{"-y"}
	if args.Trim != nil {
		cmdArgs = append(cmdArgs, "-ss", formatFFmpegTimestamp(args.Trim.Start), "-to", formatFFmpegTimestamp(args.Trim.End))
	}
	cmdArgs = append(cmdArgs, "-i", inPath)
	q := strings.ToLower(strings.TrimSpace(args.Quality))

	if mode == "a" || kind == "audio" {
		cmdArgs = append(cmdArgs, "-vn")
		if q == "320" || q == "256" || q == "192" || q == "128" || q == "96" || q == "64" {
			cmdArgs = append(cmdArgs, "-b:a", q+"k")
		}
	} else {
		if mode == "v" {
			cmdArgs = append(cmdArgs, "-an")
		}
		switch q {
		case "1080p":
			cmdArgs = append(cmdArgs, "-vf", "scale=-2:1080")
		case "720p":
			cmdArgs = append(cmdArgs, "-vf", "scale=-2:720")
		case "480p":
			cmdArgs = append(cmdArgs, "-vf", "scale=-2:480")
		case "360p":
			cmdArgs = append(cmdArgs, "-vf", "scale=-2:360")
		}
	}
	cmdArgs = append(cmdArgs, outPath)

	updateStagePhase(fw, job, "merging", "convert", 5)
	cmd := exec.CommandContext(ctx, ffPath, cmdArgs...)
	configureKillProcessGroup(cmd)
	stderrPipe, err := cmd.StderrPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	clipDur := 0.0
	if args.Trim != nil {
		clipDur = args.Trim.End - args.Trim.Start
	}
	sc := bufio.NewScanner(stderrPipe)
	sc.Split(scanLinesCR)
	var errLines []string
	lastEmit := time.Time{}
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if secs, ok := parseFFmpegSeconds(line); ok {
			pct := 50.0
			if clipDur > 0 {
				pct = (secs / clipDur) * 100
				if pct > 99 {
					pct = 99
				}
			}
			spd := ""
			if m := reFFSpeed.FindStringSubmatch(line); len(m) == 2 && m[1] != "N/A" {
				spd = m[1]
			}
			job.mu.Lock()
			job.snap.Stage = "converting"
			job.snap.Phase = "convert"
			job.snap.DLPercent = 100
			job.snap.CVPercent = pct
			job.snap.Percent = pct
			job.snap.Speed = spd
			job.mu.Unlock()
			if time.Since(lastEmit) >= 180*time.Millisecond {
				lastEmit = time.Now()
				_ = fw.Emit(job.snap.ID, "progress", job.Snapshot())
			}
		} else if line != "" {
			errLines = append(errLines, line)
			if len(errLines) > 15 {
				errLines = errLines[len(errLines)-15:]
			}
		}
	}
	if err := cmd.Wait(); err != nil {
		_ = os.Remove(outPath)
		if ctx.Err() != nil {
			return nil, errors.New("cancelled by user")
		}
		return nil, errors.New(firstLine(strings.Join(errLines, "\n")))
	}
	var sizeBytes int64
	if info, serr := os.Stat(outPath); serr == nil {
		sizeBytes = info.Size()
	}
	return map[string]any{
		"file":         filepath.Base(outPath),
		"folder_id":    folder.ID,
		"folder_label": folder.Label,
		"size_bytes":   sizeBytes,
	}, nil
}

func cleanPlaceholder(s string) string {
	s = strings.TrimSpace(s)
	if s == "" || s == "NA" || s == "None" || s == "Unknown" || strings.HasPrefix(s, "Unknown ") {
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
