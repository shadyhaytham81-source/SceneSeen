"""The Production upload page lists only the caller's own episodes; administrators see every production's."""


def ids(client, w, user):
    r = client.get("/api/v1/studio/uploads", headers=w.headers(user))
    assert r.status_code == 200, r.text
    return {x["id"] for x in r.json()["items"]}


def test_recent_uploads_are_scoped_to_memberships(client, studio):
    w = studio
    other = w.episode(w.other_org, title="Other Show")
    assert ids(client, w, w.producer) == {w.ep.id}
    assert ids(client, w, w.outsider) == {other.id}
    assert {w.ep.id, other.id} <= ids(client, w, w.admin)
    row = client.get("/api/v1/studio/uploads", headers=w.headers(w.producer)).json()["items"][0]
    assert row["can_edit"] is True and row["show"]["id"] and row["scenes"] >= 0 and row["objects"] >= 0


def test_recent_uploads_need_sign_in(client):
    assert client.get("/api/v1/studio/uploads").status_code == 401


def test_a_video_cut_short_is_refused(client, studio, tmp_path):
    """A header that promises 6 s over picture data that stops early: the analysis would read part of it and stretch the last shot."""
    import subprocess
    from sceneseen.media import ffmpeg_exe
    f = tmp_path / "full.mp4"
    subprocess.run([ffmpeg_exe(), "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=25:duration=6", "-pix_fmt", "yuv420p",
                    "-c:v", "libx264", "-g", "25", "-movflags", "+faststart", str(f)], check=True)
    full = f.read_bytes()
    w = studio
    put = lambda data: client.put(f"/api/v1/studio/episodes/{w.ep.id}/video?filename=a.mp4", headers=w.headers(w.producer), content=data)
    r = put(full[: len(full) * 2 // 5])
    assert r.status_code == 422 and r.json()["error"]["code"] == "truncated_video", r.text
    assert put(full).status_code == 200


def test_replacing_the_video_clears_the_old_analysis(client, studio, make_video):
    w = studio
    assert w.ep.analysis_version
    r = client.put(f"/api/v1/studio/episodes/{w.ep.id}/video?filename=a.mp4", headers=w.headers(w.producer), content=make_video(colour="blue", seconds=2))
    assert r.status_code == 200, r.text
    e = client.get(f"/api/v1/studio/episodes/{w.ep.id}", headers=w.headers(w.producer)).json()
    assert e["analysis_version"] is None and e["status"] == "draft"
