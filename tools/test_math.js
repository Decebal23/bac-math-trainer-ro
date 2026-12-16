// Self-check for numeric answer matching (mathEq): node tools/test_math.js
const fs = require("fs");
const src = fs.readFileSync(__dirname + "/../js/app.js", "utf8");
const grab = (n) => src.match(new RegExp("  function " + n + "\\([\\s\\S]*?\\n  }"))[0];
eval(["mnorm", "evalNum", "mathTerm", "sameTerm", "mathEq"].map(grab).join("\n"));

let fail = 0, n = 0;
const t = (inp, acc, exp) => {
  n++;
  const r = mathEq(inp, acc);
  if (r !== exp) { fail++; console.log("FAIL", JSON.stringify(inp), "vs", JSON.stringify(acc), "got", r, "expected", exp); }
};

// fractions and decimals
t("1/2", "0.5", true);
t("0.5", "1/2", true);
t("1/2", "1/3", false);
// radicals: explicit and implicit multiplication
t("2*sqrt(3)", "2*sqrt(3)", true);
t("2sqrt(3)", "2*sqrt(3)", true);
t("sqrt(3)", "sqrt(3)", true);
t("sqrt(3)", "sqrt(2)", false);
t("√3", "sqrt(3)", true);
// unicode minus, pi, infinity
t("−2", "-2", true);
t("pi/4", "pi/4", true);
t("pi/4", "0.25pi", true);
// order-free lists and sets
t("3,-2", "-2,3", true);
t("3,-2", "3,2", false);
t("{-1,2}", "-1,2", true);
// prefixes like x= or a=
t("x=4", "4", true);
t("a=3,b=-2", "3,-2", true);
t("z_3 = 4+2i", "4+2i", true);
// intervals
t("(3,inf)", "(3,inf)", true);
t("(3, inf)", "(3,inf)", true);
t("[3,inf)", "(3,inf)", false);
t("(3,∞)", "(3,inf)", true);
t("(-inf,2]", "(-inf,2]", true);
// powers and exponentials
t("e^2", "e^2", true);
t("2^3", "8", true);
t("ln(2)", "ln(2)", true);
// rejects non-numeric code and nonsense
t("alert(1)", "4", false);
t("1+", "1", false);
t("", "1", false);

// Romanian-style inputs: set membership, "și"/";" separators, plus-minus
t("x∈{1,3}", "1,3", true);
t("a ∈ {-2/3, -1/2}", "-2/3,-1/2", true);
t("x in (3,inf)", "(3,inf)", true);
t("1 și 3", "1,3", true);
t("1; 3", "1,3", true);
t("±2", "-2,2", true);
t("+-2", "-2,2", true);
t("1±sqrt(2)", "1-sqrt(2),1+sqrt(2)", true);
t("±2", "2", false);

t("V(3, -1)", "V(3,-1)", true);
t("M(2, 1)", "(2,1)", true);
t("2000 lei", "2000", true);
t("m ∈ (-∞; -4) ∪ (4; +∞)", "(-∞,-4)∪(4,+∞)", true);
t("m ∈ (4; +∞) ∪ (-∞; -4)", "(-∞,-4)∪(4,+∞)", true);
console.log(fail ? fail + " of " + n + " failed" : "all ok (" + n + " checks)");
process.exit(fail ? 1 : 0);
