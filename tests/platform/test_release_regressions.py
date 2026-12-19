from .test_identification import s, exact
from sqlalchemy import select
from backend.db.models import AuditLog
import subprocess
def test_replace(studio,client,make_video):
 w=studio; h=w.headers(w.producer); p='/api/v1/studio/episodes/'+w.ep.id
 assert client.put(p+'/boundaries',headers=h,json={'boundaries':[10,30]}).status_code==200
 assert client.patch(p+'/scenes/'+w.scenes(w.ep)[0].id,headers=h,json={'title':'Original cut'}).status_code==200
 assert client.post(p+'/publish',headers=h).status_code==200
 before=client.get(p+'/timeline',headers=h).json()
 r=client.put(p+'/video?filename=a.mp4',headers=h,content=make_video(colour='blue',seconds=2))
 t=client.get(p+'/timeline',headers=h).json()
 assert r.status_code==409 and t["duration"]==before["duration"]==40
 assert client.get("/api/v1/episodes/"+w.ep.id).status_code==200
def test_export(s):
 s.o.review='not_commercial';s.db.commit()
 r=s.call(s.producer,'GET',f'/studio/episodes/{s.ep.id}/export.json')
 assert r.status_code==200 and not r.json()["objects"]
def test_brand_only(s):
 p=s.submit(product_id=None,brand_id=s.br.id).json()
 assert p.get('id')
 assert s.call(s.verifier,'POST',f"/studio/placements/{p['id']}/approve",{}).status_code==200
 s.publish()
 b=s.c.get('/api/v1/brands/'+s.br.slug).json()
 assert not exact(s.public()) and b["on_screen"]["products"]==0 and not b["appearances"]
def test_permissions(s):
 p=f'/studio/episodes/{s.ep.id}'
 for suf in ['/export.json','/export.csv','/timeline']:
  assert s.call(s.outsider,"GET",p+suf).status_code==404
 assert s.call(s.outsider,"GET",f"/brand/{s.br.id}/placements").status_code==404
 for who in (s.outsider,s.admin):
  r=s.call(who,'PUT',p+'/rights/publish',{'grantor':'fixture','reference':'audit'})
  assert r.status_code==(200 if who==s.admin else 404)
 assert s.call(s.admin,'PATCH',p+'/scenes/'+s.scenes(s.ep)[0].id,{'title':'Admin change'}).status_code==200
 assert {"rights.granted","scene.renamed"} <= {x.action for x in s.db.scalars(select(AuditLog).where(AuditLog.actor_id==s.admin.id)) if x.detail.get("as_admin")}
def test_cut(studio,client,tmp_path):
 from sceneseen.media import ffmpeg_exe,probe
 from backend.services.uploads import ends_cleanly
 p=tmp_path/'f.mp4'
 subprocess.run([ffmpeg_exe(),'-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=25:duration=12','-c:v','libx264','-g','300','-movflags','+faststart',str(p)],check=True)
 d=p.read_bytes();p.write_bytes(d[:len(d)//2]);dur=probe(p).duration
 r=subprocess.run(['ffprobe','-v','quiet','-show_entries','frame=pts_time','-of','csv=p=0',str(p)],capture_output=True,text=True)
 assert dur==12 and not ends_cleanly(p,dur)
 assert client.put("/api/v1/studio/episodes/"+studio.ep.id+"/video?filename=f.mp4",headers=studio.headers(studio.producer),content=p.read_bytes()).status_code==422
def test_double(s):
 o2=s.obj(s.ep,s.shots(s.ep)[1:2])
 for o in (s.o,o2):
  p=s.submit(o=o).json()
  assert s.call(s.verifier,'POST',f"/studio/placements/{p['id']}/approve",{}).status_code==200
 s.publish()
 r=s.call(s.partner,'GET',f'/brand/{s.br.id}/placements')
 assert [i["observed_seconds"] for i in r.json()["items"]]==[10,10]
 assert s.c.get("/api/v1/brands/"+s.br.slug).json()["on_screen"]==dict(products=1,episodes=1,seconds=20)
def test_volume(studio,client):
 w=studio
 for i in range(101):w.brand(w.brand_org,'Catalog'+str(i))
 q=client.get('/api/v1/brands?limit=100').json()
 assert q["total"]==102 and len(q["items"])==100
 assert len(client.get("/api/v1/brands?limit=100&offset=100").json()["items"])==2
def test_old(s):
 p=s.submit().json();assert s.call(s.verifier,'POST',f"/studio/placements/{p['id']}/approve",{}).status_code==200
 s.publish()
 from backend.services.publishing import publish
 for i in range(40):
  ep=s.episode(s.prod_org,number=i+2)
  publish(s.db,ep,s.producer);s.db.commit()
 b=s.c.get('/api/v1/brands/'+s.br.slug).json()
 assert len(b["appearances"])==1 and b["on_screen"]["products"]==1
def test_private_draft(s):
 assert s.publish().status_code==200
 p=s.submit().json()
 assert s.call(s.verifier,'POST',f"/studio/placements/{p['id']}/approve",{}).status_code==200
 path=f'/brand/{s.br.id}/placements'
 assert not s.call(s.partner,"GET",path).json()["items"]
 r=s.call(s.producer,'POST',f"/studio/placements/{p['id']}/dispute",{'note':'check wardrobe'})
 rows=s.call(s.partner,'GET',path).json()['items']
 assert r.status_code==200 and not rows and not exact(s.public())


def test_only_human_reviewed_generic_objects_reach_viewers(s):
    assert s.o.review == "suggested"
    reviewed = s.obj(s.ep, s.shots(s.ep)[1:2], review="confirmed")
    assert s.publish().status_code == 200
    ids = {o["instance_id"] for scene in s.public()["scenes"] for o in scene["objects"]}
    assert ids == {reviewed.id}


def test_scene_filter_orders_local_appearances_and_preserves_identity(s):
    shots = s.shots(s.ep)
    early = s.obj(s.ep, [shots[2]], review="confirmed")
    repeated = s.obj(s.ep, [shots[1], shots[3]])
    base = f"/studio/episodes/{s.ep.id}"
    second = s.call(s.producer, "GET", base + "/timeline").json()["scenes"][1]
    assert second["objects"] == 2 and second["remaining"] == 1
    result = s.call(s.producer, "GET", base + "/objects?scene_id=" + second["id"]).json()["items"]
    assert [(i["id"], i["first_seen"]) for i in result] == [(early.id, 20), (repeated.id, 30)]


def test_sound_that_outlasts_the_picture_is_not_a_cut_short_video(tmp_path):
    """MKV states no per-stream duration: a normal audio tail was refused as truncated. Real truncation must still be caught."""
    from backend.services.uploads import ends_cleanly
    from sceneseen.media import ffmpeg_exe, probe

    def ff(*a):
        subprocess.run([ffmpeg_exe(), "-v", "error", "-y", *map(str, a)], check=True)

    full, bare, cut = tmp_path / "tail.mkv", tmp_path / "bare.mkv", tmp_path / "cut.mkv"
    ff("-f", "lavfi", "-i", "testsrc2=size=320x180:rate=25:duration=8", "-f", "lavfi", "-i", "sine=duration=9.5", "-c:v", "libx264", "-g", "50", full)
    raw = full.read_bytes()
    bare.write_bytes(raw.replace(b"DURATION", b"XXRATION"))          # a muxer that writes no length tag either
    for f in (full, bare):
        assert ends_cleanly(f, probe(f).duration), f.name
    for name, data in (("cut", raw), ("cutbare", bare.read_bytes())):
        f = cut.with_stem(name)
        f.write_bytes(data[:len(data) // 2])
        assert not ends_cleanly(f, 9.5), name


def test_only_recorded_similar_impressions_count_as_similar(s):
    """A product whose Exact credit was withdrawn must not turn into a Similar suggestion in the brand's report."""
    from backend.db.models import AnalyticsEvent

    other = s.product(s.br, "Suggested bag")
    for product, label, n in ((s.prod, "exact", 3), (other, "exact", 1), (other, "similar", 2)):
        s.db.add_all(AnalyticsEvent(kind="impression", label=label, brand_id=s.br.id, product_id=product.id, episode_id=s.ep.id) for _ in range(n))
    s.db.commit()
    rows = {r["product_id"]: r for r in s.call(s.partner, "GET", f"/brand/{s.br.id}/report").json()["products"]}
    assert (rows[s.prod.id]["impression"], rows[s.prod.id]["similar_impressions"]) == (3, 0)
    assert (rows[other.id]["impression"], rows[other.id]["similar_impressions"]) == (3, 2)
