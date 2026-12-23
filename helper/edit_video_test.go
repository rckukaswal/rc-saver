package main

import "testing"

func TestValidateEditParts(t *testing.T) {
	vol := 50.0
	valid := []EditPartSpec{
		{
			Start:          5,
			End:            20,
			Speed:          1.5,
			OriginalVolume: &vol,
			AudioTracks: []EditAudioTrack{
				{FileID: "f_abc123", Volume: 100, From: 0, To: 15, FadeIn: 1, FadeOut: 2, Speed: 1},
			},
			Inserts: []EditInsertSpec{
				{FileID: "f_xyz789", Place: "after", Volume: 100, Speed: 1, Duration: 3, IsImage: true},
				{FileID: "f_ovr123", Place: "overlay", Volume: 0, OverlayPos: "tr", OverlaySize: 28, OverlayOpacity: 0.9, IsImage: true},
			},
		},
	}
	if err := ValidateEditParts(valid); err != nil {
		t.Fatalf("expected valid edit parts, got: %v", err)
	}
	if err := ValidateEditParts(nil); err == nil {
		t.Fatal("expected empty parts rejected")
	}
	badOverlap := []EditPartSpec{{Start: 0, End: 10}, {Start: 8, End: 15}}
	if err := ValidateEditParts(badOverlap); err == nil {
		t.Fatal("expected overlapping parts rejected")
	}
	badID := []EditPartSpec{{Start: 0, End: 10, AudioTracks: []EditAudioTrack{{FileID: "../etc/passwd", Volume: 100}}}}
	if err := ValidateEditParts(badID); err == nil {
		t.Fatal("expected path traversal file_id rejected")
	}
	badPlace := []EditPartSpec{{Start: 0, End: 10, Inserts: []EditInsertSpec{{FileID: "f_ok123", Place: "invalid", Volume: 100}}}}
	if err := ValidateEditParts(badPlace); err == nil {
		t.Fatal("expected invalid insert place rejected")
	}
}
