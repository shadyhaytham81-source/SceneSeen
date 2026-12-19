"""Run detector candidates on 16 frames, one process per model (clean memory numbers)."""
import json, sys, time, resource, random
from pathlib import Path
import torch
from PIL import Image
R = Path(__file__).resolve().parents[2]; sys.path.insert(0, str(R)); OUT = R/"phase0/results"
random.seed(7); frames = []
for d in sorted((R/"data/cache").glob("*/commercial/frames_1280")):
    f = sorted(d.glob("*.jpg")); frames += [str(x) for x in random.sample(f, 1)] if len(f) > 20 else []
extra = [str(x) for d in sorted((R/"data/cache").glob("*/commercial/frames_1280")) for x in d.glob("*.jpg") if str(x) not in frames]
random.shuffle(extra); frames = (frames+extra)[:16]
G = {"top":"shirt tshirt jacket suit dress", "trousers":"trousers", "footwear":"sneakers shoes","hat":"hat","watch":"watch","eyewear":"sunglasses eyeglasses","bag":"handbag backpack","jewelry":"jewelry","phone":"smartphone tablet","laptop":"laptop","headphones":"headphones","tv":"television","camera":"camera","vehicle":"car motorcycle","container":"beverage_bottle soft_drink perfume skincare","cup":"coffee glass","seat":"sofa armchair chair","table":"table","bed":"bed","lamp":"lamp","appliance":"appliance","food_pack":"food_packaging","cosmetics":"cosmetics"}
T2G = {t: g for g, s in G.items() for t in s.split()}
FP = {"shirt, blouse":"top","top, t-shirt, sweatshirt":"top","sweater":"top","cardigan":"top","jacket":"top","vest":"top","coat":"top","dress":"top","jumpsuit":"top","cape":"top","pants":"trousers","shorts":"trousers","skirt":"trousers","glasses":"eyewear","hat":"hat","watch":"watch","shoe":"footwear","bag, wallet":"bag"}
O = {"Sneakers":"footwear","Other Shoes":"footwear","Leather Shoes":"footwear","Boots":"footwear","Slippers":"footwear","Sandals":"footwear","High Heels":"footwear","Chair":"seat","Couch":"seat","Stool":"seat","Bench":"seat","Hat":"hat","Car":"vehicle","SUV":"vehicle","Van":"vehicle","Sports Car":"vehicle","Motorcycle":"vehicle","Pickup Truck":"vehicle","Lamp":"lamp","Glasses":"eyewear","Bottle":"container","Desk":"table","Dinning Table":"table","Coffee Table":"table","Side Table":"table","Nightstand":"table","Cup":"cup","Wine Glass":"cup","Handbag/Satchel":"bag","Backpack":"bag","Wallet/Purse":"bag","Bracelet":"jewelry","Necklace":"jewelry","Ring":"jewelry","Monitor/TV":"tv","Watch":"watch","Cell Phone":"phone","Telephone":"phone","Tablet":"phone","Camera":"camera","Laptop":"laptop","Bed":"bed","Head Phone":"headphones","earphone":"headphones","Refrigerator":"appliance","Microwave":"appliance","Oven":"appliance","Washing Machine/Drying Machine":"appliance","Cosmetics":"cosmetics","Canned":"container"}
def main(name):
    from sceneseen.commercial.taxonomy import OBJECTS
    prompts = [(p, T2G[o.id]) for o in OBJECTS.values() for p in o.prompts]
    ims = [Image.open(f).convert("RGB") for f in frames]; dev = sys.argv[2] if len(sys.argv) > 2 else "mps"
    import transformers as T; t0 = time.time()
    M = {"owlv2":"google/owlv2-base-patch16-ensemble","mmgdino_t":"openmmlab-community/mm_grounding_dino_tiny_o365v1_goldg_v3det","llmdet_t":"iSEE-Laboratory/llmdet_tiny","gdino_t":"IDEA-Research/grounding-dino-tiny","yolos_fp":"valentinafevu/yolos-fashionpedia","dfine_l":"ustc-community/dfine-large-obj365","dfine_s":"ustc-community/dfine-small-obj365","omdet":"omlab/omdet-turbo-swin-tiny-hf"}[name]
    zs = name in ("owlv2","mmgdino_t","llmdet_t","gdino_t","omdet")
    proc = T.AutoProcessor.from_pretrained(M) if zs else T.AutoImageProcessor.from_pretrained(M)
    model = (T.AutoModelForZeroShotObjectDetection if zs else T.AutoModelForObjectDetection).from_pretrained(M).eval().to(dev); load = time.time()-t0
    dets, lat = [], []
    for im in ims:
        t = time.time(); ds = []; hw = [(im.height, im.width)]
        with torch.no_grad():
            if name == "owlv2":
                q = [f"a photo of a {p}" for p, _ in prompts]; inp = proc(text=[q], images=[im], return_tensors="pt").to(dev); out = model(**inp)
                r = proc.post_process_grounded_object_detection(out, threshold=.1, target_sizes=hw)[0]
                ds = [(prompts[int(l)][1], float(s), b.tolist()) for l, s, b in zip(r["labels"], r["scores"], r["boxes"])]
            elif name == "omdet":
                q = [p for p, _ in prompts]; inp = proc(images=im, text=[q], return_tensors="pt").to(dev); out = model(**inp)
                r = proc.post_process_grounded_object_detection(out, text_labels=[q], target_sizes=hw, threshold=.1, nms_threshold=.5)[0]
                ds = [(dict(prompts)[l], float(s), b.tolist()) for l, s, b in zip(r["text_labels"], r["scores"], r["boxes"])]
            elif zs:
                d = dict(prompts)
                for c in (prompts[:22], prompts[22:]):
                    q = [p for p, _ in c]; inp = proc(images=im, text=[q], return_tensors="pt").to(dev); out = model(**inp)
                    r = proc.post_process_grounded_object_detection(out, inp.input_ids, threshold=.15, text_threshold=.15, target_sizes=hw)[0]
                    for l, s, b in zip(r.get("text_labels") or r["labels"], r["scores"], r["boxes"]):
                        g = d.get(l) or next((gg for p, gg in c if p in l), None) or next((gg for p, gg in c if l and l in p), None)
                        if g: ds.append((g, float(s), b.tolist()))
            else:
                inp = proc(images=im, return_tensors="pt").to(dev); out = model(**inp)
                r = proc.post_process_object_detection(out, threshold=.2, target_sizes=torch.tensor(hw))[0]
                mp = FP if name == "yolos_fp" else O; id2 = model.config.id2label
                for l, s, b in zip(r["labels"], r["scores"], r["boxes"]):
                    g = mp.get(id2[int(l)])
                    if g: ds.append((g, float(s), b.tolist()))
        if dev == "mps": torch.mps.synchronize()
        lat.append(time.time()-t)
        W, H = im.size; dets.append([(g, s, [b[0]/W,b[1]/H,b[2]/W,b[3]/H]) for g, s, b in ds])
    rep = dict(model=M, device=dev, load_s=round(load,2), cold_s=round(lat[0],3), warm_median_s=round(sorted(lat[1:])[len(lat[1:])//2],3), peak_rss_mb=round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1e6),
               mps_mb=round(torch.mps.driver_allocated_memory()/1e6) if dev=="mps" else None, params_m=round(sum(p.numel() for p in model.parameters())/1e6,1), frames=frames, dets=dets)
    json.dump(rep, open(OUT/f"det_{name}{'' if dev=='mps' else '_'+dev}.json","w")); print({k:v for k,v in rep.items() if k not in("frames","dets")}, sum(map(len,dets)))
main(sys.argv[1])
