#!/usr/bin/env python3
"""End-to-end Native Messaging security & protocol test against the compiled helper binary."""

import json
import os
import struct
import subprocess
import sys

EXT_ID = "fgkbeanmhpnanjkapbnoglddchghbngf"
FIREFOX_EXT_ID = "rc-saver@rcsaver.local"
GOOD_ORIGIN = f"chrome-extension://{EXT_ID}/"
BAD_ORIGIN = "chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/"
FIREFOX_MANIFEST = "/home/user/.mozilla/native-messaging-hosts/com.rcsaver.helper.json"
HELPER = os.path.join(os.path.dirname(__file__), "..", "helper", "rc-saver-helper")


def send_frame(proc, obj):
    data = json.dumps(obj).encode("utf-8")
    proc.stdin.write(struct.pack("<I", len(data)))
    proc.stdin.write(data)
    proc.stdin.flush()


def recv_frame(proc):
    hdr = proc.stdout.read(4)
    if len(hdr) != 4:
        return None
    length = struct.unpack("<I", hdr)[0]
    body = proc.stdout.read(length)
    return json.loads(body.decode("utf-8"))


def main():
    if not os.path.exists(HELPER):
        print(f"ERROR: build helper first: {HELPER}", file=sys.stderr)
        return 1

    # 1. Missing origin must be rejected
    p = subprocess.Popen([HELPER], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    resp = recv_frame(p)
    code = p.wait(timeout=5)
    assert code != 0 and resp and resp["error"]["code"] == "BAD_ORIGIN", f"missing origin test failed: {code} {resp}"
    print("PASS: missing origin rejected with BAD_ORIGIN")

    # 2. Wrong extension origin must be rejected
    p = subprocess.Popen([HELPER, BAD_ORIGIN], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    resp = recv_frame(p)
    code = p.wait(timeout=5)
    assert code != 0 and resp and resp["error"]["code"] == "BAD_ORIGIN", f"bad origin test failed: {code} {resp}"
    print("PASS: foreign extension origin rejected with BAD_ORIGIN")

    # 2b. Foreign Firefox addon ID must be rejected
    p = subprocess.Popen([HELPER, FIREFOX_MANIFEST, "evil@other.addon"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    resp = recv_frame(p)
    code = p.wait(timeout=5)
    assert code != 0 and resp and resp["error"]["code"] == "BAD_ORIGIN", f"bad firefox origin test failed: {code} {resp}"
    print("PASS: foreign Firefox addon ID rejected with BAD_ORIGIN")

    # 2c. Valid Firefox origin must succeed
    p = subprocess.Popen([HELPER, FIREFOX_MANIFEST, FIREFOX_EXT_ID], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    send_frame(p, {"id": "ff1", "cmd": "ping"})
    r = recv_frame(p)
    p.stdin.close()
    p.wait(timeout=5)
    assert r and r["ok"] is True and r["data"]["firefox_extension_id"] == FIREFOX_EXT_ID, f"firefox ping failed: {r}"
    print("PASS: valid Firefox origin ping succeeded")

    # 3. Valid origin: ping, unknown command, malicious URL, traversal folder_id, bad trim
    p = subprocess.Popen([HELPER, GOOD_ORIGIN], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        send_frame(p, {"id": "1", "cmd": "ping"})
        r = recv_frame(p)
        assert r["ok"] is True and r["data"]["extension_id"] == EXT_ID, f"ping failed: {r}"
        print("PASS: valid origin ping succeeded")

        send_frame(p, {"id": "2", "cmd": "exec_shell", "args": {"cmd": "id"}})
        r = recv_frame(p)
        assert r["ok"] is False and r["error"]["code"] == "UNKNOWN_COMMAND", f"whitelist failed: {r}"
        print("PASS: unknown command rejected with UNKNOWN_COMMAND")

        send_frame(p, {"id": "3", "cmd": "download", "args": {"url": "--exec=calc", "format": "mp4", "quality": "1080p", "folder_id": "downloads"}})
        r = recv_frame(p)
        assert r["ok"] is False and r["error"]["code"] == "BAD_ARGS", f"--exec URL test failed: {r}"
        print("PASS: --exec URL rejected with BAD_ARGS")

        send_frame(p, {"id": "4", "cmd": "download", "args": {"url": "https://example.com/a.mp4", "format": "mp4", "quality": "1080p", "folder_id": "../../etc"}})
        r = recv_frame(p)
        assert r["ok"] is False and r["error"]["code"] == "FOLDER_DENIED", f"traversal folder test failed: {r}"
        print("PASS: path traversal folder_id rejected with FOLDER_DENIED")

        send_frame(p, {"id": "5", "cmd": "download", "args": {"url": "https://example.com/a.mp4", "format": "mp4", "quality": "1080p", "folder_id": "downloads", "trim": {"start": 30, "end": 10}}})
        r = recv_frame(p)
        assert r["ok"] is False and r["error"]["code"] == "BAD_ARGS", f"bad trim test failed: {r}"
        print("PASS: invalid trim (end < start) rejected with BAD_ARGS")

        # Oversized frame (> 1 MiB) must be rejected and close stream
        p.stdin.write(struct.pack("<I", (1 << 20) + 64))
        p.stdin.flush()
        r = recv_frame(p)
        assert r["ok"] is False and r["error"]["code"] == "BAD_ARGS", f"oversized frame test failed: {r}"
        code = p.wait(timeout=5)
        print(f"PASS: oversized message rejected and stream closed (exit={code})")
    finally:
        if p.poll() is None:
            p.kill()
            p.wait()

    print("\nALL NATIVE MESSAGING SECURITY TESTS PASSED!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
