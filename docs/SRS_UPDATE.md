# SRS update (needs the supervisor's approval; the original SRS stays the reference)

| Requirement (SRS) | Status | Where / gap |
|---|---|---|
| FR1 guests can use it | done | all discovery without an account |
| FR3-FR8 scan, detect, match, results | done for indexed content | `POST /scans`; real phone photos not evaluated |
| FR4 tag the episode | done, changed | recognition suggests; manual choice always possible |
| FR11 tracked shop links | done | `/r/{product}` |
| FR13-FR14 recommendations, saved | done, simpler | rules, not a trained model (no interaction data; H&M terms unverified) |
| FR15 catalogue import (Shopify, WooCommerce, template) | done | brand dashboard |
| FR16 licensed episodes (was out of scope) | **scope change** | rights records enforced |
| FR17 verified items | done, stronger | evidence + second person + history |
| FR18-FR19 analytics, brand report | done | no identity, no attribution |
| FR20-FR21 crowd-sourced episode map | **not built** | rights and moderation; proposed to postpone |
| NFR1 scan under 5 s | measured on one Mac only | about 0.3 s recognition + 0.7 s detection, models warm |
| NFR6 detection 85% | **not established** | labels are AI-made; human labels needed |
| NFR7 top-3 90% | **not established on TV frames** | 95.2% is catalogue to catalogue |
| NFR8 recommender beats popularity | **not evaluated** | |
| NFR9 personal data law | design done, **legal review needed** | |
| NFR12 aggregated reports | done | |
| NFR15 never Exact unless confirmed | done | database constraints + tests |
| NFR22 only licensed or user frames | done | scans not stored; rights required |
| New: Studio, admin, QR, partner widget | **added scope** | |

Use cases, ERD and sequences: `docs/ARCHITECTURE.md`. Proposal with reasons: `docs/phase0/19_SRS_CHANGE_PROPOSAL.md`.
