package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

type Server struct {
	cfg *ConfigStore
	tm  *ToolManager
	jm  *JobManager
	fw  *FrameWriter
}

func NewServer(cfg *ConfigStore, tm *ToolManager, jm *JobManager, fw *FrameWriter) *Server {
	return &Server{cfg: cfg, tm: tm, jm: jm, fw: fw}
}

func (s *Server) Dispatch(ctx context.Context, req Request) {
	if !IsAllowedCommand(req.Cmd) {
		_ = s.fw.ReplyErr(req.ID, ErrUnknownCommand, "Command is not allowed: "+req.Cmd)
		return
	}

	switch req.Cmd {
	case "ping":
		s.handlePing(req)
	case "tools_status":
		s.handleToolsStatus(req)
	case "setup_tools":
		s.handleSetupTools(ctx, req, false)
	case "repair_tools":
		s.handleSetupTools(ctx, req, true)
	case "update_ytdlp":
		s.handleUpdateTool(ctx, req, "yt-dlp")
	case "update_tools":
		s.handleUpdateTool(ctx, req, "")
	case "rollback_tool":
		s.handleRollbackTool(req)
	case "list_folders":
		s.handleListFolders(req)
	case "choose_folder":
		s.handleChooseFolder(req)
	case "choose_file":
		s.handleChooseFile(req)
	case "open_folder":
		s.handleOpenFolder(req)
	case "show_file":
		s.handleShowFile(req)
	case "open_file":
		s.handleOpenFile(req)
	case "rename_file":
		s.handleRenameFile(req)
	case "delete_file":
		s.handleDeleteFile(req)
	case "convert_file":
		s.handleConvertFile(ctx, req)
	case "check_files":
		s.handleCheckFiles(req)
	case "player_time":
		s.handlePlayerTime(ctx, req)
	case "info":
		s.handleInfo(ctx, req)
	case "preview_stream":
		s.handlePreviewStream(ctx, req)
	case "download":
		s.handleDownload(ctx, req)
	case "cancel":
		s.handleCancel(req)
	case "list_jobs":
		_ = s.fw.ReplyOK(req.ID, map[string]any{"jobs": s.jm.List()})
	case "get_settings":
		s.handleGetSettings(req)
	case "set_settings":
		s.handleSetSettings(req)
	case "uninstall":
		s.handleUninstall(req)
	}
}

func (s *Server) handlePing(req Request) {
	st := s.cfg.GetSettings()
	_ = s.fw.ReplyOK(req.ID, map[string]any{
		"app":               AppName,
		"helper_version":    HelperVersion,
		"protocol_version":  ProtocolVersion,
		"extension_id":         AllowedExtensionID,
		"firefox_extension_id": AllowedFirefoxExtensionID,
		"os":                runtime.GOOS,
		"arch":              runtime.GOARCH,
		"tools_ready":       s.tm.AllCoreReady(),
		"auto_update_ytdlp": st.AutoUpdateYTDLP,
		"default_folder_id": st.DefaultFolderID,
	})
}

func (s *Server) handleToolsStatus(req Request) {
	var args struct {
		CheckRemote bool `json:"check_remote"`
	}
	_ = json.Unmarshal(req.Args, &args)

	tools := s.tm.Status(args.CheckRemote)
	st := s.cfg.GetSettings()

	// Optionally run background daily auto-update for yt-dlp if user enabled it.
	if args.CheckRemote && st.AutoUpdateYTDLP {
		for _, t := range tools {
			if t.Name == "yt-dlp" && t.Installed && t.UpdateAvailable {
				go s.autoUpdateYTDLP()
			}
		}
	}

	_ = s.fw.ReplyOK(req.ID, map[string]any{
		"helper_version":    HelperVersion,
		"protocol_version":  ProtocolVersion,
		"auto_update_ytdlp": st.AutoUpdateYTDLP,
		"tools_ready":       s.tm.AllCoreReady(),
		"tools":             tools,
	})
}

func (s *Server) autoUpdateYTDLP() {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	meta, err := s.tm.InstallOne(ctx, s.fw, "auto-ytdlp", "yt-dlp")
	if err != nil {
		s.cfg.Log("warn", "auto-update yt-dlp failed: "+err.Error())
		return
	}
	_ = s.fw.Emit("auto-ytdlp", "tool_updated", map[string]any{
		"tool":             "yt-dlp",
		"version":          meta.Version,
		"previous_version": meta.PreviousVersion,
	})
}

func (s *Server) handleSetupTools(ctx context.Context, req Request, force bool) {
	tools, err := s.tm.SetupAll(ctx, s.fw, req.ID, force)
	if err != nil {
		s.cfg.Log("error", "setup/repair tools failed: "+err.Error())
		code := ErrNetwork
		if strings.Contains(strings.ToLower(err.Error()), "checksum") || strings.Contains(strings.ToLower(err.Error()), "self-test") {
			code = ErrToolFailed
		}
		_ = s.fw.ReplyErr(req.ID, code, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{
		"tools_ready": s.tm.AllCoreReady(),
		"tools":       tools,
	})
}

func (s *Server) handleUpdateTool(ctx context.Context, req Request, forced string) {
	tool := forced
	if tool == "" {
		var args struct {
			Tool string `json:"tool"`
		}
		if err := json.Unmarshal(req.Args, &args); err != nil {
			_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid update request")
			return
		}
		tool = args.Tool
	}
	if err := ValidateToolName(tool); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, err.Error())
		return
	}
	meta, err := s.tm.InstallOne(ctx, s.fw, req.ID, tool)
	if err != nil {
		s.cfg.Log("error", "update "+tool+" failed: "+err.Error())
		_ = s.fw.ReplyErr(req.ID, ErrToolFailed, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{
		"tool":             tool,
		"version":          meta.Version,
		"previous_version": meta.PreviousVersion,
		"can_rollback":     meta.PreviousVersion != "",
	})
}

func (s *Server) handleRollbackTool(req Request) {
	var args struct {
		Tool string `json:"tool"`
	}
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid rollback request")
		return
	}
	if err := ValidateToolName(args.Tool); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, err.Error())
		return
	}
	meta, err := s.tm.RollbackTool(args.Tool)
	if err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrToolFailed, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{
		"tool":             args.Tool,
		"version":          meta.Version,
		"previous_version": meta.PreviousVersion,
	})
}

func (s *Server) handleListFolders(req Request) {
	st := s.cfg.GetSettings()
	_ = s.fw.ReplyOK(req.ID, map[string]any{
		"folders":           s.cfg.ListFoldersPublic(),
		"default_folder_id": st.DefaultFolderID,
	})
}

func (s *Server) handleChooseFolder(req Request) {
	path, err := pickFolderNative("Choose save folder for RC Saver")
	if err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrCancelled, err.Error())
		return
	}
	entry, err := s.cfg.RegisterFolder(path)
	if err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrFolderDenied, err.Error())
		return
	}
	_ = s.cfg.SetDefaultFolder(entry.ID)
	_ = s.fw.ReplyOK(req.ID, map[string]any{
		"folder_id": entry.ID,
		"label":     entry.Label,
		"folders":   s.cfg.ListFoldersPublic(),
	})
}

func (s *Server) handleChooseFile(req Request) {
	path, err := pickFileNative("Choose a video file")
	if err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrCancelled, err.Error())
		return
	}
	id, name, err := s.cfg.RegisterFile(path)
	if err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrFileDenied, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{
		"file_id": id,
		"name":    name,
	})
}

func (s *Server) handleOpenFolder(req Request) {
	var args struct {
		FolderID string `json:"folder_id"`
	}
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid folder request")
		return
	}
	folder, ok := s.cfg.ResolveFolder(args.FolderID)
	if !ok {
		_ = s.fw.ReplyErr(req.ID, ErrFolderDenied, "Unknown save folder")
		return
	}
	if err := os.MkdirAll(folder.Path, 0o755); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrFolderDenied, err.Error())
		return
	}
	if err := openFolderNative(folder.Path); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrInternal, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{"opened": true})
}

func (s *Server) handleShowFile(req Request) {
	var args struct {
		FolderID string `json:"folder_id"`
		File     string `json:"file"`
	}
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid show_file request")
		return
	}
	folder, ok := s.cfg.ResolveFolder(args.FolderID)
	if !ok {
		_ = s.fw.ReplyErr(req.ID, ErrFolderDenied, "Unknown save folder")
		return
	}
	if strings.TrimSpace(args.File) == "" {
		_ = openFolderNative(folder.Path)
		_ = s.fw.ReplyOK(req.ID, map[string]any{"opened": true, "selected": false})
		return
	}
	fullPath, err := ResolveSafeChild(folder.Path, args.File, true)
	if err != nil {
		_ = openFolderNative(folder.Path)
		_ = s.fw.ReplyOK(req.ID, map[string]any{"opened": true, "selected": false})
		return
	}
	if err := showFileNative(fullPath); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrInternal, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{"opened": true, "selected": true})
}

func (s *Server) handleOpenFile(req Request) {
	var args struct {
		FolderID string `json:"folder_id"`
		File     string `json:"file"`
	}
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid open_file request")
		return
	}
	folder, ok := s.cfg.ResolveFolder(args.FolderID)
	if !ok {
		_ = s.fw.ReplyErr(req.ID, ErrFolderDenied, "Unknown save folder")
		return
	}
	fullPath, err := ResolveSafeChild(folder.Path, args.File, true)
	if err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrFileDenied, err.Error())
		return
	}
	if err := openFileNative(fullPath); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrInternal, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{"opened": true})
}

func (s *Server) handleRenameFile(req Request) {
	var args struct {
		FolderID string `json:"folder_id"`
		OldName  string `json:"old_name"`
		NewName  string `json:"new_name"`
	}
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid rename_file request")
		return
	}
	folder, ok := s.cfg.ResolveFolder(args.FolderID)
	if !ok {
		_ = s.fw.ReplyErr(req.ID, ErrFolderDenied, "Unknown save folder")
		return
	}
	oldPath, err := ResolveSafeChild(folder.Path, args.OldName, true)
	if err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrFileDenied, err.Error())
		return
	}
	newPath, err := ResolveSafeChild(folder.Path, args.NewName, false)
	if err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, err.Error())
		return
	}
	if _, serr := os.Lstat(newPath); serr == nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "A file with that name already exists")
		return
	}
	if err := os.Rename(oldPath, newPath); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrInternal, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{"file": filepath.Base(newPath)})
}

func (s *Server) handleDeleteFile(req Request) {
	var args struct {
		FolderID string `json:"folder_id"`
		File     string `json:"file"`
	}
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid delete_file request")
		return
	}
	folder, ok := s.cfg.ResolveFolder(args.FolderID)
	if !ok {
		_ = s.fw.ReplyErr(req.ID, ErrFolderDenied, "Unknown save folder")
		return
	}
	fullPath, err := ResolveSafeChild(folder.Path, args.File, true)
	if err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrFileDenied, err.Error())
		return
	}
	if err := os.Remove(fullPath); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrInternal, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{"deleted": true})
}

func (s *Server) handleConvertFile(parentCtx context.Context, req Request) {
	var args ConvertFileArgs
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid convert_file request")
		return
	}
	jobID := req.ID
	if jobID == "" {
		jobID = newShortID("cv_")
	}
	jobCtx, cancel := context.WithCancel(parentCtx)
	job := s.jm.Register(jobID, args.FolderID, cancel)
	defer func() {
		cancel()
		s.jm.Remove(jobID)
	}()
	res, err := RunConvertFile(jobCtx, s.cfg, s.tm, s.fw, job, args)
	if err != nil {
		code := ErrToolFailed
		if jobCtx.Err() != nil {
			code = ErrCancelled
		} else if strings.HasPrefix(err.Error(), ErrFolderDenied) {
			code = ErrFolderDenied
		} else if strings.HasPrefix(err.Error(), ErrFileDenied) {
			code = ErrFileDenied
		}
		_ = s.fw.ReplyErr(req.ID, code, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, res)
}

func (s *Server) handleCheckFiles(req Request) {
	var args struct {
		Items []struct {
			ID       string `json:"id"`
			FolderID string `json:"folder_id"`
			File     string `json:"file"`
		} `json:"items"`
	}
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid check_files request")
		return
	}
	items := args.Items
	if len(items) > 500 {
		items = items[:500]
	}
	missing := make([]string, 0)
	for _, it := range items {
		if strings.TrimSpace(it.ID) == "" || strings.TrimSpace(it.File) == "" {
			continue
		}
		folder, ok := s.cfg.ResolveFolder(it.FolderID)
		if !ok {
			missing = append(missing, it.ID)
			continue
		}
		if _, err := ResolveSafeChild(folder.Path, it.File, true); err != nil {
			missing = append(missing, it.ID)
		}
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{"missing": missing})
}

func (s *Server) handlePlayerTime(ctx context.Context, req Request) {
	var args struct {
		File string `json:"file"`
	}
	_ = json.Unmarshal(req.Args, &args)
	_ = s.fw.ReplyOK(req.ID, QueryPlayerTime(ctx, args.File))
}

func (s *Server) handleInfo(ctx context.Context, req Request) {
	var args InfoArgs
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid info request")
		return
	}
	res, err := FetchInfo(ctx, s.tm, args)
	if err != nil {
		s.cfg.Log("warn", "info failed: "+err.Error())
		code := ErrToolFailed
		if strings.Contains(err.Error(), "not installed") {
			code = ErrToolsMissing
		} else if strings.Contains(err.Error(), "URL") || strings.Contains(err.Error(), "http") {
			code = ErrBadArgs
		}
		_ = s.fw.ReplyErr(req.ID, code, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, res)
}

func (s *Server) handlePreviewStream(ctx context.Context, req Request) {
	var args InfoArgs
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid preview request")
		return
	}
	res, err := FetchPreviewStream(ctx, s.tm, args)
	if err != nil {
		s.cfg.Log("warn", "preview_stream failed: "+err.Error())
		code := ErrToolFailed
		if strings.Contains(err.Error(), "not installed") {
			code = ErrToolsMissing
		} else if strings.Contains(err.Error(), "URL") || strings.Contains(err.Error(), "http") {
			code = ErrBadArgs
		}
		_ = s.fw.ReplyErr(req.ID, code, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, res)
}

func (s *Server) handleDownload(parentCtx context.Context, req Request) {
	var args DownloadArgs
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid download arguments")
		return
	}
	jobID := req.ID
	if jobID == "" {
		jobID = newShortID("job_")
	}
	jobCtx, cancel := context.WithCancel(parentCtx)
	job := s.jm.Register(jobID, args.FolderID, cancel)
	defer func() {
		cancel()
		s.jm.Remove(jobID)
	}()

	res, err := RunDownload(jobCtx, s.cfg, s.tm, s.fw, job, args)
	if err != nil {
		msg := err.Error()
		code := ErrToolFailed
		switch {
		case jobCtx.Err() != nil || strings.Contains(msg, "cancelled"):
			code = ErrCancelled
		case strings.HasPrefix(msg, ErrFolderDenied):
			code = ErrFolderDenied
		case strings.HasPrefix(msg, ErrFileDenied):
			code = ErrFileDenied
		case strings.HasPrefix(msg, ErrToolsMissing):
			code = ErrToolsMissing
		case strings.Contains(msg, "unsupported") || strings.Contains(msg, "URL") || strings.Contains(msg, "trim"):
			code = ErrBadArgs
		}
		_ = s.fw.ReplyErr(req.ID, code, msg)
		return
	}
	_ = s.fw.ReplyOK(req.ID, res)
}

func (s *Server) handleCancel(req Request) {
	var args struct {
		JobID string `json:"job_id"`
	}
	if err := json.Unmarshal(req.Args, &args); err != nil || ValidateID(args.JobID) != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Valid job_id is required")
		return
	}
	cancelled := s.jm.Cancel(args.JobID)
	_ = s.fw.ReplyOK(req.ID, map[string]any{"cancelled": cancelled})
}

func (s *Server) handleGetSettings(req Request) {
	st := s.cfg.GetSettings()
	_ = s.fw.ReplyOK(req.ID, map[string]any{
		"auto_update_ytdlp": st.AutoUpdateYTDLP,
		"default_folder_id": st.DefaultFolderID,
		"folders":           s.cfg.ListFoldersPublic(),
		"last_update_check": st.LastUpdateCheck,
	})
}

func (s *Server) handleSetSettings(req Request) {
	var args struct {
		AutoUpdateYTDLP *bool   `json:"auto_update_ytdlp"`
		DefaultFolderID *string `json:"default_folder_id"`
	}
	if err := json.Unmarshal(req.Args, &args); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrBadArgs, "Invalid settings payload")
		return
	}
	if args.AutoUpdateYTDLP != nil {
		if err := s.cfg.SetAutoUpdateYTDLP(*args.AutoUpdateYTDLP); err != nil {
			_ = s.fw.ReplyErr(req.ID, ErrInternal, err.Error())
			return
		}
	}
	if args.DefaultFolderID != nil {
		if err := s.cfg.SetDefaultFolder(*args.DefaultFolderID); err != nil {
			_ = s.fw.ReplyErr(req.ID, ErrFolderDenied, err.Error())
			return
		}
	}
	s.handleGetSettings(req)
}

func (s *Server) handleUninstall(req Request) {
	var args struct {
		KeepSettings bool `json:"keep_settings"`
	}
	_ = json.Unmarshal(req.Args, &args)

	if err := performUninstall(s.cfg, args.KeepSettings); err != nil {
		_ = s.fw.ReplyErr(req.ID, ErrInternal, err.Error())
		return
	}
	_ = s.fw.ReplyOK(req.ID, map[string]any{"uninstalled": true})
	go func() {
		time.Sleep(150 * time.Millisecond)
		os.Exit(0)
	}()
}
