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
RO = ROOT / "data" / "ro"  # Romanian solution/trap/barem, keyed like official/
OUT_Q = ROOT / "data" / "questions.json"
OUT_C = ROOT / "data" / "categories.json"
POINTS = 5

# id, name (as written by the transcription step), color, what you must master
CATS = [
    ("complex", "Complex numbers", "#8b6bff", [
        r"$z=a+bi$: $\overline{z}$, $|z|^2=z\cdot\overline{z}$ și $i^2=-1$. Puterile lui $i$ se repetă din patru în patru: $i^{4k+r}=i^r$.",
        r"Rădăcinile unității: $z^n=1$ dă $z_k=\cos\frac{2k\pi}{n}+i\sin\frac{2k\pi}{n}$. Rădăcini cubice: $1+\varepsilon+\varepsilon^2=0$.",
        r"Modulul este multiplicativ: $|z_1z_2|=|z_1||z_2|$; $|z|=\sqrt{a^2+b^2}$. Scrie forma pe care o cere enunțul.",
        r"Geometrie: $|z-z_0|=r$ este un cerc, iar $|z-a|=|z-b|$ este mediatoarea segmentului $[AB]$.",
    ]),
    ("exp-log", "Exponentials and logarithms", "#f59e0b", [
        r"Legile exponenților: $a^{m}a^{n}=a^{m+n}$, $(a^m)^n=a^{mn}$. Rezolvă $a^{f(x)}=a^{g(x)}$ prin $f(x)=g(x)$ doar dacă $a>0$, $a\neq 1$.",
        r"Logaritmii există doar pentru argumente pozitive: stabilește domeniul înainte de a rezolva $\log_a f(x)=\log_a g(x)$.",
        r"Substituția $t=a^x$ transformă $a^{2x}+ba^x+c=0$ într-o ecuație de gradul doi; elimină rădăcinile cu $t\le 0$.",
        r"Monotonie: pentru $a>1$, $a^x$ este crescătoare; pentru $0<a<1$ este descrescătoare. Folosește-o pentru a compara numere.",
    ]),
    ("quadratic", "Quadratic functions and equations", "#ef4444", [
        r"Relațiile lui Viète: $x_1+x_2=-\frac{b}{a}$, $x_1x_2=\frac{c}{a}$. Calculează $x_1^2+x_2^2=(x_1+x_2)^2-2x_1x_2$ în loc să afli rădăcinile.",
        r"Discriminantul $\Delta=b^2-4ac$ decide numărul de rădăcini reale; $\Delta\ge 0$ este necesar pentru orice argument cu rădăcini reale.",
        r"Vârful $x_V=-\frac{b}{2a}$. Semnul lui $a$ decide dacă parabola are un minim sau un maxim.",
        r"Tabel de semn: $ax^2+bx+c\ge 0$ pe $\mathbb{R}$ cere $a>0$ și $\Delta\le 0$.",
    ]),
    ("progressions", "Progressions", "#10b981", [
        r"Aritmetică: $a_n=a_1+(n-1)r$, $S_n=\frac{n(a_1+a_n)}{2}$. Geometrică: $a_n=a_1q^{n-1}$, $S_n=a_1\frac{q^n-1}{q-1}$, $q\neq 1$.",
        r"Trei numere în progresie: scrie-le ca $a-r,\ a,\ a+r$ (sau $a/q,\ a,\ aq$) ca să economisești pași.",
        r"Recunoaște progresia dintr-o condiție asupra lui $a_k$ și $S_k$, apoi rezolvă sistemul pentru $a_1$ și $r$ (sau $q$).",
        r"Suma unor termeni dintr-o progresie: verifică numărul de termeni $n$ (greșeala de o unitate este cea mai frecventă).",
    ]),
    ("combinatorics", "Combinatorics and probability", "#3b82f6", [
        r"Numărare: $A_n^k=\frac{n!}{(n-k)!}$, $C_n^k=\frac{n!}{k!(n-k)!}$. Alege formula potrivită: ordinea contează pentru $A$, nu pentru $C$.",
        r"Probabilitate: $P(A)=\frac{\text{favourable}}{\text{possible}}$ pentru cazuri egal probabile; $P(A\cup B)=P(A)+P(B)-P(A\cap B)$.",
        r"Binomul: $(a+b)^n=\sum_{k=0}^{n}C_n^k a^{n-k}b^k$. Termenul general $T_{k+1}=C_n^k a^{n-k}b^k$.",
        r"Numărare prin complementară și evenimentul contrar: $P(\bar A)=1-P(A)$ economisește adesea o analiză de cazuri întreagă.",
    ]),
    ("vectors", "Vectors and analytic geometry", "#06b6d4", [
        r"Vectori: $\overrightarrow{AB}=B-A$; $\vec u\cdot\vec v=x_1x_2+y_1y_2$; coliniaritate $\frac{x_1}{x_2}=\frac{y_1}{y_2}$ (sau forma cu determinant).",
        r"Dreapta prin $A(x_0,y_0)$ cu direcția $(m,n)$; ecuația $ax+by+c=0$ dă normala $(a,b)$. Dreptele paralele au aceeași direcție.",
        r"Distanța de la $M(x_0,y_0)$ la $ax+by+c=0$ este $d=\frac{|ax_0+by_0+c|}{\sqrt{a^2+b^2}}$.",
        r"Aria unui triunghi: $\frac{1}{2}\left|\det(\overrightarrow{AB},\overrightarrow{AC})\right|$. Mijlocul: $M=\left(\frac{x_A+x_B}{2},\frac{y_A+y_B}{2}\right)$.",
    ]),
    ("trig", "Trigonometry", "#ec4899", [
        r"Identitatea fundamentală: $\sin^2x+\cos^2x=1$; $\tan x=\frac{\sin x}{\cos x}$. Cunoaște valorile speciale pentru $\frac{\pi}{6},\frac{\pi}{4},\frac{\pi}{3}$.",
        r"Formule de adunare și de unghi dublu: $\sin 2x=2\sin x\cos x$, $\cos 2x=\cos^2x-\sin^2x$.",
        r"Relații în triunghi: teorema sinusurilor $\frac{a}{\sin A}=2R$, teorema cosinusului $a^2=b^2+c^2-2bc\cos A$.",
        r"Ecuații: enumeră toate soluțiile din intervalul dat și verifică domeniul (pentru $\tan$, $\cos x\neq 0$).",
    ]),
    ("functions", "Functions", "#84cc16", [
        r"Injectivă: $f(x_1)=f(x_2)\Rightarrow x_1=x_2$. Surjectivă: fiecare $y$ din codomeniu are o preimagine. Demonstrează ambele pentru bijectivitate.",
        r"Inversa: $f^{-1}(t)=x \iff f(x)=t$ în domeniu. Verifică $f\circ f^{-1}=\mathrm{id}$ pe mulțimea potrivită.",
        r"Compunerea $(g\circ f)(x)=g(f(x))$: calculează mai întâi funcția interioară și păstrează domeniul ei.",
        r"Ecuații cu radicali sau modul: izolează radicalul, ridică la pătrat cu condiția de domeniu și verifică fiecare soluție în ecuația inițială.",
    ]),
    ("matrices", "Matrices and determinants", "#f97316", [
        r"Determinant $2\times 2$: $\det\begin{pmatrix}a&b\\c&d\end{pmatrix}=ad-bc$. Pentru $3\times 3$ folosește dezvoltarea după o linie, cu semnul $(-1)^{i+j}$.",
        r"Produsul de matrice nu este comutativ: $AB\neq BA$ în general. $\det(AB)=\det A\cdot\det B$, $\det(A^T)=\det A$.",
        r"Inversa unei matrice $2\times 2$: $A^{-1}=\frac{1}{\det A}\begin{pmatrix}d&-b\\-c&a\end{pmatrix}$, există dacă și numai dacă $\det A\neq 0$.",
        r"Puteri și identități: $A^n$ se află calculând $A^2$ și găsind o regularitate sau scriind $A=I+N$ cu $N^2=0$, când enunțul sugerează asta.",
    ]),
    ("systems", "Systems of linear equations", "#a855f7", [
        r"Cramer: dacă $\Delta=\det(A)\neq 0$, atunci $x_i=\frac{\Delta_i}{\Delta}$. Dacă $\Delta=0$, discută parametrul separat.",
        r"Rouché-Capelli: compară $\operatorname{rank}(A)$ cu $\operatorname{rank}(A|B)$ pentru a decide compatibilitatea și numărul de soluții.",
        r"Eliminarea Gauss: păstrează la fiecare pas un sistem echivalent și scrie mulțimea finală de soluții cu parametri.",
        r"Sistemele omogene au mereu soluția $x=0$; au soluții nenule dacă și numai dacă $\det A=0$.",
    ]),
    ("groups", "Laws of composition and groups", "#14b8a6", [
        r"Asociativitate, comutativitate, element neutru $e$ și simetrice: demonstrează fiecare proprietate din definiția $x*y=\ldots$, cu calcul algebric explicit.",
        r"Testul de grup: parte stabilă, asociativitate, element neutru și simetric pentru fiecare element. Arată explicit simetricul.",
        r"Morfisme și grupuri finite: ordinul unui element $x^n=e$; un subgrup trebuie să conțină $e$ și să fie stabil la operație și la simetrice.",
        r"Monoid sau grup? O mulțime cu operație este grup doar dacă fiecare element are simetric în aceeași mulțime.",
    ]),
    ("polynomials", "Polynomials", "#eab308", [
        r"Teorema restului: $f(a)$ este restul împărțirii lui $f$ la $x-a$. Folosește-o pentru a afla coeficienții necunoscuți.",
        r"Relațiile lui Viète pentru ecuații de gradul trei: $x_1+x_2+x_3=-\frac{b}{a}$, $x_1x_2+x_1x_3+x_2x_3=\frac{c}{a}$, $x_1x_2x_3=-\frac{d}{a}$.",
        r"Împărțire și rădăcini: o rădăcină $\alpha$ dă $(x-\alpha)\mid f(x)$. Descompune mai întâi, apoi rezolvă.",
        r"Rădăcini raționale: candidații sunt $\pm\frac{p}{q}$ cu $p\mid d$ și $q\mid a$.",
    ]),
    ("limits", "Limits of functions", "#0ea5e9", [
        r"Forme nedeterminate $\frac{0}{0}$ și $\frac{\infty}{\infty}$: factorizează, simplifică sau împarte la cea mai mare putere înainte de a concluziona.",
        r"Limite standard: $\lim_{x\to 0}\frac{\sin x}{x}=1$, $\lim_{x\to\infty}\left(1+\frac{1}{x}\right)^x=e$.",
        r"Limite laterale pentru funcții definite pe porțiuni și pentru $|x|$, $\frac{1}{x}$ în $0$. Compară limitele la stânga și la dreapta.",
        r"Asimptote: $\lim_{x\to\infty} f(x)=L$ dă $y=L$; o asimptotă verticală cere o limită laterală infinită.",
    ]),
    ("sequences", "Sequences and their limits", "#22c55e", [
        r"Șir monoton: studiază semnul lui $a_{n+1}-a_n$ (sau $\frac{a_{n+1}}{a_n}$ pentru termeni pozitivi).",
        r"Șir mărginit: dă margini explicite, cu demonstrație. Un șir monoton și mărginit este convergent; enunță teorema folosită.",
        r"Șiruri recurente: demonstrează o formă închisă prin inducție, apoi calculează limita din formulă.",
        r"Teorema cleștelui: prinde $a_n$ între două șiruri cu aceeași limită.",
    ]),
    ("derivatives", "Derivatives", "#f43f5e", [
        r"Reguli: $(uv)'=u'v+uv'$, $\left(\frac{u}{v}\right)'=\frac{u'v-uv'}{v^2}$, $(f\circ g)'=(f'\circ g)\cdot g'$.",
        r"Tangenta în $x_0$: $y=f'(x_0)(x-x_0)+f(x_0)$. Verifică faptul că $x_0$ aparține domeniului lui $f$.",
        r"Regula lui L'Hôpital pentru $\frac{0}{0}$ și $\frac{\infty}{\infty}$: derivează numărătorul și numitorul, apoi reverifică forma.",
        r"Derivata lui $|x|$ sau a funcțiilor definite pe porțiuni într-un punct de joncțiune: compară derivatele laterale.",
    ]),
    ("study", "Function study with derivatives", "#6366f1", [
        r"Monotonie: $f'\ge 0$ pe un interval înseamnă crescătoare; tabelul de semn al lui $f'$ dă intervalele și extremele.",
        r"Extreme: extreme locale acolo unde $f'$ își schimbă semnul; convexitatea din $f''$. Puncte de inflexiune acolo unde $f''$ își schimbă semnul.",
        r"Inegalități prin derivate: studiază $g(x)=f(x)-h(x)$ și arată că $g\ge 0$ prin minimul său.",
        r"Numărul de soluții ale lui $f(x)=m$: citește tabelul de variație și numără intersecțiile cu dreapta orizontală $y=m$.",
    ]),
    ("antiderivatives", "Antiderivatives", "#d946ef", [
        r"Primitivă: $F'=f$ pe un interval. Standard: $\int x^n\,dx=\frac{x^{n+1}}{n+1}+C$ pentru $n\neq -1$, $\int\frac{dx}{x}=\ln|x|+C$.",
        r"Integrare prin părți: $\int u\,dv=uv-\int v\,du$. Alege $u$ ca fiind factorul care se simplifică prin derivare.",
        r"Substituția $t=g(x)$: exprimă $dx$ în funcție de $dt$ și schimbă consecvent variabila de integrare.",
        r"Funcții raționale: descompune în fracții simple; nu uita niciodată constanta $C$.",
    ]),
    ("integrals", "Definite integrals", "#64748b", [
        r"Newton-Leibniz: $\int_a^b f(x)\,dx=F(b)-F(a)$. Aplic-o doar pentru $f$ continuă pe $[a,b]$.",
        r"Aria dintre curbe: $A=\int_a^b|f(x)-g(x)|\,dx$; află mai întâi punctele de intersecție.",
        r"Proprietăți: $\int_a^a f=0$, $\int_a^b f=-\int_b^a f$ și aditivitatea pe intervale. Folosește simetria integranzilor pari sau impari.",
        r"Limite de integrale și inegalități: compară $f$ cu o margine mai simplă înainte de a integra.",
    ]),
]

GUIDE = r"""# Ghid Perfect 10: Bac matematică

## Lucrarea pe care o vei susține (M_mate-info)

| Parte | Subiecte | Puncte | Observații |
|---|---|---|---|
| Oficiu | - | 10 | gratuit |
| **I** | 6 itemi scurți × 5 p | 30 | doar răspunsuri finale, dar scrie și pasul-cheie |
| **II** | 2 probleme × 3 itemi × 5 p | 30 | algebră, analiză, geometrie, cu demonstrații |
| **III** | 2 probleme × 3 itemi × 5 p | 30 | matrice, grupuri, limite, integrale |

Fiecare item valorează 5 puncte. Baremul acordă punctaj parțial pentru fiecare pas, așa că o metodă corectă cu o mică greșeală de calcul obține în continuare cea mai mare parte din punctaj.

## Sfaturi a căror omitere costă puncte

- **Scrie fiecare pas notat de barem.** Punctajul parțial se acordă pentru rezolvarea corectă, nu doar pentru răspunsul final.
- **Verifică condițiile de domeniu**: numitori, radicali, logaritmi, și $a>0$, $a\neq 1$ pentru exponențiale.
- **Simplifică răspunsurile finale** și prezintă-le în forma cerută de enunț: intervale, mulțimi, valori exacte precum $\frac{\pi}{4}$ sau $\sqrt{2}$.
- **Verifică** soluția prin substituție, atunci când enunțul o permite, mai ales la ecuațiile cu radicali sau modul.
- **Atenție la notație**: $(3,+\infty)$ este interval deschis, $\{-1,2\}$ este mulțime, iar $z_3$ nu este $z^3$.
"""


CAT_RO = {'Complex numbers': 'Numere complexe', 'Exponentials and logarithms': 'Exponențiale și logaritmi', 'Quadratic functions and equations': 'Funcții și ecuații de gradul al doilea', 'Progressions': 'Progresii', 'Combinatorics and probability': 'Combinatorică și probabilități', 'Vectors and analytic geometry': 'Vectori și geometrie analitică', 'Trigonometry': 'Trigonometrie', 'Functions': 'Funcții', 'Matrices and determinants': 'Matrice și determinanți', 'Systems of linear equations': 'Sisteme de ecuații liniare', 'Laws of composition and groups': 'Legi de compoziție și grupuri', 'Polynomials': 'Polinoame', 'Limits of functions': 'Limite de funcții', 'Sequences and their limits': 'Șiruri și limitele lor', 'Derivatives': 'Derivate', 'Function study with derivatives': 'Studiul funcțiilor cu ajutorul derivatelor', 'Antiderivatives': 'Primitive', 'Definite integrals': 'Integrale definite'}


def ro_name(name):
    return CAT_RO.get(name, name)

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
    RO_TEXT = {}
    for rf in RO.glob("*.json"):
        RO_TEXT[rf.stem] = json.loads(rf.read_text(encoding="utf8"))["items"]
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
        RO_TEXT_PID = RO_TEXT.get(f.stem, {})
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
            ro = (RO_TEXT_PID.get(label) or {})
            solution = (ro.get("solution_ro") or it.get("solution") or "").strip()
            barem = (ro.get("barem_ro") or it.get("barem") or "").strip()
            trap = (ro.get("trap_ro") or it.get("trap") or "").strip()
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
                "title": f"{ro_name(cat_info[cid][0])} · {label}",
                "statement": statement,
                "asked": "",
                "prompt": "",
                "kind": "mcq" if mcq else ("typed" if accepted else "open"),
                "typed": accepted,
                "options": it["options"] if mcq else None,
                "correct": it.get("correct") if mcq else None,
                "answer": answer_md,
                "trap": trap,
                "skill": "",  # barem shown after answering (in answer), not as a pre-answer hint
                "study": ro_name(cat_info[cid][0]),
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
            "id": cid, "name": ro_name(name), "color": color,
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
