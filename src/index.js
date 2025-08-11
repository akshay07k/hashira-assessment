import fs from "fs";
import path from "path";
import {
  decodeBigInt, combinations, evalByLagrangeRational, reduceFraction
} from "./utils.js";

function readJSON(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

function parsePointsFromJSON(json) {
  const { keys } = json;
  if (!keys || typeof keys.k !== "number") {
    throw new Error("Invalid keys object in JSON");
  }
  const n = keys.n;
  const k = keys.k;

  const entries = [];
  const corrupted = [];

  for (const key of Object.keys(json)) {
    if (key === "keys") continue;
    const obj = json[key];
    if (!obj || !("base" in obj) || !("value" in obj)) {
      corrupted.push({ key, reason: "missing base/value" });
      continue;
    }
    try {
      // x can be large but keys are usually integers; treat as BigInt
      const x = BigInt(key);
      const base = parseInt(obj.base, 10);
      const y = decodeBigInt(obj.value, base);
      entries.push({ key: key, x, y, raw: obj });
    } catch (err) {
      corrupted.push({ key: key, reason: `decode error: ${err.message}`, raw: obj });
    }
  }

  // detect duplicated x with different y (immediate corruption)
  const xMap = new Map();
  const finalPoints = [];
  for (const e of entries) {
    const xs = e.x.toString();
    if (!xMap.has(xs)) {
      xMap.set(xs, e);
      finalPoints.push(e);
    } else {
      const prev = xMap.get(xs);
      if (prev.y !== e.y) {
        corrupted.push({ key: e.key, reason: `duplicate x=${xs} with conflicting y`, raw: e.raw });
        corrupted.push({ key: prev.key, reason: `duplicate x=${xs} with conflicting y`, raw: prev.raw });
        // remove previous from finalPoints
        const idx = finalPoints.findIndex(p => p.key === prev.key);
        if (idx !== -1) finalPoints.splice(idx, 1);
        xMap.delete(xs);
      } else {
        // duplicate but same y, ignore the duplicate entry (redundant)
      }
    }
  }

  // make sure unique keys in finalPoints
  return { n, k, points: finalPoints, corrupted };
}

function fractionIsInteger([num, den]) {
  return den !== 0n && num % den === 0n;
}

function fractionToBigInt([num, den]) {
  if (den === 0n) throw new Error("Division by zero in fraction");
  if (num % den !== 0n) {
    // not an integer, but we expect integer for polynomial with integer outputs
    throw new Error(`Non-integer result: ${num}/${den}`);
  }
  return num / den;
}

// Evaluate how many inliers a candidate subset produces.
// Returns {inliers: number, inlierIndices: [...], evaluationAt0: [num,den] }
function testSubsetAndCountInliers(allPoints, subsetIndices) {
  const subset = subsetIndices.map(i => ({ x: allPoints[i].x, y: allPoints[i].y }));
  // Ensure no duplicate x in subset
  const xs = new Set(subset.map(p => p.x.toString()));
  if (xs.size !== subset.length) return { inliers: -1 };

  // precompute f(0) rationally
  const f0Frac = evalByLagrangeRational(subset, 0n);
  // Evaluate at each point and compare
  const inlierIndices = [];
  for (let i = 0; i < allPoints.length; ++i) {
    const p = allPoints[i];
    const valFrac = evalByLagrangeRational(subset, p.x);
    // compare valFrac to p.y (i.e., valFrac.num/valFrac.den == p.y)
    const [num, den] = valFrac;
    // check num == den * y
    if (num === den * p.y) {
      inlierIndices.push(i);
    }
  }
  return { inliers: inlierIndices.length, inlierIndices, f0Frac };
}

function chooseBestSubset(allPoints, k, maxCombThreshold = 200000) {
  const n = allPoints.length;
  // If combinations small enough, brute-force search all combos
  // compute C(n,k) roughly
  function combCount(n,k) {
    if (k > n) return 0;
    let res = 1n;
    for (let i = 0; i < k; ++i) res = res * BigInt(n - i) / BigInt(i + 1);
    return res;
  }
  const possible = combCount(n, k);
  if (possible === 0n) return { success: false, reason: "k > n" };

  // If small, brute force
  if (possible <= BigInt(maxCombThreshold)) {
    let best = { inliers: -1 };
    for (const comb of combinations(n, k)) {
      const res = testSubsetAndCountInliers(allPoints, comb);
      if (res.inliers > best.inliers) {
        best = { ...res, subset: comb.slice() };
        // early perfect fit: if all points are inliers, stop
        if (res.inliers === allPoints.length) break;
      }
    }
    if (best.inliers >= k) return { success: true, best };
    return { success: false, reason: "no consistent subset found", best };
  } else {
    // RANSAC-like randomized search
    const tries = 2000;
    let best = { inliers: -1 };
    for (let t = 0; t < tries; ++t) {
      // sample k distinct random indices
      const picked = new Set();
      while (picked.size < k) {
        picked.add(Math.floor(Math.random() * n));
      }
      const comb = Array.from(picked);
      const res = testSubsetAndCountInliers(allPoints, comb);
      if (res.inliers > best.inliers) {
        best = { ...res, subset: comb.slice() };
      }
    }
    if (best.inliers >= k) return { success: true, best, approximate: true };
    return { success: false, reason: "no consistent subset found (RANSAC)", best };
  }
}

// Main driver
function main() {
  // get input path from argv
  const args = process.argv.slice(2);
  const inputPath = args[0] || "inputs/input.json";
  if (!fs.existsSync(inputPath)) {
    console.error("Input file not found:", inputPath);
    process.exit(1);
  }
  const json = readJSON(inputPath);
  const { n, k, points, corrupted } = parsePointsFromJSON(json);

  console.log(`Parsed n=${n}, required k=${k}`);
  console.log(`Decoded points count (after removing explicit corrupt/dupes): ${points.length}`);
  console.log("Initially corrupted entries:", corrupted);

  if (points.length < k) {
    console.error("Insufficient valid decoded points to reconstruct polynomial (points < k).");
    console.log("Corrupted entries (full list):", corrupted);
    process.exit(2);
  }

  // find best subset
  console.log("Searching for consistent subset of k points...");
  const allPoints = points;
  const result = chooseBestSubset(allPoints, k);

  if (!result.success) {
    console.error("Failed to find a consistent subset:", result.reason);
    if (result.best) console.log("Best found (partial):", result.best);
    process.exit(3);
  }

  const best = result.best;
  // f0 rational
  const f0Frac = best.f0Frac; // [num, den]
  if (!f0Frac) {
    console.error("Error computing f(0)");
    process.exit(4);
  }
  // ensure integer
  if (f0Frac[1] === 0n) {
    console.error("Denominator zero when computing f(0)");
    process.exit(5);
  }
  if (f0Frac[0] % f0Frac[1] !== 0n) {
    console.warn("Warning: computed f(0) is fractional. The data might be inconsistent.");
  }
  const f0 = f0Frac[0] / f0Frac[1];

  // compute invalid roots as those not in inlierIndices
  const inlierSet = new Set(best.inlierIndices);
  const invalidRoots = [];
  for (let i = 0; i < allPoints.length; ++i) {
    if (!inlierSet.has(i)) {
      invalidRoots.push({
        key: allPoints[i].key,
        x: allPoints[i].x.toString(),
        y_decoded: allPoints[i].y.toString(),
        raw: allPoints[i].raw
      });
    }
  }

  console.log("=== RESULT ===");
  console.log("Chosen subset indices (0-based) used to reconstruct polynomial:", best.subset);
  console.log("Number of inliers (points consistent with polynomial):", best.inliers);
  console.log("Invalid / corrupted roots (reported):", invalidRoots);
  console.log("Secret c = f(0) = ", f0.toString());
}

// run main
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
