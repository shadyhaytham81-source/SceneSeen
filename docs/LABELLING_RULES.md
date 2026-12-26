# Labelling rules (draft, 25 December 2026)

One set of rules for three jobs: labelling scans, checking catalogue products, and rating results. Judge only what you
can see. Ignore what the brand, the detector or the product name calls it.

## 1. What type is it?

Go down the list for that part of the body and stop at the first line that fits.

### Upper body

| Type | It is this if you see |
|---|---|
| Hoodie | A hood on soft sweatshirt fabric, with or without a zip |
| Blazer | Lapels and a tailored shape, ending around the hip |
| Coat | Outerwear reaching mid-thigh or lower |
| Jacket | Outerwear ending around the waist or hip: denim, leather, bomber, puffer, zip-up shell |
| Overshirt | A shirt collar and buttons in thick fabric, worn open or over another top |
| Vest | No sleeves, open or buttoned at the front, worn over something |
| Cardigan | Knitted, and opens all the way down the front |
| Sweater | Knitted: you can see the stitches, ribs or cables. "Pullover" and "jumper" are sweaters if knitted |
| Sweatshirt | Smooth, thick jersey with ribbed cuffs and hem, no hood |
| Polo | A collar with a short button opening at the neck only |
| Shirt | A collar or button band, with buttons all the way down. **Blouses are shirts** |
| Sports jersey | A team or sports kit top |
| Tank top | No sleeves, or thin straps |
| T-shirt | Short sleeves, no collar, no buttons |
| Long-sleeve tee | A T-shirt with long sleeves, in thin fabric |
| Knit top | Thin, close-fitting knit, such as a fine turtleneck |
| Top (other) | None of the above: corset, bandeau, off-shoulder, wrap |

### Lower body

| Type | It is this if you see |
|---|---|
| Skirt | One opening for both legs |
| Denim shorts | Denim ending at or above the knee |
| Sweat shorts, swim shorts | Shorts in sweatshirt fabric, or in swim fabric |
| Shorts | Any other pair ending at or above the knee |
| Jeans | Full-length denim |
| Sweatpants | Soft jersey, usually with a drawstring or cuffs |
| Leggings | Skin-tight and stretchy |
| Trousers | Everything else that is full length. **Pants, chinos and cargos are trousers** |

### Whole body

| Type | It is this if you see |
|---|---|
| Abaya | A long, loose outer robe, including kaftans and galabeyas |
| Nightgown | A loose sleeping dress |
| Jumpsuit | Top and trousers or shorts in one piece |
| Dress | Top and skirt in one piece |
| Suit | A matching blazer and trousers sold together |
| Two-piece set | Any other matching top and bottom sold together |

Can't see enough to choose (a sleeve, a blurred corner)? **Skip it.** Don't guess.

### Close types

These are easily confused, so mixing them up is a smaller mistake than any other pair.

- Shirt and overshirt
- Overshirt and jacket
- Jacket and blazer
- Jacket and coat
- Sweater and cardigan
- Sweater and sweatshirt
- Sweater and knit top
- Sweatshirt and hoodie
- T-shirt and polo
- T-shirt and long-sleeve tee
- Tank top and top (other)
- Trousers and jeans
- Trousers and sweatpants
- Shorts and denim shorts

## 2. Yes, Mid or No

Don't rate by feeling. Answer three questions and count. The page at `/label/rate` does the counting: you tap what is
different.

| Question | It counts as right if |
|---|---|
| **Type** | It is the same type by the list above |
| **Colour** | The main colour has the same name. Light and dark blue are both blue |
| **Style** | The pattern is the same kind (plain, striped, checked, printed), **and** at most one of these differs: sleeve length, length or fit, neckline or closure, material look (denim, knit, leather, smooth) |

| Rating | When |
|---|---|
| **Yes** | All three are right |
| **Mid** | Exactly two are right. If type is the wrong one, it must be a close type |
| **No** | Anything else |

Examples, for a plain blue denim shirt on screen:

| Product | Type | Colour | Style | Rating |
|---|---|---|---|---|
| Blue denim shirt, looser fit | right | right | right | Yes |
| Black denim shirt | right | wrong | right | Mid |
| Blue striped cotton shirt | right | right | wrong | Mid |
| Blue denim overshirt | close | right | right | Mid |
| Black striped shirt | right | wrong | wrong | No |
| Blue jeans | wrong, not close | right | right | No |

Ignore brand, price, the model wearing it and the photo quality.

## 3. Checking that the rules work

1. Two people rate the same 30 garments separately.
2. Count how often they gave the same rating.
3. Below 80 %, look at the ones you disagreed on, fix the wording above, and repeat with 30 new garments.
