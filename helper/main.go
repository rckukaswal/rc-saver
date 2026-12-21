package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
)

func main() {
	fw := NewFrameWriter(os.Stdout)

	// Strictly verify the launching Chrome extension origin before accepting any message.
	if err := ValidateOrigin(os.Args); err != nil {
		_ = fw.ReplyErr("", ErrBadOrigin, err.Error())
		_, _ = os.Stderr.WriteString("RC Saver helper refused launch: " + err.Error() + "\n")
		os.Exit(1)
	}

	cfg, err := NewConfigStore()
	if err != nil {
		_ = fw.ReplyErr("", ErrInternal, "failed to initialize configuration")
		os.Exit(1)
	}
	tm := NewToolManager(cfg)
	jm := NewJobManager()
	srv := NewServer(cfg, tm, jm, fw)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	for {
		raw, err := ReadFrame(os.Stdin)
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			if errors.Is(err, ErrFrameTooLarge) || errors.Is(err, ErrEmptyFrame) {
				_ = fw.ReplyErr("", ErrBadArgs, err.Error())
				if errors.Is(err, ErrFrameTooLarge) {
					break // Cannot safely resync stream after rejecting oversized frame
				}
				continue
			}
			cfg.Log("error", "frame read error: "+err.Error())
			break
		}

		var req Request
		if err := json.Unmarshal(raw, &req); err != nil {
			_ = fw.ReplyErr("", ErrBadArgs, "invalid JSON message")
			continue
		}
		go srv.Dispatch(ctx, req)
	}
}
