# Model benchmark, 2026-12-25

189 labelled garments from 60 scenes, 9,692 products. Percent of garments; the first row is the app today.

| What is it | Looks like | Colour | Search | Product types | Type + colour, top 3 | Against the app (95 % range) | Type, top 3 | First result | Top 6 | Colour named |
|---|---|---|---|---|---|---|---|---|---|---|
| app | fashion_siglip | fashion_siglip | first_name | brand | 57.7 |  | 72.0 | 38.6 | 64.0 | 54.5 |
| app | fashion_siglip | moda | first_name | brand | 60.8 | +3.2 (+0.4 to +6.9) | 72.5 | 39.2 | 65.1 | 58.7 |
| owlv2_crop_half | fashion_siglip | moda | two_names | brand | 57.7 | +0.0 (-6.6 to +6.9) | 68.8 | 37.0 | 63.5 | 58.7 |
| owlv2_crop_half | fashion_siglip | moda | first_name | brand | 56.6 | -1.1 (-7.0 to +5.9) | 66.7 | 37.0 | 60.8 | 58.7 |
| app | moda | fashion_siglip | first_name | brand | 56.1 | -1.6 (-6.7 to +2.8) | 68.3 | 42.9 | 64.6 | 54.5 |
| app | moda | moda | first_name | brand | 56.1 | -1.6 (-7.0 to +3.6) | 68.3 | 45.0 | 64.6 | 58.7 |
| app_and_fashionpedia | fashion_siglip | moda | two_names | brand | 55.0 | -2.6 (-8.9 to +3.7) | 68.3 | 36.0 | 60.3 | 58.7 |
| owlv2_crop | fashion_siglip | moda | two_names | brand | 54.5 | -3.2 (-10.5 to +4.4) | 66.1 | 33.9 | 60.8 | 58.7 |
| owlv2_crop_half | moda | moda | two_names | brand | 54.5 | -3.2 (-11.2 to +4.8) | 66.1 | 40.7 | 62.4 | 58.7 |
| owlv2_crop | fashion_siglip | moda | first_name | brand | 53.4 | -4.2 (-10.8 to +3.3) | 63.5 | 33.9 | 57.7 | 58.7 |
| owlv2_crop_half | moda | fashion_siglip | two_names | brand | 53.4 | -4.2 (-11.0 to +2.6) | 66.1 | 38.6 | 63.0 | 54.5 |
| owlv2_crop_half | fashion_siglip | fashion_siglip | two_names | brand | 52.9 | -4.8 (-10.3 to +1.0) | 68.3 | 36.5 | 62.4 | 54.5 |
| app_and_fashionpedia | fashion_siglip | moda | first_name | brand | 52.9 | -4.8 (-10.0 to +1.0) | 63.5 | 36.0 | 57.1 | 58.7 |
| app_and_fashionpedia | moda | moda | two_names | brand | 52.9 | -4.8 (-11.9 to +2.8) | 66.7 | 41.3 | 58.7 | 58.7 |
| owlv2_crop_half | fashion_siglip | fashion_siglip | first_name | brand | 52.4 | -5.3 (-10.3 to +0.5) | 66.1 | 36.5 | 59.8 | 54.5 |
| app_and_fashionpedia | fashion_siglip | fashion_siglip | two_names | brand | 52.4 | -5.3 (-10.7 to +0.0) | 66.7 | 34.9 | 58.2 | 54.5 |
| owlv2_crop_half | moda | moda | first_name | brand | 51.9 | -5.8 (-13.3 to +2.1) | 62.4 | 40.7 | 58.7 | 58.7 |
| owlv2_crop | fashion_siglip | fashion_siglip | two_names | brand | 51.3 | -6.3 (-12.6 to +0.0) | 65.1 | 34.4 | 59.8 | 54.5 |
| owlv2_crop | moda | moda | two_names | brand | 51.3 | -6.3 (-15.0 to +2.2) | 63.0 | 39.2 | 59.8 | 58.7 |
| owlv2_crop_half | moda | fashion_siglip | first_name | brand | 51.3 | -6.3 (-13.1 to +0.5) | 62.4 | 38.6 | 59.3 | 54.5 |
| app_and_fashionpedia | moda | fashion_siglip | two_names | brand | 51.3 | -6.3 (-13.5 to +1.1) | 66.7 | 39.7 | 57.7 | 54.5 |
| owlv2_crop | fashion_siglip | fashion_siglip | first_name | brand | 50.3 | -7.4 (-13.1 to -1.0) | 62.4 | 34.4 | 57.1 | 54.5 |
| owlv2_crop | moda | fashion_siglip | two_names | brand | 50.3 | -7.4 (-14.9 to +0.0) | 63.0 | 37.0 | 59.8 | 54.5 |
| app_and_fashionpedia | moda | fashion_siglip | first_name | brand | 50.3 | -7.4 (-13.3 to -1.6) | 60.8 | 39.7 | 56.6 | 54.5 |
| app_and_fashionpedia | moda | moda | first_name | brand | 50.3 | -7.4 (-13.8 to -0.6) | 60.8 | 41.3 | 57.1 | 58.7 |
| app_and_fashionpedia | fashion_siglip | fashion_siglip | first_name | brand | 49.7 | -7.9 (-12.3 to -4.0) | 63.5 | 34.9 | 56.1 | 54.5 |
| fashionpedia_half | fashion_siglip | moda | two_names | brand | 49.2 | -8.5 (-16.7 to +0.0) | 65.1 | 27.0 | 56.1 | 58.7 |
| fashionpedia_half | moda | moda | two_names | brand | 49.2 | -8.5 (-17.5 to +1.3) | 64.6 | 34.4 | 56.6 | 58.7 |
| owlv2_crop | moda | moda | first_name | brand | 48.7 | -9.0 (-16.9 to -0.6) | 59.3 | 39.2 | 55.6 | 58.7 |
| owlv2_crop | moda | fashion_siglip | first_name | brand | 48.1 | -9.5 (-16.8 to -2.2) | 59.3 | 37.0 | 56.1 | 54.5 |
| fashionpedia_half | fashion_siglip | fashion_siglip | two_names | brand | 48.1 | -9.5 (-17.4 to -1.3) | 64.6 | 28.6 | 55.0 | 54.5 |
| fashionpedia_half | moda | fashion_siglip | two_names | brand | 47.6 | -10.1 (-18.9 to -0.5) | 64.6 | 33.9 | 57.1 | 54.5 |
| fashionpedia | fashion_siglip | moda | two_names | brand | 45.5 | -12.2 (-20.2 to -3.3) | 60.8 | 24.9 | 52.4 | 58.7 |
| fashionpedia | moda | moda | two_names | brand | 45.5 | -12.2 (-21.5 to -2.2) | 60.3 | 32.8 | 52.9 | 58.7 |
| fashionpedia | fashion_siglip | fashion_siglip | two_names | brand | 43.9 | -13.8 (-21.7 to -5.4) | 59.8 | 26.5 | 50.8 | 54.5 |
| fashionpedia | moda | fashion_siglip | two_names | brand | 43.9 | -13.8 (-22.8 to -3.9) | 60.3 | 32.3 | 53.4 | 54.5 |
| fashionpedia_half | fashion_siglip | moda | first_name | brand | 41.8 | -15.9 (-24.0 to -6.6) | 51.9 | 27.0 | 45.0 | 58.7 |
| fashionpedia_half | fashion_siglip | fashion_siglip | first_name | brand | 41.3 | -16.4 (-24.3 to -7.6) | 51.9 | 28.6 | 45.0 | 54.5 |
| fashionpedia_half | moda | fashion_siglip | first_name | brand | 40.2 | -17.5 (-26.1 to -7.7) | 50.3 | 33.9 | 45.5 | 54.5 |
| fashionpedia_half | moda | moda | first_name | brand | 40.2 | -17.5 (-26.2 to -7.7) | 50.3 | 34.4 | 45.0 | 58.7 |
| fashionpedia | fashion_siglip | moda | first_name | brand | 39.7 | -18.0 (-26.1 to -8.6) | 49.7 | 24.9 | 42.9 | 58.7 |
| fashionpedia | fashion_siglip | fashion_siglip | first_name | brand | 39.2 | -18.5 (-26.5 to -9.4) | 49.2 | 26.5 | 42.9 | 54.5 |
| fashionpedia | moda | fashion_siglip | first_name | brand | 38.1 | -19.6 (-28.5 to -9.8) | 48.1 | 32.3 | 43.4 | 54.5 |
| fashionpedia | moda | moda | first_name | brand | 38.1 | -19.6 (-28.4 to -9.6) | 48.1 | 32.8 | 42.9 | 58.7 |

Picking the winner on some scenes and scoring it on others gives **60.8** (app: 57.7). Trust this over the top row: the best of many is partly luck.

## Yes / Mid / No ratings

How often the better-rated of two products looks closer to the model (50 = a coin toss). The rated products were chosen by the app's model, so this is a rough guide.

- fashion_siglip: 62.7 (485 pairs)
- moda: 75.5 (485 pairs)

## One part swapped, everything else as in the app

| Part | Instead of | Type + colour, top 3 | Change (95 % range) |
|---|---|---|---|
| owlv2_crop | app (57.7) | 50.3 | -7.4 (-13.1 to -1.0) |
| owlv2_crop_half | app (57.7) | 52.4 | -5.3 (-10.3 to +0.5) |
| fashionpedia | owlv2_crop (50.3) | 39.2 | -11.1 (-18.6 to -2.5) |
| fashionpedia_half | owlv2_crop_half (52.4) | 41.3 | -11.1 (-18.6 to -2.6) |
| app_and_fashionpedia | app (57.7) | 49.7 | -7.9 (-12.3 to -4.0) |
| moda | fashion_siglip (57.7) | 56.1 | -1.6 (-6.7 to +2.8) |
| moda | fashion_siglip (57.7) | 60.8 | +3.2 (+0.4 to +6.9) |
| two_names | first_name (57.7) | 57.7 | +0.0 (+0.0 to +0.0) |

## Right type in the top 3, by garment

| Garment | How many | app | owlv2_crop | owlv2_crop_half | fashionpedia | fashionpedia_half | app_and_fashionpedia |
|---|---|---|---|---|---|---|---|
| shirt | 33 | 25 | 23 | 22 | 11 | 11 | 14 |
| jacket | 33 | 20 | 14 | 14 | 22 | 22 | 20 |
| trousers | 23 | 21 | 17 | 21 | 7 | 10 | 21 |
| tshirt | 15 | 9 | 9 | 9 | 8 | 8 | 5 |
| blazer | 14 | 10 | 11 | 11 | 8 | 8 | 9 |
| sweater | 14 | 13 | 13 | 13 | 6 | 6 | 13 |
| jewelry | 11 | 11 | 11 | 11 | 11 | 11 | 11 |
| dress | 6 | 4 | 3 | 3 | 3 | 3 | 4 |
| jeans | 4 | 2 | 3 | 3 | 1 | 1 | 2 |
| tank_top | 4 | 1 | 1 | 1 | 1 | 1 | 1 |
| bag | 4 | 2 | 2 | 2 | 2 | 2 | 2 |
| cap | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| shorts | 3 | 2 | 0 | 2 | 0 | 0 | 2 |
| vest | 3 | 3 | 1 | 1 | 0 | 0 | 3 |
| sweatshirt | 3 | 0 | 0 | 0 | 3 | 3 | 0 |
| hoodie | 3 | 2 | 1 | 1 | 1 | 1 | 2 |

What the columns mean:

- top3_both: right type and colour in the top 3 (the main score)
- top3_type: right type in the top 3
- first_both: first result has the right type and colour
- top6_both: right type and colour in the top 6
- type: right type is among those searched first
- colour: colour named right
