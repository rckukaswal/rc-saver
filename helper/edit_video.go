package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// EditAudioTrack defines a background music track mixed onto a marked video part.
type EditAudioTrack struct {
	FileID  string  `json:"file_id"`
	Name    string  `json:"name,omitempty"`
	Volume  float64 `json:"volume"`             // 0..150 (%)
	From    float64 `json:"from"`               // track trim start (s)
	To      float64 `json:"to,omitempty"`       // track trim end (s), 0 = full
	Offset  float64 `json:"offset,omitempty"`   // enter at relative to part start (s)
	FadeIn  float64 `json:"fade_in,omitempty"`  // seconds (0..10)
	FadeOut float64 `json:"fade_out,omitempty"` // seconds (0..10)
	Speed   float64 `json:"speed,omitempty"`    // 0.5..2.0
	Loop    bool    `json:"loop,omitempty"`
}

// EditInsertSpec defines a video or image clip inserted before/replace/after a marked part, or overlaid (PiP).
type EditInsertSpec struct {
	FileID         string  `json:"file_id"`
	Name           string  `json:"name,omitempty"`
	IsImage        bool    `json:"is_image,omitempty"`
	Place          string  `json:"place"` // "before" | "replace" | "after" | "overlay"
	From           float64 `json:"from,omitempty"`
	To             float64 `json:"to,omitempty"`
	Duration       float64 `json:"duration,omitempty"`
	Volume         float64 `json:"volume"`
	Speed          float64 `json:"speed,omitempty"`
	OverlayPos     string  `json:"overlay_pos,omitempty"`     // "tl" | "tr" | "bl" | "br" | "center"
	OverlaySize    float64 `json:"overlay_size,omitempty"`    // 10..80 (% width of main video)
	OverlayOpacity float64 `json:"overlay_opacity,omitempty"` // 0.1..1.0
}

// EditPartSpec describes one marked range inside Edit Full Video mode.
type EditPartSpec struct {
	Start          float64          `json:"start"`
	End            float64          `json:"end"`
	Remove         bool             `json:"remove,omitempty"`
	Speed          float64          `json:"speed,omitempty"` // 0.5..2.0
	OriginalVolume *float64         `json:"original_volume,omitempty"`
	AudioTracks    []EditAudioTrack `json:"audio_tracks,omitempty"`
	Inserts        []EditInsertSpec `json:"inserts,omitempty"`
}

func isValidSpeed(sp float64) bool {
	if sp == 0 {
		return true
	}
	return !math.IsNaN(sp) && !math.IsInf(sp, 0) && sp >= 0.5 && sp <= 2.0
}

// ValidateEditParts checks bounds, non-overlap, and opaque file_id format for all edit parts.
func ValidateEditParts(parts []EditPartSpec) error {
	if len(parts) == 0 {
		return errors.New("at least one edit part is required")
	}
	if len(parts) > 30 {
		return errors.New("too many edit parts (max 30)")
	}
	sorted := make([]EditPartSpec, len(parts))
	copy(sorted, parts)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].Start < sorted[j].Start })

	for i, p := range sorted {
		if math.IsNaN(p.Start) || math.IsNaN(p.End) || math.IsInf(p.Start, 0) || math.IsInf(p.End, 0) {
			return errors.New("invalid part timestamp")
		}
		if p.Start < 0 || p.End <= p.Start {
			return errors.New("part end must be greater than start")
		}
		if i > 0 && p.Start < sorted[i-1].End-0.05 {
			return errors.New("edit parts must not overlap")
		}
		if !isValidSpeed(p.Speed) {
			return errors.New("part speed must be between 0.5x and 2.0x")
		}
		if p.OriginalVolume != nil {
			ov := *p.OriginalVolume
			if math.IsNaN(ov) || ov < 0 || ov > 150 {
				return errors.New("original volume must be between 0 and 150")
			}
		}
		if len(p.AudioTracks) > 8 {
			return errors.New("too many audio tracks on one part (max 8)")
		}
		for _, t := range p.AudioTracks {
			if err := ValidateID(t.FileID); err != nil {
				return errors.New("invalid audio track file_id")
			}
			if math.IsNaN(t.Volume) || t.Volume < 0 || t.Volume > 150 {
				return errors.New("audio track volume must be between 0 and 150")
			}
			if !isValidSpeed(t.Speed) {
				return errors.New("audio track speed must be between 0.5x and 2.0x")
			}
			if t.From < 0 || (t.To > 0 && t.To <= t.From) {
				return errors.New("invalid audio track trim range")
			}
			if t.FadeIn < 0 || t.FadeIn > 10 || t.FadeOut < 0 || t.FadeOut > 10 {
				return errors.New("fade duration must be between 0 and 10 seconds")
			}
		}
		if len(p.Inserts) > 8 {
			return errors.New("too many inserted clips on one part (max 8)")
		}
		for _, ins := range p.Inserts {
			if err := ValidateID(ins.FileID); err != nil {
				return errors.New("invalid inserted clip file_id")
			}
			switch strings.ToLower(strings.TrimSpace(ins.Place)) {
			case "before", "replace", "after", "overlay":
			default:
				return errors.New("insert place must be before, replace, after, or overlay")
			}
			if ins.OverlaySize != 0 && (ins.OverlaySize < 10 || ins.OverlaySize > 80) {
				return errors.New("overlay size must be between 10 and 80")
			}
			if ins.OverlayOpacity != 0 && (ins.OverlayOpacity < 0.1 || ins.OverlayOpacity > 1.0) {
				return errors.New("overlay opacity must be between 0.1 and 1.0")
			}
			if math.IsNaN(ins.Volume) || ins.Volume < 0 || ins.Volume > 150 {
				return errors.New("insert volume must be between 0 and 150")
			}
			if !isValidSpeed(ins.Speed) {
				return errors.New("insert speed must be between 0.5x and 2.0x")
			}
			if ins.IsImage && (ins.Duration < 0 || ins.Duration > 60) {
				return errors.New("image duration must be between 1 and 60 seconds")
			}
			if !ins.IsImage && (ins.From < 0 || (ins.To > 0 && ins.To <= ins.From)) {
				return errors.New("invalid inserted clip trim range")
			}
		}
	}
	return nil
}

type probeInfo struct {
	Duration float64
	Width    int
	Height   int
	FPS      int
	HasAudio bool
}

func probeMedia(ctx context.Context, tm *ToolManager, path string) probeInfo {
	info := probeInfo{Width: 1280, Height: 720, FPS: 30, HasAudio: true}
	fpPath, _ := tm.ResolveExecutable("ffprobe")
	if fpPath == "" {
		return info
	}
	cmd := exec.CommandContext(ctx, fpPath, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", path)
	configureKillProcessGroup(cmd)
	out, err := cmd.Output()
	if err != nil {
		return info
	}
	var parsed struct {
		Format struct {
			Duration string `json:"duration"`
		} `json:"format"`
		Streams []struct {
			CodecType  string `json:"codec_type"`
			Width      int    `json:"width"`
			Height     int    `json:"height"`
			RFrameRate string `json:"r_frame_rate"`
		} `json:"streams"`
	}
	if err := json.Unmarshal(out, &parsed); err != nil {
		return info
	}
	if d, err := strconv.ParseFloat(parsed.Format.Duration, 64); err == nil && d > 0 {
		info.Duration = d
	}
	hasAud := false
	for _, st := range parsed.Streams {
		if st.CodecType == "video" && st.Width > 0 && st.Height > 0 {
			info.Width = st.Width
			info.Height = st.Height
			if fr := strings.SplitN(st.RFrameRate, "/", 2); len(fr) == 2 {
				num, _ := strconv.ParseFloat(fr[0], 64)
				den, _ := strconv.ParseFloat(fr[1], 64)
				if den > 0 && num/den >= 10 && num/den <= 120 {
					info.FPS = int(math.Round(num / den))
				}
			}
		} else if st.CodecType == "audio" {
			hasAud = true
		}
	}
	info.HasAudio = hasAud
	return info
}

func runEditFullVideo(ctx context.Context, cfg *ConfigStore, tm *ToolManager, ffPath string, folder FolderEntry, inPath, base, ext, mode, quality string, parts []EditPartSpec, fw *FrameWriter, job *ActiveJob) (map[string]any, error) {
	if err := ValidateEditParts(parts); err != nil {
		return nil, fmt.Errorf("%s: %s", ErrBadArgs, err.Error())
	}
	meta := probeMedia(ctx, tm, inPath)
	if meta.Duration <= 0 {
		return nil, errors.New("could not read main video duration")
	}

	// Ensure even dimensions for libx264 yuv420p.
	w := meta.Width
	h := meta.Height
	if w%2 != 0 {
		w--
	}
	if h%2 != 0 {
		h--
	}
	if w < 16 {
		w = 1280
	}
	if h < 16 {
		h = 720
	}
	fps := meta.FPS
	if fps < 15 || fps > 60 {
		fps = 30
	}

	sorted := make([]EditPartSpec, len(parts))
	copy(sorted, parts)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].Start < sorted[j].Start })

	tmpDir, err := os.MkdirTemp("", "rc-saver-edit-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmpDir)

	var segPaths []string
	segIdx := 0
	nextSeg := func() string {
		p := filepath.Join(tmpDir, fmt.Sprintf("seg_%03d.mp4", segIdx))
		segIdx++
		return p
	}
	scaleFilter := fmt.Sprintf("scale=%d:%d:force_original_aspect_ratio=decrease,pad=%d:%d:(ow-iw)/2:(oh-ih)/2,fps=%d,format=yuv420p", w, h, w, h, fps)

	renderMainSlice := func(start, end, speed float64, origVolPct float64, audioTracks []EditAudioTrack, overlays []EditInsertSpec) error {
		if end <= start+0.02 {
			return nil
		}
		if speed <= 0 {
			speed = 1.0
		}
		segOut := nextSeg()
		rawLen := end - start
		outLen := rawLen / speed
		cmdArgs := []string{"-y", "-ss", formatFFmpegTimestamp(start), "-to", formatFFmpegTimestamp(end), "-i", inPath}

		var filterParts []string
		curV := "[vbase]"
		if math.Abs(speed-1.0) > 0.01 {
			filterParts = append(filterParts, fmt.Sprintf("[0:v]%s,setpts=%.4f*PTS%s", scaleFilter, 1.0/speed, curV))
		} else {
			filterParts = append(filterParts, fmt.Sprintf("[0:v]%s%s", scaleFilter, curV))
		}

		var mixLabels []string
		if meta.HasAudio && origVolPct > 0.5 {
			af := fmt.Sprintf("volume=%.3f", origVolPct/100.0)
			if math.Abs(speed-1.0) > 0.01 {
				af = fmt.Sprintf("atempo=%.3f,%s", speed, af)
			}
			filterParts = append(filterParts, fmt.Sprintf("[0:a]aformat=sample_rates=44100:channel_layouts=stereo,%s[aorig]", af))
			mixLabels = append(mixLabels, "[aorig]")
		}

		nextInIdx := 1
		for ti, tr := range audioTracks {
			tPath, ok := cfg.ResolveFile(tr.FileID)
			if !ok {
				return fmt.Errorf("%s: added audio file not found", ErrFileDenied)
			}
			inIdx := nextInIdx
			nextInIdx++
			if tr.Loop {
				cmdArgs = append(cmdArgs, "-stream_loop", "-1")
			}
			cmdArgs = append(cmdArgs, "-i", tPath)
			trSp := tr.Speed
			if trSp <= 0 {
				trSp = 1.0
			}
			var af []string
			af = append(af, "aformat=sample_rates=44100:channel_layouts=stereo")
			if tr.From > 0 || tr.To > tr.From {
				if tr.To > tr.From {
					af = append(af, fmt.Sprintf("atrim=start=%.3f:end=%.3f,asetpts=PTS-STARTPTS", tr.From, tr.To))
				} else {
					af = append(af, fmt.Sprintf("atrim=start=%.3f,asetpts=PTS-STARTPTS", tr.From))
				}
			}
			if math.Abs(trSp-1.0) > 0.01 {
				af = append(af, fmt.Sprintf("atempo=%.3f", trSp))
			}
			if tr.FadeIn > 0 {
				af = append(af, fmt.Sprintf("afade=t=in:st=0:d=%.3f", math.Min(tr.FadeIn, outLen)))
			}
			if tr.FadeOut > 0 && outLen > tr.FadeOut {
				af = append(af, fmt.Sprintf("afade=t=out:st=%.3f:d=%.3f", math.Max(0, outLen-tr.FadeOut), tr.FadeOut))
			}
			if tr.Offset > 0 {
				ms := int(math.Round(tr.Offset * 1000))
				af = append(af, fmt.Sprintf("adelay=%d|%d", ms, ms))
			}
			af = append(af, fmt.Sprintf("volume=%.3f", tr.Volume/100.0))
			lbl := fmt.Sprintf("[at%d]", ti)
			filterParts = append(filterParts, fmt.Sprintf("[%d:a]%s%s", inIdx, strings.Join(af, ","), lbl))
			mixLabels = append(mixLabels, lbl)
		}

		for oi, ov := range overlays {
			oPath, ok := cfg.ResolveFile(ov.FileID)
			if !ok {
				return fmt.Errorf("%s: overlay file not found", ErrFileDenied)
			}
			inIdx := nextInIdx
			nextInIdx++
			if ov.IsImage {
				cmdArgs = append(cmdArgs, "-loop", "1", "-t", formatFFmpegTimestamp(outLen), "-i", oPath)
			} else {
				if ov.From > 0 {
					cmdArgs = append(cmdArgs, "-ss", formatFFmpegTimestamp(ov.From))
				}
				if ov.To > ov.From {
					cmdArgs = append(cmdArgs, "-to", formatFFmpegTimestamp(ov.To))
				}
				cmdArgs = append(cmdArgs, "-i", oPath)
			}
			szPct := ov.OverlaySize
			if szPct <= 0 {
				szPct = 28
			}
			op := ov.OverlayOpacity
			if op <= 0 {
				op = 1.0
			}
			ow := int(math.Round(float64(w) * (szPct / 100.0)))
			if ow%2 != 0 {
				ow--
			}
			if ow < 24 {
				ow = 24
			}
			ovExpr := "W-w-16:16"
			switch strings.ToLower(strings.TrimSpace(ov.OverlayPos)) {
			case "tl":
				ovExpr = "16:16"
			case "bl":
				ovExpr = "16:H-h-16"
			case "br":
				ovExpr = "W-w-16:H-h-16"
			case "center":
				ovExpr = "(W-w)/2:(H-h)/2"
			}
			ovLbl := fmt.Sprintf("[ov%d]", oi)
			nextV := fmt.Sprintf("[vo%d]", oi)
			filterParts = append(filterParts, fmt.Sprintf("[%d:v]scale=%d:-2,format=rgba,colorchannelmixer=aa=%.2f%s", inIdx, ow, op, ovLbl))
			filterParts = append(filterParts, fmt.Sprintf("%s%soverlay=%s:shortest=1%s", curV, ovLbl, ovExpr, nextV))
			curV = nextV
		}
		filterParts = append(filterParts, fmt.Sprintf("%sformat=yuv420p[vout]", curV))

		if len(mixLabels) == 0 {
			filterParts = append(filterParts, fmt.Sprintf("anullsrc=r=44100:cl=stereo:d=%.3f[aout]", outLen))
		} else if len(mixLabels) == 1 {
			filterParts = append(filterParts, fmt.Sprintf("%sanull[aout]", mixLabels[0]))
		} else {
			filterParts = append(filterParts, fmt.Sprintf("%samix=inputs=%d:duration=first:dropout_transition=0:normalize=0[aout]", strings.Join(mixLabels, ""), len(mixLabels)))
		}

		cmdArgs = append(cmdArgs,
			"-filter_complex", strings.Join(filterParts, ";"),
			"-map", "[vout]", "-map", "[aout]",
			"-t", formatFFmpegTimestamp(outLen),
			"-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
			"-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2",
			segOut,
		)
		cmd := exec.CommandContext(ctx, ffPath, cmdArgs...)
		configureKillProcessGroup(cmd)
		if out, err := cmd.CombinedOutput(); err != nil {
			if ctx.Err() != nil {
				return fmt.Errorf("%s: cancelled", ErrCancelled)
			}
			return errors.New(MaskURLs(firstLine(string(out))))
		}
		segPaths = append(segPaths, segOut)
		return nil
	}

	renderInsert := func(ins EditInsertSpec) error {
		iPath, ok := cfg.ResolveFile(ins.FileID)
		if !ok {
			return fmt.Errorf("%s: inserted clip file not found", ErrFileDenied)
		}
		segOut := nextSeg()
		var cmdArgs []string
		if ins.IsImage {
			d := ins.Duration
			if d <= 0 {
				d = 3.0
			}
			cmdArgs = []string{
				"-y", "-loop", "1", "-t", formatFFmpegTimestamp(d), "-i", iPath,
				"-f", "lavfi", "-t", formatFFmpegTimestamp(d), "-i", "anullsrc=r=44100:cl=stereo",
				"-vf", scaleFilter,
				"-shortest",
				"-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
				"-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2",
				segOut,
			}
		} else {
			imeta := probeMedia(ctx, tm, iPath)
			sp := ins.Speed
			if sp <= 0 {
				sp = 1.0
			}
			cmdArgs = []string{"-y"}
			if ins.From > 0 {
				cmdArgs = append(cmdArgs, "-ss", formatFFmpegTimestamp(ins.From))
			}
			if ins.To > ins.From {
				cmdArgs = append(cmdArgs, "-to", formatFFmpegTimestamp(ins.To))
			}
			cmdArgs = append(cmdArgs, "-i", iPath)
			vf := scaleFilter
			if math.Abs(sp-1.0) > 0.01 {
				vf = fmt.Sprintf("%s,setpts=%.4f*PTS", scaleFilter, 1.0/sp)
			}
			if imeta.HasAudio && ins.Volume > 0.5 {
				af := fmt.Sprintf("aformat=sample_rates=44100:channel_layouts=stereo,volume=%.3f", ins.Volume/100.0)
				if math.Abs(sp-1.0) > 0.01 {
					af = fmt.Sprintf("atempo=%.3f,%s", sp, af)
				}
				cmdArgs = append(cmdArgs, "-vf", vf, "-af", af)
			} else {
				d := imeta.Duration
				if ins.To > ins.From {
					d = ins.To - ins.From
				} else if ins.From > 0 && d > ins.From {
					d = d - ins.From
				}
				if d <= 0 {
					d = 3.0
				}
				cmdArgs = append(cmdArgs,
					"-f", "lavfi", "-t", formatFFmpegTimestamp(d/sp), "-i", "anullsrc=r=44100:cl=stereo",
					"-vf", vf, "-map", "0:v", "-map", "1:a", "-shortest",
				)
			}
			cmdArgs = append(cmdArgs,
				"-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
				"-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2",
				segOut,
			)
		}
		cmd := exec.CommandContext(ctx, ffPath, cmdArgs...)
		configureKillProcessGroup(cmd)
		if out, err := cmd.CombinedOutput(); err != nil {
			if ctx.Err() != nil {
				return fmt.Errorf("%s: cancelled", ErrCancelled)
			}
			return errors.New(MaskURLs(firstLine(string(out))))
		}
		segPaths = append(segPaths, segOut)
		return nil
	}

	cursor := 0.0
	totalSteps := len(sorted)*2 + 1
	stepDone := 0
	emit := func() {
		stepDone++
		pct := math.Min(90, float64(stepDone)/float64(totalSteps)*88.0+4)
		updateStagePhase(fw, job, "merging", "convert", pct)
	}

	for _, p := range sorted {
		start := math.Max(cursor, math.Min(p.Start, meta.Duration))
		end := math.Max(start, math.Min(p.End, meta.Duration))
		if start > cursor+0.02 {
			emit()
			if err := renderMainSlice(cursor, start, 1.0, 100.0, nil, nil); err != nil {
				return nil, err
			}
		}

		var beforeIns, replaceIns, afterIns, overlayIns []EditInsertSpec
		for _, ins := range p.Inserts {
			switch strings.ToLower(strings.TrimSpace(ins.Place)) {
			case "before":
				beforeIns = append(beforeIns, ins)
			case "replace":
				replaceIns = append(replaceIns, ins)
			case "overlay":
				overlayIns = append(overlayIns, ins)
			default:
				afterIns = append(afterIns, ins)
			}
		}
		for _, ins := range beforeIns {
			emit()
			if err := renderInsert(ins); err != nil {
				return nil, err
			}
		}
		if len(replaceIns) > 0 {
			for _, ins := range replaceIns {
				emit()
				if err := renderInsert(ins); err != nil {
					return nil, err
				}
			}
		} else if !p.Remove {
			emit()
			ov := 100.0
			if p.OriginalVolume != nil {
				ov = *p.OriginalVolume
			}
			if err := renderMainSlice(start, end, p.Speed, ov, p.AudioTracks, overlayIns); err != nil {
				return nil, err
			}
		}
		for _, ins := range afterIns {
			emit()
			if err := renderInsert(ins); err != nil {
				return nil, err
			}
		}
		cursor = end
	}
	if cursor < meta.Duration-0.05 {
		emit()
		if err := renderMainSlice(cursor, meta.Duration, 1.0, 100.0, nil, nil); err != nil {
			return nil, err
		}
	}
	if len(segPaths) == 0 {
		return nil, errors.New("nothing left after removing all parts")
	}

	listLines := make([]string, 0, len(segPaths))
	for _, sp := range segPaths {
		esc := strings.ReplaceAll(sp, "'", "'\\''")
		listLines = append(listLines, fmt.Sprintf("file '%s'", esc))
	}
	listPath := filepath.Join(tmpDir, "concat.txt")
	if err := os.WriteFile(listPath, []byte(strings.Join(listLines, "\n")+"\n"), 0600); err != nil {
		return nil, err
	}

	finalExt := ext
	if finalExt == "" {
		finalExt = "mp4"
	}
	outPath := uniqueOutputPath(filepath.Join(folder.Path, fmt.Sprintf("%s_edited.%s", base, finalExt)))
	updateStagePhase(fw, job, "merging", "convert", 93)
	mArgs := []string{"-y", "-f", "concat", "-safe", "0", "-i", listPath}
	if mode == "a" || allowedFormats[finalExt] == "audio" {
		mArgs = append(mArgs, "-vn")
		q := strings.ToLower(strings.TrimSpace(quality))
		if q == "320" || q == "256" || q == "192" || q == "128" || q == "96" || q == "64" {
			mArgs = append(mArgs, "-b:a", q+"k")
		}
	} else {
		if mode == "v" {
			mArgs = append(mArgs, "-an")
		}
		mArgs = append(mArgs, "-c", "copy")
	}
	mArgs = append(mArgs, outPath)
	mCmd := exec.CommandContext(ctx, ffPath, mArgs...)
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
