// helpers: BigInt gcd, abs, decodeBigInt, combinatorics, Lagrange eval at x (exact rationals)
export function bigAbs(a) {
    return a < 0n ? -a : a;
  }
  
  export function bigGCD(a, b) {
    a = bigAbs(a); b = bigAbs(b);
    while (b !== 0n) {
      let r = a % b;
      a = b;
      b = r;
    }
    return a;
  }
  
  // Reduce fraction (num/den) to lowest terms. Ensure den>0.
  export function reduceFraction(num, den) {
    if (den < 0n) { num = -num; den = -den; }
    const g = bigGCD(num < 0n ? -num : num, den);
    return [num / g, den / g];
  }
  
  // decode string in given base (supports up to base 36). returns BigInt or throws.
  export function decodeBigInt(str, base) {
    if (!Number.isInteger(base) || base < 2 || base > 36) {
      throw new Error(`Invalid base: ${base}`);
    }
    const digits = "0123456789abcdefghijklmnopqrstuvwxyz";
    str = String(str).trim().toLowerCase();
    if (str.length === 0) throw new Error("Empty value string");
  
    let value = 0n;
    const b = BigInt(base);
    for (let ch of str) {
      const d = digits.indexOf(ch);
      if (d === -1 || d >= base) {
        throw new Error(`Invalid digit '${ch}' for base ${base}`);
      }
      value = value * b + BigInt(d);
    }
    return value;
  }
  
  // generate combinations of indices [0..n-1] choose k. yields arrays
  export function* combinations(n, k) {
    if (k === 0) { yield []; return; }
    const comb = Array.from({length: k}, (_, i) => i);
    while (true) {
      yield comb.slice();
      let i = k - 1;
      while (i >= 0 && comb[i] === i + n - k) i--;
      if (i < 0) break;
      comb[i]++;
      for (let j = i + 1; j < k; j++) comb[j] = comb[j - 1] + 1;
    }
  }
  
  // Evaluate polynomial defined by points subset (array of {x:BigInt,y:BigInt}) at x_target
  // using exact Lagrange formula, returning a rational pair [num, den] as BigInt fraction reduced.
  export function evalByLagrangeRational(points, xTarget) {
    // f(xTarget) = sum_{i} y_i * Π_{j!=i} (xTarget - x_j) / (x_i - x_j)
    let totalNum = 0n;
    let totalDen = 1n;
  
    const k = points.length;
    for (let i = 0; i < k; ++i) {
      const xi = points[i].x;
      const yi = points[i].y;
  
      let num_i = yi;
      let den_i = 1n;
      for (let j = 0; j < k; ++j) {
        if (j === i) continue;
        const xj = points[j].x;
        num_i = num_i * (xTarget - xj);
        den_i = den_i * (xi - xj);
      }
      // Now we have term = num_i / den_i
      // Add to total: totalNum/totalDen + num_i/den_i
      // compute: totalNum * den_i + num_i * totalDen  over totalDen * den_i
      let newNum = totalNum * den_i + num_i * totalDen;
      let newDen = totalDen * den_i;
      [newNum, newDen] = reduceFraction(newNum, newDen);
      totalNum = newNum;
      totalDen = newDen;
    }
    // ensure reduced
    return reduceFraction(totalNum, totalDen);
  }
  