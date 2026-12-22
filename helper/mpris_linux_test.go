//go:build !windows

package main

import "testing"

func TestParseDBusHelpers(t *testing.T) {
	posReply := `method return time=1.0
   variant       int64 134350000`
	if v, ok := parseDBusInt64(posReply); !ok || v != 134350000 {
		t.Fatalf("unexpected position parse: ok=%v v=%d", ok, v)
	}
	metaReply := `
      dict entry(
         string "mpris:length"
         variant             int64 362000000
      )`
	if v, ok := parseDBusMetadataLength(metaReply); !ok || v != 362000000 {
		t.Fatalf("unexpected length parse: ok=%v v=%d", ok, v)
	}
	if _, ok := parseDBusMetadataLength(`dict entry(string "xesam:title")`); ok {
		t.Fatal("expected false when mpris:length absent")
	}
}
