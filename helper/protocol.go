package main

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
)

const (
	ErrUnknownCommand = "UNKNOWN_COMMAND"
	ErrBadArgs        = "BAD_ARGS"
	ErrBadOrigin      = "BAD_ORIGIN"
	ErrToolsMissing   = "TOOLS_MISSING"
	ErrToolFailed     = "TOOL_FAILED"
	ErrNetwork        = "NETWORK"
	ErrCancelled      = "CANCELLED"
	ErrFolderDenied   = "FOLDER_DENIED"
	ErrFileDenied     = "FILE_DENIED"
	ErrNotFound       = "NOT_FOUND"
	ErrInternal       = "INTERNAL"
)

var (
	ErrFrameTooLarge = errors.New("message exceeds maximum allowed size")
	ErrEmptyFrame    = errors.New("empty message frame")
)

type Request struct {
	ID   string          `json:"id"`
	Cmd  string          `json:"cmd"`
	Args json.RawMessage `json:"args,omitempty"`
}

type ErrorObj struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type Response struct {
	ID    string    `json:"id,omitempty"`
	OK    bool      `json:"ok"`
	Data  any       `json:"data,omitempty"`
	Error *ErrorObj `json:"error,omitempty"`
}

type EventMsg struct {
	ID    string `json:"id,omitempty"`
	Event string `json:"event"`
	Data  any    `json:"data"`
}

type FrameWriter struct {
	mu sync.Mutex
	w  io.Writer
}

func NewFrameWriter(w io.Writer) *FrameWriter {
	return &FrameWriter{w: w}
}

func ReadFrame(r io.Reader) ([]byte, error) {
	var lenBuf [4]byte
	if _, err := io.ReadFull(r, lenBuf[:]); err != nil {
		return nil, err
	}
	n := binary.LittleEndian.Uint32(lenBuf[:])
	if n == 0 {
		return nil, ErrEmptyFrame
	}
	if n > MaxIncomingBytes {
		return nil, fmt.Errorf("%w (%d bytes)", ErrFrameTooLarge, n)
	}
	buf := make([]byte, n)
	if _, err := io.ReadFull(r, buf); err != nil {
		return nil, err
	}
	return buf, nil
}

func (fw *FrameWriter) Write(v any) error {
	payload, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if len(payload) > MaxOutgoingBytes {
		return fmt.Errorf("outgoing message exceeds safe limit (%d bytes)", len(payload))
	}
	var lenBuf [4]byte
	binary.LittleEndian.PutUint32(lenBuf[:], uint32(len(payload)))

	fw.mu.Lock()
	defer fw.mu.Unlock()
	if _, err := fw.w.Write(lenBuf[:]); err != nil {
		return err
	}
	_, err = fw.w.Write(payload)
	return err
}

func (fw *FrameWriter) ReplyOK(id string, data any) error {
	return fw.Write(Response{ID: id, OK: true, Data: data})
}

func (fw *FrameWriter) ReplyErr(id, code, message string) error {
	return fw.Write(Response{
		ID:    id,
		OK:    false,
		Error: &ErrorObj{Code: code, Message: message},
	})
}

func (fw *FrameWriter) Emit(id, event string, data any) error {
	return fw.Write(EventMsg{ID: id, Event: event, Data: data})
}
