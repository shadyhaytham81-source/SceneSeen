# 19 SRS change proposal (needs supervisor approval; nothing is redefined)

| SRS item | SRS says | Proposed | Reason |
|---|---|---|---|
| Scope | mobile/PWA; scan by screenshot or camera | keep in SRS as a separate track; add QR/social page first | camera not shippable on measured evidence |
| Exact/Similar results | Exact or Similar | Exact only from verified human records; Similar separate | NFR15 already requires it |
| Out of scope: furniture/decor, locations | excluded | Studio may record them; not in viewer scope | exposure reports need them |
| FR16 | licensed episodes out of scope | **conflict**: the pilot needs rights-cleared episodes | ask supervisor |
| FR20-21 crowd-sourced map | included | postpone | rights and moderation |
| NFR6 >= 85% detections | unqualified | state: human-labelled precision, held-out series, CI; add recall | 316 of 317 labels are AI |
| NFR7 top-3 >= 90% | unqualified | test on 200 real phone photos; catalogue-to-catalogue reported separately | shoot bias |
| NFR9 PDPL | compliance | add lawyer review and no-PII pilot | regulations now in force |
| NFR12 aggregated reports | aggregated | add Insights exposure report, no attribution | new product |
| Recommender Jan-Feb | planned | keep as experiment if a licensed dataset exists; H&M terms unverified | licence |
| New | - | object instances, evidence, rights records, publication rollback | six rules |

Ask: approve adding Studio/report as "supporting system", keep original FRs testable for grading, and record which FRs slip.
