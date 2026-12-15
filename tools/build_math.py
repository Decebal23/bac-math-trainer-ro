"""Build data/questions.json and data/categories.json from data/official/*.json.

Run from anywhere:   python -I tools/build_math.py

Input : data/official/<year>_<session>.json  (one per paper, see the item format in the file header)
Output: data/questions.json  {"version", "items", "papers"}
        data/categories.json {"categories", "guide"}
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OFFICIAL = ROOT / "data" / "official"
OUT_Q = ROOT / "data" / "questions.json"
OUT_C = ROOT / "data" / "categories.json"
POINTS = 5

# id, name (as written by the transcription step), color, what you must master
CATS = [
    ("complex", "Complex numbers", "#8b6bff", [
        r"$z=a+bi$: $\overline{z}$, $|z|^2=z\cdot\overline{z}$ and $i^2=-1$. Powers of $i$ repeat every four: $i^{4k+r}=i^r$.",
        r"Roots of unity: $z^n=1$ gives $z_k=\cos\frac{2k\pi}{n}+i\sin\frac{2k\pi}{n}$. Cube roots: $1+\varepsilon+\varepsilon^2=0$.",
        r"Modulus is multiplicative: $|z_1z_2|=|z_1||z_2|$; $|z|=\sqrt{a^2+b^2}$. Write the form the statement asks for.",
        r"Geometry: $|z-z_0|=r$ is a circle, $|z-a|=|z-b|$ is the perpendicular bisector of $[AB]$.",
    ]),
    ("exp-log", "Exponentials and logarithms", "#f59e0b", [
        r"Exponent laws: $a^{m}a^{n}=a^{m+n}$, $(a^m)^n=a^{mn}$. Solve $a^{f(x)}=a^{g(x)}$ by $f(x)=g(x)$ only when $a>0$, $a\neq 1$.",
        r"Logarithms exist only for positive arguments: state the domain before you solve $\log_a f(x)=\log_a g(x)$.",
        r"Substitution $t=a^x$ turns $a^{2x}+ba^x+c=0$ into a quadratic; discard roots with $t\le 0$.",
        r"Monotonicity: for $a>1$, $a^x$ is increasing; for $0<a<1$ it is decreasing. Use it to compare numbers.",
    ]),
    ("quadratic", "Quadratic functions and equations", "#ef4444", [
        r"Vieta: $x_1+x_2=-\frac{b}{a}$, $x_1x_2=\frac{c}{a}$. Compute $x_1^2+x_2^2=(x_1+x_2)^2-2x_1x_2$ instead of finding the roots.",
        r"Discriminant $\Delta=b^2-4ac$ decides the number of real roots; $\Delta\ge 0$ is needed for any real-root argument.",
        r"Vertex $x_V=-\frac{b}{2a}$. The sign of $a$ decides whether the parabola has a minimum or a maximum.",
        r"Sign table: $ax^2+bx+c\ge 0$ on $\mathbb{R}$ requires $a>0$ and $\Delta\le 0$.",
    ]),
    ("progressions", "Progressions", "#10b981", [
        r"Arithmetic: $a_n=a_1+(n-1)r$, $S_n=\frac{n(a_1+a_n)}{2}$. Geometric: $a_n=a_1q^{n-1}$, $S_n=a_1\frac{q^n-1}{q-1}$, $q\neq 1$.",
        r"Three numbers in progression: write them as $a-r,\ a,\ a+r$ (or $a/q,\ a,\ aq$) to save steps.",
        r"Recognise the progression from a condition on $a_k$ and $S_k$, then solve the system for $a_1$ and $r$ (or $q$).",
        r"A sum of terms in a given progression: check the number of terms $n$ (off-by-one is the usual loss).",
    ]),
    ("combinatorics", "Combinatorics and probability", "#3b82f6", [
        r"Counting: $A_n^k=\frac{n!}{(n-k)!}$, $C_n^k=\frac{n!}{k!(n-k)!}$. Choose the right one: order matters for $A$, not for $C$.",
        r"Probability: $P(A)=\frac{\text{favourable}}{\text{possible}}$ with equally likely outcomes; $P(A\cup B)=P(A)+P(B)-P(A\cap B)$.",
        r"Binomial: $(a+b)^n=\sum_{k=0}^{n}C_n^k a^{n-k}b^k$. General term $T_{k+1}=C_n^k a^{n-k}b^k$.",
        r"Complementary counting and the complement event: $P(\bar A)=1-P(A)$ often saves a whole case analysis.",
    ]),
    ("vectors", "Vectors and analytic geometry", "#06b6d4", [
        r"Vectors: $\overrightarrow{AB}=B-A$; $\vec u\cdot\vec v=x_1x_2+y_1y_2$; collinearity $\frac{x_1}{x_2}=\frac{y_1}{y_2}$ (or the determinant form).",
        r"Line through $A(x_0,y_0)$ with direction $(m,n)$; the equation $ax+by+c=0$ gives the normal $(a,b)$. Parallel lines share the direction.",
        r"Distance from $M(x_0,y_0)$ to $ax+by+c=0$ is $d=\frac{|ax_0+by_0+c|}{\sqrt{a^2+b^2}}$.",
        r"Area of a triangle: $\frac{1}{2}\left|\det(\overrightarrow{AB},\overrightarrow{AC})\right|$. Midpoint: $M=\left(\frac{x_A+x_B}{2},\frac{y_A+y_B}{2}\right)$.",
    ]),
    ("trig", "Trigonometry", "#ec4899", [
        r"Fundamental identity: $\sin^2x+\cos^2x=1$; $\tan x=\frac{\sin x}{\cos x}$. Know the special values for $\frac{\pi}{6},\frac{\pi}{4},\frac{\pi}{3}$.",
        r"Addition formulas and double angle: $\sin 2x=2\sin x\cos x$, $\cos 2x=\cos^2x-\sin^2x$.",
        r"Triangle relations: law of sines $\frac{a}{\sin A}=2R$, law of cosines $a^2=b^2+c^2-2bc\cos A$.",
        r"Equations: list all solutions in the given interval and check the domain (for $\tan$, $\cos x\neq 0$).",
    ]),
    ("functions", "Functions", "#84cc16", [
        r"Injective: $f(x_1)=f(x_2)\Rightarrow x_1=x_2$. Surjective: every $y$ in the codomain has a preimage. Prove both for bijectivity.",
        r"Inverse: $f^{-1}(t)=x \iff f(x)=t$ within the domain. Check $f\circ f^{-1}=\mathrm{id}$ on the right set.",
        r"Composition $(g\circ f)(x)=g(f(x))$: compute the inner function first, and keep its domain.",
        r"Equations with radicals or modulus: isolate the root, square with the domain condition, and check every solution back in the original equation.",
    ]),
    ("matrices", "Matrices and determinants", "#f97316", [
        r"$2\times 2$ determinant: $\det\begin{pmatrix}a&b\\c&d\end{pmatrix}=ad-bc$. For $3\times 3$ use the expansion along a row with the sign $(-1)^{i+j}$.",
        r"Matrix product is not commutative: $AB\neq BA$ in general. $\det(AB)=\det A\cdot\det B$, $\det(A^T)=\det A$.",
        r"Inverse of $2\times 2$: $A^{-1}=\frac{1}{\det A}\begin{pmatrix}d&-b\\-c&a\end{pmatrix}$, exists iff $\det A\neq 0$.",
        r"Powers and identities: $A^n$ by finding $A^2$ and a pattern, or by $A=I+N$ with $N^2=0$ when the statement suggests it.",
    ]),
    ("systems", "Systems of linear equations", "#a855f7", [
        r"Cramer: if $\Delta=\det(A)\neq 0$, then $x_i=\frac{\Delta_i}{\Delta}$. If $\Delta=0$, discuss the parameter separately.",
        r"Rouché-Capelli: compare $\operatorname{rank}(A)$ with $\operatorname{rank}(A|B)$ to decide compatibility and the number of solutions.",
        r"Gauss elimination: keep an equivalent system at each step and write the final solution set with parameters.",
        r"Homogeneous systems always have $x=0$; they have nonzero solutions iff $\det A=0$.",
    ]),
    ("groups", "Laws of composition and groups", "#14b8a6", [
        r"Associative, commutative, identity $e$ and inverses: prove each property from the definition $x*y=\ldots$ with explicit algebra.",
        r"Group test: closure, associativity, identity and inverse for every element. Show the inverse explicitly.",
        r"Morphisms and finite groups: order of an element $x^n=e$; a subgroup needs $e$ and closure under the operation and inverses.",
        r"Monoid or group? A set with an operation is a group only if every element has an inverse in the same set.",
    ]),
    ("polynomials", "Polynomials", "#eab308", [
        r"Remainder theorem: $f(a)$ is the remainder of $f$ divided by $x-a$. Use it to find unknown coefficients.",
        r"Vieta for cubics: $x_1+x_2+x_3=-\frac{b}{a}$, $x_1x_2+x_1x_3+x_2x_3=\frac{c}{a}$, $x_1x_2x_3=-\frac{d}{a}$.",
        r"Division and roots: a root $\alpha$ gives $(x-\alpha)\mid f(x)$. Factor first, then solve.",
        r"Rational roots: the candidates are $\pm\frac{p}{q}$ with $p\mid d$ and $q\mid a$.",
    ]),
    ("limits", "Limits of functions", "#0ea5e9", [
        r"Indeterminate forms $\frac{0}{0}$ and $\frac{\infty}{\infty}$: factor, simplify or divide by the highest power before you conclude.",
        r"Standard limits: $\lim_{x\to 0}\frac{\sin x}{x}=1$, $\lim_{x\to\infty}\left(1+\frac{1}{x}\right)^x=e$.",
        r"One-sided limits for piecewise functions and for $|x|$, $\frac{1}{x}$ at $0$. Compare left and right limits.",
        r"Asymptotes: $\lim_{x\to\infty} f(x)=L$ gives $y=L$; a vertical asymptote needs an infinite one-sided limit.",
    ]),
    ("sequences", "Sequences and their limits", "#22c55e", [
        r"Monotonic sequence: study $a_{n+1}-a_n$ (or $\frac{a_{n+1}}{a_n}$ for positive terms) for the sign.",
        r"Bounded: give explicit bounds with proof. A monotonic bounded sequence converges; state the theorem you use.",
        r"Recurrent sequences: prove a closed form by induction, then compute the limit from the formula.",
        r"Squeeze theorem: sandwich $a_n$ between two sequences with the same limit.",
    ]),
    ("derivatives", "Derivatives", "#f43f5e", [
        r"Rules: $(uv)'=u'v+uv'$, $\left(\frac{u}{v}\right)'=\frac{u'v-uv'}{v^2}$, $(f\circ g)'=(f'\circ g)\cdot g'$.",
        r"Tangent line at $x_0$: $y=f'(x_0)(x-x_0)+f(x_0)$. Check that $x_0$ is in the domain of $f$.",
        r"L'Hôpital for $\frac{0}{0}$ and $\frac{\infty}{\infty}$: differentiate numerator and denominator, then recheck the form.",
        r"Derivative of $|x|$ or piecewise functions at a junction point: compare the one-sided derivatives.",
    ]),
    ("study", "Function study with derivatives", "#6366f1", [
        r"Monotonicity: $f'\ge 0$ on an interval means increasing; the sign table of $f'$ gives the intervals and the extremes.",
        r"Extremes: local extremes where $f'$ changes sign; convexity from $f''$. Inflection points where $f''$ changes sign.",
        r"Inequalities by derivatives: study $g(x)=f(x)-h(x)$ and show $g\ge 0$ through its minimum.",
        r"Number of solutions of $f(x)=m$: read the variation table and count the crossings with the horizontal line $y=m$.",
    ]),
    ("antiderivatives", "Antiderivatives", "#d946ef", [
        r"Primitive: $F'=f$ on an interval. Standard: $\int x^n\,dx=\frac{x^{n+1}}{n+1}+C$ for $n\neq -1$, $\int\frac{dx}{x}=\ln|x|+C$.",
        r"Integration by parts: $\int u\,dv=uv-\int v\,du$. Choose $u$ as the factor that becomes simpler when differentiated.",
        r"Substitution $t=g(x)$: rewrite $dx$ in terms of $dt$ and change the integration variable consistently.",
        r"Rational functions: decompose into partial fractions; never forget the constant $C$.",
    ]),
    ("integrals", "Definite integrals", "#64748b", [
        r"Newton-Leibniz: $\int_a^b f(x)\,dx=F(b)-F(a)$. Apply it only to a continuous $f$ on $[a,b]$.",
        r"Area between curves: $A=\int_a^b|f(x)-g(x)|\,dx$; find the intersection points first.",
        r"Properties: $\int_a^a f=0$, $\int_a^b f=-\int_b^a f$, and additivity over intervals. Use symmetry of even or odd integrands.",
        r"Limits of integrals and inequalities: compare $f$ with a simpler bound before you integrate.",
    ]),
]

GUIDE = r"""# Perfect 10 guide: Bac math

## The paper you will sit (M_mate-info)

| Part | Items | Points | Notes |
|---|---|---|---|
| Oficiu | - | 10 | free |
| **I** | 6 short items × 5 p | 30 | final answers only, but write the key step |
| **II** | 2 problems × 3 items × 5 p | 30 | algebra, analysis, geometry, with proofs |
| **III** | 2 problems × 3 items × 5 p | 30 | matrices, groups, limits, integrals |

Every item is worth 5 points. The barem gives partial credit for each step, so a correct method with a small slip still scores most of the points.

## Tips that cost points when missed

- **Write every step the barem scores.** Partial credit is given for the correct setup, not only for the final answer.
- **Check domain conditions**: denominators, square roots, logarithms, and $a>0$, $a\neq 1$ for exponentials.
- **Simplify final answers** and give them in the form the statement asks: intervals, sets, exact values such as $\frac{\pi}{4}$ or $\sqrt{2}$.
- **Verify** a solution by substitution when the statement allows it, especially for equations with radicals or modulus.
- **Watch the notation**: $(3,+\infty)$ is an open interval, $\{-1,2\}$ is a set, and $z_3$ is not $z^3$.
"""


def label_key(label):
    m = re.match(r"(III|II|I)\.(\d+)([a-z]?)$", label)
    if not m:
        raise SystemExit("bad label: " + label)
    return ({"I": 1, "II": 2, "III": 3}[m.group(1)], int(m.group(2)), m.group(3))


def has_unclosed_dollar(s):
    # count $ that are not escaped; $$ counts as two
    return s.count("$") % 2 == 1


def main():
    cat_by_name = {name: cid for cid, name, _, _ in CATS}
    cat_info = {cid: (name, color, master) for cid, name, color, master in CATS}
    files = sorted(OFFICIAL.glob("*.json"))
    if not files:
        raise SystemExit("no paper files in " + str(OFFICIAL))

    items, papers, warnings = [], [], []
    notes_count = 0
    for f in files:
        d = json.loads(f.read_text(encoding="utf8"))
        paper = d["paper"]
        m = re.match(r"^(\d{4}) (.+)$", paper)
        if not m:
            raise SystemExit("cannot read year/session from paper name: " + paper)
        year, session = int(m.group(1)), m.group(2)
        pid = paper.replace(" ", "_")
        labels = sorted(d["items"].keys(), key=label_key)
        if len(labels) != 18:
            warnings.append(f"{paper}: {len(labels)} items (expected 18)")
        paper_ids = []
        for label in labels:
            it = d["items"][label]
            cat = it.get("category", "")
            if cat not in cat_by_name:
                raise SystemExit(f"{paper} {label}: unknown category {cat!r}")
            cid = cat_by_name[cat]
            accepted = [a for a in (it.get("accepted") or []) if str(a).strip()]
            stem = (it.get("stem") or "").strip()
            statement = it.get("statement", "").strip()
            statement = stem + "\n\n" + statement if stem else statement
            answer = (it.get("answer") or "").strip()
            solution = (it.get("solution") or "").strip()
            barem = (it.get("barem") or "").strip()
            answer_md = ("$" + answer + "$\n\n" if answer else "") + solution + ("\n\n**Barem:** " + barem if barem else "")
            mcq = it.get("kind") == "mcq" and it.get("options")
            qid = f"{pid}|{label}"
            for field, text in (("statement", statement), ("answer", answer_md)):
                if has_unclosed_dollar(text):
                    warnings.append(f"{qid}: unclosed $ in {field}")
            if it.get("kind") == "proof" and accepted:
                warnings.append(f"{qid}: proof item has accepted values")
            items.append({
                "id": qid,
                "item": label,
                "paper": paper,
                "year": year,
                "session": session,
                "subject": re.match(r"(III|II|I)", label).group(1),
                "category": cid,
                "points": POINTS,
                "title": f"{cat_info[cid][0]} · {label}",
                "statement": statement,
                "asked": "",
                "prompt": "",
                "kind": "mcq" if mcq else ("typed" if accepted else "open"),
                "typed": accepted,
                "options": it["options"] if mcq else None,
                "correct": it.get("correct") if mcq else None,
                "answer": answer_md,
                "trap": (it.get("trap") or "").strip(),
                "skill": "",  # barem shown after answering (in answer), not as a pre-answer hint
                "study": cat_info[cid][0],
                "code": [],
                "layoutOld": False,
                "thin": False,
                "partial": False,
            })
            paper_ids.append(qid)
        papers.append({
            "paper": paper, "year": year, "session": session, "layoutOld": False,
            "items": paper_ids, "points": POINTS * len(paper_ids),
        })
        if d.get("notes"):
            notes_count += 1

    # newest year first; within a year, keep session order by name
    papers.sort(key=lambda p: (-p["year"], p["paper"]))

    # categories: only those used in the data
    used = Counter(it["category"] for it in items)
    weight = Counter()
    for it in items:
        weight[it["category"]] += it["points"]
    categories = []
    for cid, name, color, master in CATS:
        if not used[cid]:
            continue
        categories.append({
            "id": cid, "name": name, "color": color,
            "note": f"Bac category - {name}", "master": master,
            "weight": weight[cid], "count": used[cid],
            "vaultItems": used[cid], "vaultPoints": weight[cid],
        })

    OUT_Q.write_text(json.dumps({"version": 1, "items": items, "papers": papers}, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    OUT_C.write_text(json.dumps({"categories": categories, "guide": GUIDE}, ensure_ascii=False, indent=1), encoding="utf8")

    typed = sum(1 for it in items if it["kind"] == "typed")
    print(f"papers: {len(papers)}  items: {len(items)}  typed: {typed}  open: {len(items) - typed}")
    print("per category (items / points):")
    for c in categories:
        print(f"  {c['id']:<16} {c['count']:>4} / {c['weight']:>4}  {c['name']}")
    print(f"papers with transcription notes: {notes_count} (kept in data/official/*.json)")
    if warnings:
        print("warnings:")
        for w in warnings:
            print("  " + w)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
