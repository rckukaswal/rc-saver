package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"
)

const (
	AppName            = "RC Saver"
	HostName           = "com.rcsaver.helper"
	HelperVersion      = "1.1.0"
	ProtocolVersion    = 1
	AllowedExtensionID        = "fgkbeanmhpnanjkapbnoglddchghbngf"
	AllowedOrigin             = "chrome-extension://" + AllowedExtensionID + "/"
	AllowedFirefoxExtensionID = "rc-saver@rcsaver.local"

	MaxIncomingBytes = 1 << 20   // 1 MB hard ceiling
	MaxOutgoingBytes = 900 << 10 // Keep safely under Chrome's 1 MB Native Messaging limit
)

type ToolMeta struct {
	Version         string `json:"version"`
	PreviousVersion string `json:"previous_version,omitempty"`
	SHA256          string `json:"sha256,omitempty"`
	InstalledAt     string `json:"installed_at,omitempty"`
}

type FolderEntry struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Path  string `json:"path"`
}

type Settings struct {
	AutoUpdateYTDLP bool                `json:"auto_update_ytdlp"`
	LastUpdateCheck string              `json:"last_update_check,omitempty"`
	DefaultFolderID string              `json:"default_folder_id"`
	Folders         []FolderEntry       `json:"folders"`
	Files           map[string]string   `json:"files"`
	Tools           map[string]ToolMeta `json:"tools"`
}

type ConfigStore struct {
	mu       sync.Mutex
	baseDir  string
	toolsDir string
	bakDir   string
	logPath  string
	cfgPath  string
	data     Settings
}

func defaultBaseDir() (string, error) {
	if runtime.GOOS == "windows" {
		if local := os.Getenv("LOCALAPPDATA"); local != "" {
			return filepath.Join(local, "RC-Saver"), nil
		}
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		return filepath.Join(home, "AppData", "Local", "RC-Saver"), nil
	}
	if xdg := os.Getenv("XDG_DATA_HOME"); xdg != "" {
		return filepath.Join(xdg, "rc-saver"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".local", "share", "rc-saver"), nil
}

func defaultDownloadsDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return "."
	}
	if d := os.Getenv("XDG_DOWNLOAD_DIR"); d != "" {
		return d
	}
	return filepath.Join(home, "Downloads")
}

func NewConfigStore() (*ConfigStore, error) {
	base, err := defaultBaseDir()
	if err != nil {
		return nil, err
	}
	return NewConfigStoreAt(base)
}

func NewConfigStoreAt(base string) (*ConfigStore, error) {
	cs := &ConfigStore{
		baseDir:  base,
		toolsDir: filepath.Join(base, "tools"),
		bakDir:   filepath.Join(base, "backup"),
		logPath:  filepath.Join(base, "rc-saver.log"),
		cfgPath:  filepath.Join(base, "settings.json"),
	}
	for _, dir := range []string{cs.baseDir, cs.toolsDir, cs.bakDir} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return nil, err
		}
	}
	if err := cs.load(); err != nil {
		return nil, err
	}
	cs.ensureDefaultFolders()
	return cs, nil
}

func (c *ConfigStore) load() error {
	c.mu.Lock()
	defer c.mu.Unlock()

	c.data = Settings{
		AutoUpdateYTDLP: true,
		DefaultFolderID: "downloads",
		Folders:         []FolderEntry{},
		Files:           map[string]string{},
		Tools:           map[string]ToolMeta{},
	}
	raw, err := os.ReadFile(c.cfgPath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	if err := json.Unmarshal(raw, &c.data); err != nil {
		return nil // recover cleanly with defaults if corrupted
	}
	if c.data.Files == nil {
		c.data.Files = map[string]string{}
	}
	if c.data.Tools == nil {
		c.data.Tools = map[string]ToolMeta{}
	}
	if c.data.DefaultFolderID == "" {
		c.data.DefaultFolderID = "downloads"
	}
	return nil
}

func (c *ConfigStore) saveLocked() error {
	buf, err := json.MarshalIndent(c.data, "", "  ")
	if err != nil {
		return err
	}
	tmp := c.cfgPath + ".tmp"
	if err := os.WriteFile(tmp, buf, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, c.cfgPath)
}

func (c *ConfigStore) ensureDefaultFolders() {
	c.mu.Lock()
	defer c.mu.Unlock()

	dl := defaultDownloadsDir()
	has := func(id string) bool {
		for _, f := range c.data.Folders {
			if f.ID == id {
				return true
			}
		}
		return false
	}
	sep := string(filepath.Separator)
	changed := false
	if !has("downloads") {
		c.data.Folders = append(c.data.Folders, FolderEntry{
			ID:    "downloads",
			Label: "Downloads" + sep,
			Path:  dl,
		})
		changed = true
	}
	if !has("downloads_music") {
		c.data.Folders = append(c.data.Folders, FolderEntry{
			ID:    "downloads_music",
			Label: "Downloads" + sep + "Music" + sep,
			Path:  filepath.Join(dl, "Music"),
		})
		changed = true
	}
	if changed {
		_ = c.saveLocked()
	}
}

func newShortID(prefix string) string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return prefix + hex.EncodeToString(b)
}

func (c *ConfigStore) RegisterFolder(path string) (FolderEntry, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return FolderEntry{}, err
	}
	if err := os.MkdirAll(abs, 0o755); err != nil {
		return FolderEntry{}, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()

	for _, f := range c.data.Folders {
		if f.Path == abs {
			return f, nil
		}
	}
	sep := string(filepath.Separator)
	label := filepath.Base(abs) + sep
	parent := filepath.Base(filepath.Dir(abs))
	if parent != "" && parent != sep && parent != "." {
		label = parent + sep + filepath.Base(abs) + sep
	}
	entry := FolderEntry{
		ID:    newShortID("f_"),
		Label: label,
		Path:  abs,
	}
	c.data.Folders = append(c.data.Folders, entry)
	if err := c.saveLocked(); err != nil {
		return FolderEntry{}, err
	}
	return entry, nil
}

func (c *ConfigStore) ResolveFolder(id string) (FolderEntry, bool) {
	if err := ValidateID(id); err != nil {
		return FolderEntry{}, false
	}
	c.mu.Lock()
	defer c.mu.Unlock()

	for _, f := range c.data.Folders {
		if f.ID == id {
			return f, true
		}
	}
	return FolderEntry{}, false
}

func (c *ConfigStore) ListFoldersPublic() []FolderEntry {
	c.mu.Lock()
	defer c.mu.Unlock()

	out := make([]FolderEntry, 0, len(c.data.Folders))
	for _, f := range c.data.Folders {
		// Never expose full raw local paths to the extension; return ID + display label only.
		out = append(out, FolderEntry{ID: f.ID, Label: f.Label})
	}
	return out
}

func (c *ConfigStore) RegisterFile(path string) (string, string, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return "", "", err
	}
	info, err := os.Stat(abs)
	if err != nil || info.IsDir() {
		return "", "", fmt.Errorf("file is not accessible")
	}
	c.mu.Lock()
	defer c.mu.Unlock()

	id := newShortID("lf_")
	c.data.Files[id] = abs
	if err := c.saveLocked(); err != nil {
		return "", "", err
	}
	return id, filepath.Base(abs), nil
}

func (c *ConfigStore) ResolveFile(id string) (string, bool) {
	if err := ValidateID(id); err != nil {
		return "", false
	}
	c.mu.Lock()
	defer c.mu.Unlock()

	p, ok := c.data.Files[id]
	return p, ok
}

func (c *ConfigStore) GetSettings() Settings {
	c.mu.Lock()
	defer c.mu.Unlock()
	cp := c.data
	cp.Folders = nil
	cp.Files = nil
	return cp
}

func (c *ConfigStore) SetAutoUpdateYTDLP(enabled bool) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.data.AutoUpdateYTDLP = enabled
	return c.saveLocked()
}

func (c *ConfigStore) SetDefaultFolder(id string) error {
	if err := ValidateID(id); err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, f := range c.data.Folders {
		if f.ID == id {
			c.data.DefaultFolderID = id
			return c.saveLocked()
		}
	}
	return fmt.Errorf("unknown folder id")
}

func (c *ConfigStore) SetToolMeta(name string, meta ToolMeta) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.data.Tools[name] = meta
	return c.saveLocked()
}

func (c *ConfigStore) GetToolMeta(name string) ToolMeta {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.data.Tools[name]
}

func (c *ConfigStore) TouchUpdateCheck() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.data.LastUpdateCheck = time.Now().UTC().Format(time.RFC3339)
	return c.saveLocked()
}

func (c *ConfigStore) Log(level, msg string) {
	safe := MaskURLs(msg)
	line := fmt.Sprintf("%s [%s] %s\n", time.Now().UTC().Format(time.RFC3339), level, safe)
	c.mu.Lock()
	defer c.mu.Unlock()
	f, err := os.OpenFile(c.logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	_, _ = f.WriteString(line)
}
