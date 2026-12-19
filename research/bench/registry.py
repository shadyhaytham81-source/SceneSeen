import csv
from pathlib import Path
O=Path(__file__).resolve().parents[1]/"docs"
H="candidate,version,task,code_licence,weights_licence,source,download_mb,hardware,measured,est_cost,status,decision,justification".split(",")
A="Apache-2.0"; hf="huggingface.co/"; gh="github.com/"
L=[
("TransNetV2","transnetv2-pytorch, bundled weights","shot detection","MIT","not separately stated",gh+"soCzech/TransNetV2","~30 (not measured)","M4 CPU","F1 0.993 synthetic; 169 fps","$0","BENCHMARKED (synthetic)","KEEP","best on dissolves (37/40); histogram 21/40, others 1-3/40"),
("PySceneDetect Adaptive","0.7.1","shot detection","BSD-3","no weights",gh+"Breakthrough/PySceneDetect","0","M4 CPU","F1 0.892 (0.926 at thr 2.0); ~3600 fps","$0","BENCHMARKED (synthetic)","FALLBACK","20x faster but 1/40 dissolves (3/40 at thr 2.0)"),
("AutoShot","-","shot detection","MIT","not checked",gh+"wentaozhu/AutoShot","?","-","not evaluated","$0","NOT EVALUATED","LATER","little headroom above TransNetV2"),
("OpenCLIP ViT-B/32 (3 frames/shot)","laion2b 1a25a446","scene grouping","MIT","MIT",hf+"laion/CLIP-ViT-B-32-laion2B-s34B-b79K","~600","M4 MPS","LOO F1 0.709 on 8 videos; default 0.699","$0","BENCHMARKED (anchored labels)","KEEP","no alternative beat it; labels favour it"),
("DINOv2-small (1 frame)","ed25f3a3","scene grouping",A,A,hf+"facebook/dinov2-small","~88","M4 MPS","LOO F1 0.484 (OpenCLIP 1 frame 0.594)","$0","BENCHMARKED (anchored labels)","REJECT for grouping","lower than same-input OpenCLIP"),
("SigLIP2 base 224 (1 frame)","75de2d55","scene grouping",A,A,hf+"google/siglip2-base-patch16-224","1501","M4 MPS","LOO F1 0.575","$0","BENCHMARKED (anchored labels)","NOT CHOSEN","inconclusive: wins dev-to-val, loses LOO; 2.5x the parameters"),
("OWLv2 base ensemble","cfd3195b","object detection",A,A,hf+"google/owlv2-base-patch16-ensemble","~620","M4 MPS","AP 0.558 [0.445-0.693]; 0.65 s/frame","$0","BENCHMARKED (AI labels n=72)","KEEP","best single model; best on garments"),
("D-FINE-L Objects365","2dc27189","object detection",A,A+" (card); training images academic-only",hf+"ustc-community/dfine-large-obj365","128","M4 MPS","AP 0.335 all; 0.728 on furniture/vehicles; 0.118 s/frame","$0","BENCHMARKED (AI labels)","CANDIDATE (after legal check)","no garments; 5.5x faster; hybrid gain not significant"),
("D-FINE-S Objects365","2f6da2b7","object detection",A,A+" (card); training images academic-only",hf+"ustc-community/dfine-small-obj365","43","M4 MPS","AP 0.292; 0.061 s/frame","$0","BENCHMARKED (AI labels)","CANDIDATE for tracking","fastest; same legal question"),
("Grounding DINO tiny","a2bb814d","object detection",A,A,hf+"IDEA-Research/grounding-dino-tiny","~690","M4 MPS","AP 0.423; 2.05 s/frame; 3.5 GB MPS","$0","BENCHMARKED (AI labels)","REJECT","lower AP and 3x slower than OWLv2"),
("YOLOS Fashionpedia","0cfdb77c","garment detection","MIT (card)","MIT (card)",hf+"valentinafevu/yolos-fashionpedia","123","M4 MPS","garment AP 0.185 as run","$0","BENCHMARKED (AI labels)","REJECT","poor boxes as integrated; integration not independently validated"),
("MM-Grounding-DINO tiny","ef2053aa","object detection","not checked",A,hf+"openmmlab-community/mm_grounding_dino_tiny_o365v1_goldg_v3det","692","M4 CPU+MPS","INVALID: 331/374 boxes degenerate","$0","INTEGRATION FAILED","NOT EVALUATED","loads cleanly; cause unknown under transformers 5.18"),
("LLMDet tiny","d0519916","object detection",A,A,hf+"iSEE-Laboratory/llmdet_tiny","692","M4 CPU+MPS","AP 0.020 as run: not credible","$0","INTEGRATION SUSPECT","NOT EVALUATED","number must not be cited as model quality"),
("OmDet-Turbo tiny","7fe93cec","object detection",A,A,hf+"omlab/omdet-turbo-swin-tiny-hf","cached","-","not evaluated (needs a further download)","$0","NOT EVALUATED","LATER",""),
("RF-DETR small","3bdc4650","object detection (fine-tune)",A,A+" (small sizes only)",gh+"roboflow/rf-detr","?","-","not evaluated","$0","NOT EVALUATED","LATER","only after 1-2k human boxes; XL/2XL are PML-licensed"),
("Ultralytics YOLO family","-","object detection","AGPL-3.0","AGPL/enterprise",gh+"ultralytics/ultralytics","?","-","not evaluated","paid for closed source","REJECTED ON LICENCE","REJECT","network copyleft"),
("IoU + Hungarian two-threshold (ByteTrack-style)","own prototype","tracking","own","none","phase0/bench/track.py","0","M4","single-frame tracks 348/598 vs 513/732 greedy; ID switches not evaluated","$0","PROXY ONLY","POSTPONE","196 stable tracks in 26 shots; no ground truth, too slow with OWLv2"),
("ByteTrack / roboflow trackers","-","tracking","MIT / Apache-2.0","none",gh+"roboflow/trackers","0","-","not evaluated","$0","NOT EVALUATED","NEXT","drop-in if the prototype fails on human GT"),
("SAM 2.1 small","ee5bba1d","segmentation / tracking",A,A,hf+"facebook/sam2.1-hiera-small","~180 (est.)","-","not evaluated","$0","NOT EVALUATED","POSTPONE","no product requirement needs masks yet"),
("SAM 3","-","segmentation","SAM licence (custom)","SAM licence, gated",hf+"facebook/sam3","~3500","-","not evaluated","$0","NOT EVALUATED","REJECT for now","custom licence, gated, too large"),
("Marqo ecommerce-B","6854090a","cross-shot identity",A,A,hf+"Marqo/marqo-ecommerce-embeddings-B","812","M4 MPS","AUC 0.896 [0.839-0.952]; LOVO F1 0.832","$0","BENCHMARKED (AI pairs n=185)","KEEP (suggestions only)","best; overlaps DINOv2 CI"),
("DINOv2-small","ed25f3a3","cross-shot identity",A,A,hf+"facebook/dinov2-small","~88","M4 MPS","AUC 0.838 [0.758-0.913]","$0","BENCHMARKED (AI pairs)","FALLBACK",""),
("DINOv2-base","f9e44c81","cross-shot identity",A,A,hf+"facebook/dinov2-base","~346","M4 MPS","AUC 0.830","$0","BENCHMARKED (AI pairs)","REJECT","no better than small"),
("OpenCLIP B/32","1a25a446","cross-shot identity","MIT","MIT",hf+"laion/CLIP-ViT-B-32-laion2B-s34B-b79K","~600","M4 MPS","AUC 0.831","$0","BENCHMARKED (AI pairs)","REJECT",""),
("DINOv2-small","ed25f3a3","screen recognition",A,A,hf+"facebook/dinov2-small","~88","M4 MPS","hard sim top-1 0.655, top-5 0.960, kept at 5% FA 0.485","$0","BENCHMARKED (simulated)","PROTOTYPE LATER","best of four; far from shippable"),
("DINOv2-base","f9e44c81","screen recognition",A,A,hf+"facebook/dinov2-base","~346","M4 MPS","hard sim top-1 0.585","$0","BENCHMARKED (simulated)","REJECT",""),
("SigLIP2 base","75de2d55","screen recognition",A,A,hf+"google/siglip2-base-patch16-224","1501","M4 MPS","hard sim top-1 0.550","$0","BENCHMARKED (simulated)","REJECT",""),
("OpenCLIP B/32","1a25a446","screen recognition","MIT","MIT",hf+"laion/CLIP-ViT-B-32-laion2B-s34B-b79K","~600","M4 MPS","hard sim top-1 0.480","$0","BENCHMARKED (simulated)","REJECT",""),
("LightGlue + DISK/ALIKED","-","screen / instance verification",A,"DISK Apache-2.0; ALIKED BSD-3",gh+"cvg/LightGlue","?","-","not evaluated","$0","NOT EVALUATED","NEXT for camera track","never SuperPoint (restrictive)"),
("OpenCLIP B/32 garment crop (current main)","5ffa2fb+","similar retrieval","MIT","MIT","docs/MATCHING.md","~600","M4","teammate-reported top-3 95.2% catalogue-to-catalogue; not reproduced here","$0","TEAM-REPORTED","KEEP as 'similar' only","not real-screen performance"),
("Marqo fashionSigLIP","c56244cc","similar retrieval",A,A+"; training data unclear",hf+"Marqo/marqo-fashionSigLIP","?","-","not evaluated","$0","NOT EVALUATED","NEXT",""),
("FashionCLIP","7e3ba62c","similar retrieval","MIT (card)","MIT (card); Farfetch data terms unverified",hf+"patrickjohncyh/fashion-clip","?","-","not evaluated","$0","NOT EVALUATED","LATER","check training-data terms"),
("Logistic clip+colour+phash+ssim","repo","keyframes / duplicates","own","none","sceneseen/similarity.py","0","M4 CPU","AUC 0.985, held-out F1 0.952 (177 AI pairs)","$0","REPRODUCED","KEEP","1334 shots -> 831 unique"),
("Rules base_relevance","2026.10-4","commercial relevance","own","none","sceneseen/commercial/relevance.py","0","CPU","no human relevance labels exist","$0","NOT EVALUATED","KEEP as sort order","weights are expert guesses"),
("implicit / RecBole","-","recommendations","MIT","none",gh+"benfred/implicit","0","-","not evaluated: no interaction data","$0","NOT EVALUATED","POSTPONE","H&M data rules unverified; do not train a commercial model on it"),
("Qwen3-VL 2B / 4B","89644892 / ebb281ec","multimodal drafts",A,A,hf+"Qwen/Qwen3-VL-4B-Instruct","several GB","-","not evaluated (disk)","$0","NOT EVALUATED","LATER","draft captions only, never identity"),
("Claude Haiku 5.5 batch","API","multimodal drafts","API","API","research agent, platform.claude.com","0","cloud","not evaluated","~$0.026 per episode (257 frames)","NOT EVALUATED","DO NOT BUY YET","no measured gain"),
("Gemini 2.5 Flash-Lite batch","API","multimodal drafts","API","API","research agent, Google pricing page","0","cloud","not evaluated","~$0.026 per episode (257 frames)","NOT EVALUATED","DO NOT BUY YET","free tier trains on content"),
("AWS Rekognition DetectLabels","API","object labels","API","API","research agent, aws.amazon.com","0","cloud","not evaluated","~$0.26 per episode (257 frames)","NOT EVALUATED","REJECT","generic labels; weaker fit"),
("RunPod L4 / 4090","pod","GPU burst","-","-","research agent, runpod.io","-","cloud","not evaluated","$0.34-0.89 per hour","NOT EVALUATED","ONLY above ~500 episodes/month",""),
]
with open(O/"model_registry.csv","w",newline="") as f: w=csv.writer(f); w.writerow(H); w.writerows(L)
md="# Model registry\n\nStatus meanings: **BENCHMARKED** = run on this Mac in Phase 0; everything else was not. AI labels are not human ground truth.\n\n| "+" | ".join(H)+" |\n|"+"---|"*len(H)+"\n"+"".join("| "+" | ".join(x.replace("|","/") for x in r)+" |\n" for r in L)
(O/"MODEL_REGISTRY.md").write_text(md); print(len(L), all(len(r)==len(H) for r in L))
C="accuracy recall reliability speed memory complexity licensing cost scalability maintainability".split(); W=dict(zip(C,[20,15,12,8,5,8,15,7,5,5])); assert sum(W.values())==100
M={"1 Shots":{"TransNetV2":"5 5 4 3 4 5 4 5 4 4","PySceneDetect":"3 3 4 5 5 5 5 5 5 5"},
"2 Scenes":{"OpenCLIP 3f":"3 3 3 4 4 4 5 5 4 4","SigLIP2 1f":"2 2 2 3 2 4 5 5 4 4","DINOv2-s 1f":"2 2 2 5 5 4 5 5 4 4"},
"3 Keyframes/duplicates":{"Logistic (current)":"4 4 4 5 5 4 5 5 5 4"},
"4 Detection":{"OWLv2":"4 3 4 3 3 4 5 5 3 4","D-FINE-L":"2 2 4 5 4 4 2 5 5 3","OWLv2+D-FINE-L":"4 3 3 3 2 3 2 5 3 3","Grounding DINO t":"3 3 4 1 1 3 5 5 2 4"},
"7 Cross-shot identity":{"Marqo-B + human confirm":"3 3 4 4 4 4 4 5 4 4","DINOv2-s + human confirm":"3 2 4 5 5 4 5 5 4 4","one-per-type-per-scene":"2 4 2 5 5 5 5 5 5 5"},
"8 Screen recognition":{"DINOv2-s":"2 3 2 4 5 4 5 5 4 4","OpenCLIP":"1 2 2 5 3 4 5 5 4 4","SigLIP2":"2 2 2 3 2 4 5 5 3 4"}}
s="| Module | Option | "+" | ".join(f"{c} ({W[c]})" for c in C)+" | Weighted /5 |\n|---|---|"+"---|"*11+"\n"
for m,o in M.items():
    for k,v in o.items():
        v=list(map(int,v.split())); s+=f"| {m} | {k} | "+" | ".join(map(str,v))+f" | {sum(W[c]*x for c,x in zip(C,v))/100:.2f} |\n"
(O/"_matrix.md").write_text(s); print(s)
