// ============================
// Kolmogorov-Smirnov test (used to score MMA series for activity cliffs)
// ============================

function ksStatistic(obsOne, obsTwo) {
  const cdfOne = obsOne.slice().sort((a, b) => a - b);
  const cdfTwo = obsTwo.slice().sort((a, b) => a - b);

  let i = 0, j = 0, d = 0.0, fn1 = 0.0, fn2 = 0.0;
  const l1 = cdfOne.length;
  const l2 = cdfTwo.length;

  while (i < l1 && j < l2) {
    const d1 = cdfOne[i];
    const d2 = cdfTwo[j];

    if (d1 <= d2) {
      i++;
      fn1 = i / l1;
    }

    if (d2 <= d1) {
      j++;
      fn2 = j / l2;
    }

    const dist = Math.abs(fn2 - fn1);
    if (dist > d) {
      d = dist;
    }
  }

  return d;
}

function ksSignificance(alam) {
  const EPS1 = 0.001;
  const EPS2 = 1.0e-8;
  let fac = 2.0;
  let sum = 0.0;
  let termBf = 0.0;
  const a2 = -2.0 * alam * alam;

  for (let j = 1; j <= 100; j++) {
    const term = fac * Math.exp(a2 * j * j);
    sum += term;

    if (Math.abs(term) <= EPS1 * termBf || Math.abs(term) <= EPS2 * sum) {
      return sum;
    }

    fac = -fac;
    termBf = Math.abs(term);
  }

  return 1.0;
}

// Returns both the KS D-statistic (0-1, how separated the two empirical
// distributions are - independent of sample size) and its significance
// (the probability of seeing a D this large if the two samples were drawn
// from the same distribution). Previously this dropped `d` entirely and
// passed `ksSignificance` just `en + 0.12 + 0.11/en` - a function of
// sample sizes alone, with no dependence on the actual distance between
// the distributions. That's why large series always came out ~significant
// regardless of whether their activity actually differed: the classic
// "lambda" argument to the Numerical Recipes probks formula is
// `(en + 0.12 + 0.11/en) * d`, and the `* d` was missing.
function ksTest(obsOne, obsTwo) {
  const d = ksStatistic(obsOne, obsTwo);
  const l1 = obsOne.length;
  const l2 = obsTwo.length;
  const en = Math.sqrt((l1 * l2) / (l1 + l2));
  const p = ksSignificance((en + 0.12 + 0.11 / en) * d);
  return { d, p };
}
